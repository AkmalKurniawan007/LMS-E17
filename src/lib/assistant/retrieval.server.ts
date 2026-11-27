import 'server-only'
import {
  isStrictUuid,
  verifyAdminOrMentorSensitiveRead,
  verifyAdminSensitiveRead,
} from '@/lib/sensitive-read-auth.server'
import { getAssistantProvider, toPgVector } from '@/lib/assistant/llm-client.server'
import { CHUNKING_VERSION, sha256Hex } from '@/lib/assistant/chunking.server'

/**
 * Pengambilan konteks berizin untuk asisten.
 *
 * Urutan (fail-closed):
 *  1. Validasi masukan (kode asisten, UUID batch/sesi, panjang kueri).
 *  2. Verifikasi sesi + peran dari public.users (Asisten Administrasi: admin saja;
 *     Asisten Pembelajaran: admin atau mentor). Siswa/pengunjung berhenti di sini.
 *  3. Panggil RPC `assistant_hybrid_search` dengan SESSION client pengguna, sehingga
 *     database kembali menurunkan peran dari auth.uid() dan menyaring izin panduan,
 *     tujuan asisten, serta batch/sesi SEBELUM peringkat dihitung.
 *  4. Hash setiap cuplikan dicek ulang; baris yang tidak cocok dibuang.
 */

export const RETRIEVAL_VERSION = `hybrid-rrf60-tsv-simple-cosine-v1+${CHUNKING_VERSION}`

export type AssistantCode = 'learning' | 'administration'

export type RetrievedChunk = {
  sourceKind: 'guide' | 'material'
  chunkId: string
  parentId: string
  title: string
  sourceVersion: string
  locator: string
  content: string
  contentHash: string
  sessionId: string | null
  batchId: string | null
  lexicalRank: number | null
  vectorRank: number | null
  score: number
}

export type RetrievalResult =
  | {
      ok: true
      data: {
        chunks: RetrievedChunk[]
        retrievalVersion: string
        embeddingModel: string | null
        role: 'admin' | 'mentor'
        userId: string
      }
    }
  | { ok: false; error: string }

export type RetrievalInput = {
  assistant: AssistantCode
  query: string
  batchId?: string | null
  sessionId?: string | null
  matchCount?: number
  includeGuides?: boolean
  includeMaterials?: boolean
}

const MAX_QUERY_CHARS = 2000
const DENIED = 'Akses ditolak: asisten hanya untuk pengguna berwenang.'

type Row = Record<string, unknown>

function rankOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null
}

function toChunk(row: Row): RetrievedChunk | null {
  const kind = row.source_kind
  if (kind !== 'guide' && kind !== 'material') return null
  const content = typeof row.content === 'string' ? row.content : ''
  const hash = typeof row.content_hash === 'string' ? row.content_hash.trim() : ''
  if (!content || !/^[0-9a-f]{64}$/.test(hash) || sha256Hex(content) !== hash) return null
  if (!isStrictUuid(row.chunk_id) || !isStrictUuid(row.parent_id)) return null
  return {
    sourceKind: kind,
    chunkId: row.chunk_id,
    parentId: row.parent_id,
    title: String(row.title ?? ''),
    sourceVersion: String(row.source_version ?? ''),
    locator: String(row.locator ?? ''),
    content,
    contentHash: hash,
    sessionId: isStrictUuid(row.session_id) ? row.session_id : null,
    batchId: isStrictUuid(row.batch_id) ? row.batch_id : null,
    lexicalRank: rankOrNull(row.lexical_rank),
    vectorRank: rankOrNull(row.vector_rank),
    score: Number(row.score) || 0,
  }
}

function mapDbError(error: { code?: string } | null): string {
  if (error?.code === '42501') return DENIED
  if (error?.code === '22023') return 'Parameter pencarian tidak valid.'
  return 'Pencarian konteks asisten gagal.'
}

export async function retrieveAssistantContext(input: RetrievalInput): Promise<RetrievalResult> {
  const assistant = input?.assistant
  if (assistant !== 'learning' && assistant !== 'administration') {
    return { ok: false, error: 'Kode asisten tidak dikenal.' }
  }
  const query = typeof input.query === 'string' ? input.query.trim() : ''
  if (!query || query.length > MAX_QUERY_CHARS) return { ok: false, error: 'Pertanyaan kosong atau terlalu panjang.' }
  const batchId = input.batchId ?? null
  const sessionId = input.sessionId ?? null
  if ((batchId !== null && !isStrictUuid(batchId)) || (sessionId !== null && !isStrictUuid(sessionId))) {
    return { ok: false, error: 'Batch atau sesi tidak valid.' }
  }

  const auth = assistant === 'administration'
    ? await verifyAdminSensitiveRead()
    : await verifyAdminOrMentorSensitiveRead()
  if (!auth.ok) return { ok: false, error: DENIED }

  // Embedding kueri bersifat opsional: bila penyedia belum dikonfigurasi atau gagal,
  // pencarian tetap berjalan secara leksikal. Ini hanya memengaruhi kualitas, bukan izin.
  let embedding: string | null = null
  let embeddingModel: string | null = null
  const provider = getAssistantProvider()
  if (provider.ok) {
    try {
      const r = await provider.provider.embed([query], 'query')
      embedding = toPgVector(r.vectors[0])
      embeddingModel = r.model
    } catch {
      embedding = null
      embeddingModel = null
    }
  }

  const { data, error } = await auth.sessionClient.rpc('assistant_hybrid_search', {
    p_assistant_code: assistant,
    p_query_text: query,
    p_query_embedding: embedding,
    p_embedding_model: embeddingModel,
    p_batch_id: batchId,
    p_session_id: sessionId,
    p_match_count: Math.min(Math.max(Math.floor(input.matchCount ?? 8), 1), 20),
    p_include_guides: input.includeGuides !== false,
    p_include_materials: input.includeMaterials !== false,
  })
  if (error) return { ok: false, error: mapDbError(error) }
  if (!Array.isArray(data)) return { ok: false, error: 'Pencarian konteks asisten gagal.' }

  const chunks: RetrievedChunk[] = []
  for (const row of data as Row[]) {
    const chunk = toChunk(row)
    if (!chunk) continue
    // Pertahanan berlapis: sumber materi harus berada pada ruang lingkup yang diminta.
    if (chunk.sourceKind === 'material') {
      if (assistant !== 'learning') continue
      if (sessionId && chunk.sessionId !== sessionId) continue
      if (batchId && chunk.batchId !== batchId) continue
      if (!sessionId && !batchId) continue
    }
    chunks.push(chunk)
  }

  return {
    ok: true,
    data: { chunks, retrievalVersion: RETRIEVAL_VERSION, embeddingModel, role: auth.role, userId: auth.userId },
  }
}
