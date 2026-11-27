import 'server-only'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { canStaffManageBatch, requireStaff } from '@/lib/mentor-authority.server'
import { getAssistantProvider, toPgVector } from '@/lib/assistant/llm-client.server'

/**
 * Pemotongan teks panduan/materi menjadi cuplikan terstruktur + penyimpanannya.
 *
 * Setiap cuplikan punya `ordinal` (0..n-1), `locator` (halaman/bagian untuk kutipan),
 * dan `contentHash` = SHA-256 hex dari isi UTF-8. Hash ini identik dengan
 * `encode(sha256(convert_to(content,'UTF8')),'hex')` yang diperiksa CHECK di database,
 * jadi isi yang diubah di luar jalur ini akan ditolak.
 *
 * Teks masukan sudah berupa teks polos (hasil ekstraksi PDF/dokumen dilakukan terpisah).
 * Pemisah halaman: karakter form feed (\f). Judul bagian: baris Markdown `#`..`######`.
 */

export const CHUNKING_VERSION = 'chunk-v1-1200'
const DEFAULT_MAX_CHARS = 1200
const MIN_MAX_CHARS = 200
const MAX_INPUT_CHARS = 2_000_000

export type TextChunk = {
  ordinal: number
  locator: string
  content: string
  contentHash: string
}

export type ChunkOptions = {
  /** Awalan locator, mis. 'materi' atau 'panduan'. */
  locatorPrefix: string
  maxChars?: number
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function normalizeChunkText(raw: string): string {
  return String(raw ?? '')
    .normalize('NFC')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

type Block = { page: number | null; headings: string[]; text: string }

function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text]
  const out: string[] = []
  let current = ''
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    const pieces: string[] = []
    for (let i = 0; i < sentence.length; i += max) pieces.push(sentence.slice(i, i + max))
    for (const piece of pieces) {
      if (current && current.length + 1 + piece.length > max) {
        out.push(current)
        current = piece
      } else {
        current = current ? `${current} ${piece}` : piece
      }
    }
  }
  if (current) out.push(current)
  return out
}

function toBlocks(text: string): Block[] {
  const pages = text.includes('\f') ? text.split('\f') : [text]
  const blocks: Block[] = []
  const headings: string[] = []
  pages.forEach((pageText, index) => {
    const page = pages.length > 1 ? index + 1 : null
    let paragraph: string[] = []
    const flush = () => {
      const body = paragraph.join('\n').trim()
      if (body) blocks.push({ page, headings: [...headings], text: body })
      paragraph = []
    }
    for (const line of pageText.split('\n')) {
      const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (heading) {
        flush()
        const level = heading[1].length
        headings.splice(level - 1)
        headings[level - 1] = heading[2].trim()
        for (let i = 0; i < headings.length; i++) if (headings[i] === undefined) headings[i] = '-'
        continue
      }
      if (!line.trim()) {
        flush()
        continue
      }
      paragraph.push(line)
    }
    flush()
  })
  return blocks
}

/** Pecah teks menjadi cuplikan deterministik (masukan sama → cuplikan & hash sama). */
export function chunkText(raw: string, options: ChunkOptions): TextChunk[] {
  const prefix = (options.locatorPrefix ?? '').trim()
  if (!prefix) throw new Error('locatorPrefix wajib diisi.')
  const max = Math.max(MIN_MAX_CHARS, Math.floor(options.maxChars ?? DEFAULT_MAX_CHARS))
  const text = normalizeChunkText(raw)
  if (!text) return []
  if (text.length > MAX_INPUT_CHARS) throw new Error('Teks terlalu panjang untuk diindeks.')

  type Draft = { page: number | null; headings: string[]; parts: string[]; length: number }
  const drafts: Draft[] = []
  let current: Draft | null = null
  const sameScope = (a: Draft, b: Block) => a.page === b.page && a.headings.join('\u0001') === b.headings.join('\u0001')

  for (const block of toBlocks(text)) {
    for (const piece of splitLong(block.text, max)) {
      if (current && sameScope(current, block) && current.length + 2 + piece.length <= max) {
        current.parts.push(piece)
        current.length += 2 + piece.length
      } else {
        current = { page: block.page, headings: block.headings, parts: [piece], length: piece.length }
        drafts.push(current)
      }
    }
  }

  return drafts.map((d, ordinal) => {
    const content = d.parts.join('\n\n')
    const where = [d.page !== null ? `hal. ${d.page}` : null, d.headings.length ? d.headings.join(' › ') : null]
      .filter(Boolean)
      .join(' · ')
    const locator = `${prefix}${where ? ` · ${where}` : ''} · #${ordinal + 1}`
    return { ordinal, locator, content, contentHash: sha256Hex(content) }
  })
}

// ---------------------------------------------------------------------------
// Penyimpanan (service role, setelah verifikasi sesi & peran di server)
// ---------------------------------------------------------------------------

export type IndexResult<T> = { ok: true; data: T } | { ok: false; error: string }

async function embedChunks(chunks: TextChunk[], embed: boolean) {
  if (!embed) return { vectors: null as string[] | null, model: null as string | null }
  const p = getAssistantProvider()
  if (!p.ok) throw new Error(p.error)
  const r = await p.provider.embed(chunks.map(c => c.content), 'document')
  return { vectors: r.vectors.map(toPgVector), model: r.model }
}

/** Indeks ulang teks satu materi untuk revisi materi saat ini. Admin atau mentor batch materi. */
export async function indexMaterialText(input: {
  materialId: string
  text: string
  embed?: boolean
}): Promise<IndexResult<{ materialId: string; revision: number; chunkCount: number; embeddingModel: string | null }>> {
  if (!isStrictUuid(input.materialId)) return { ok: false, error: 'Materi tidak valid.' }
  const auth = await requireStaff()
  if (!auth.ok) return { ok: false, error: auth.error }

  const admin = createAdminClient()
  const { data: material, error } = await admin
    .from('materials')
    .select('id, revision, sessions:session_id ( batch_id )')
    .eq('id', input.materialId)
    .maybeSingle()
  if (error || !material) return { ok: false, error: 'Materi tidak ditemukan.' }
  const session = Array.isArray(material.sessions) ? material.sessions[0] : material.sessions
  const batchId = (session as { batch_id?: string | null } | null)?.batch_id ?? null
  if (!(await canStaffManageBatch(auth.staff, batchId))) {
    return { ok: false, error: 'Akses ditolak: materi bukan dari batch yang Anda kelola.' }
  }
  const revision = Number(material.revision)
  if (!Number.isInteger(revision) || revision < 1) return { ok: false, error: 'Revisi materi tidak valid.' }

  let chunks: TextChunk[]
  try {
    chunks = chunkText(input.text, { locatorPrefix: 'materi' })
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Teks materi tidak valid.' }
  }
  if (chunks.length === 0) return { ok: false, error: 'Teks materi kosong.' }

  let emb: Awaited<ReturnType<typeof embedChunks>>
  try {
    emb = await embedChunks(chunks, input.embed !== false)
  } catch {
    return { ok: false, error: 'Gagal membuat embedding materi.' }
  }

  const rows = chunks.map((c, i) => ({
    material_id: input.materialId,
    material_revision: revision,
    ordinal: c.ordinal,
    content: c.content,
    locator: c.locator,
    content_hash: c.contentHash,
    embedding: emb.vectors ? emb.vectors[i] : null,
    embedding_model: emb.model,
  }))
  const { error: upsertError } = await admin
    .from('assistant_material_chunks')
    .upsert(rows, { onConflict: 'material_id,material_revision,ordinal' })
  if (upsertError) return { ok: false, error: 'Gagal menyimpan cuplikan materi.' }

  const { error: pruneError } = await admin
    .from('assistant_material_chunks')
    .delete()
    .eq('material_id', input.materialId)
    .eq('material_revision', revision)
    .gte('ordinal', chunks.length)
  if (pruneError) return { ok: false, error: 'Gagal merapikan cuplikan materi lama.' }

  return { ok: true, data: { materialId: input.materialId, revision, chunkCount: chunks.length, embeddingModel: emb.model } }
}

export type GuidePermission = { role: 'admin' | 'mentor'; assistant: 'learning' | 'administration' }

const SOURCE_URI = /^(guide|storage|repo):\/\/[A-Za-z0-9._/-]+$/

/** Indeks satu versi dokumen panduan (status draft). Hanya admin. */
export async function indexGuideDocument(input: {
  logicalKey: string
  version: string
  title: string
  sourceUri: string
  text: string
  permissions: GuidePermission[]
  embed?: boolean
}): Promise<IndexResult<{ documentId: string; chunkCount: number; embeddingModel: string | null }>> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ok: false, error: 'Akses ditolak: indeks panduan hanya untuk admin.' }

  const logicalKey = String(input.logicalKey ?? '').trim()
  const version = String(input.version ?? '').trim()
  const title = String(input.title ?? '').trim()
  if (!logicalKey || !version || !title) return { ok: false, error: 'Kunci, versi, dan judul panduan wajib diisi.' }
  if (!SOURCE_URI.test(input.sourceUri ?? '')) return { ok: false, error: 'Sumber panduan harus jalur terkurasi.' }
  const perms = Array.isArray(input.permissions) ? input.permissions : []
  const validPerm = (p: GuidePermission) =>
    (p.role === 'admin' || p.role === 'mentor')
    && (p.assistant === 'learning' || p.assistant === 'administration')
    && !(p.role === 'mentor' && p.assistant === 'administration')
  if (perms.length === 0 || !perms.every(validPerm)) return { ok: false, error: 'Izin panduan tidak valid.' }

  let chunks: TextChunk[]
  try {
    chunks = chunkText(input.text, { locatorPrefix: `panduan ${version}` })
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Teks panduan tidak valid.' }
  }
  if (chunks.length === 0) return { ok: false, error: 'Teks panduan kosong.' }
  const documentHash = sha256Hex(normalizeChunkText(input.text))

  const admin = createAdminClient()
  const { data: existing, error: findError } = await admin
    .from('assistant_guide_documents')
    .select('document_id, review_status')
    .eq('logical_key', logicalKey)
    .eq('version', version)
    .maybeSingle()
  if (findError) return { ok: false, error: 'Gagal membaca dokumen panduan.' }
  if (existing && existing.review_status !== 'draft') {
    return { ok: false, error: 'Versi panduan ini sudah ditinjau atau dipensiunkan; buat versi baru.' }
  }

  let emb: Awaited<ReturnType<typeof embedChunks>>
  try {
    emb = await embedChunks(chunks, input.embed !== false)
  } catch {
    return { ok: false, error: 'Gagal membuat embedding panduan.' }
  }

  let documentId: string
  if (existing) {
    documentId = existing.document_id
    const upd = await admin
      .from('assistant_guide_documents')
      .update({ title, source_uri: input.sourceUri, content_hash: documentHash })
      .eq('document_id', documentId)
    const delChunks = await admin.from('assistant_guide_chunks').delete().eq('document_id', documentId)
    const delPerms = await admin.from('assistant_guide_permissions').delete().eq('document_id', documentId)
    if (upd.error || delChunks.error || delPerms.error) return { ok: false, error: 'Gagal memperbarui dokumen panduan.' }
  } else {
    const { data: created, error: insertError } = await admin
      .from('assistant_guide_documents')
      .insert({ logical_key: logicalKey, version, title, source_uri: input.sourceUri, content_hash: documentHash })
      .select('document_id')
      .single()
    if (insertError || !created) return { ok: false, error: 'Gagal menyimpan dokumen panduan.' }
    documentId = created.document_id
  }

  const chunkRows = chunks.map((c, i) => ({
    document_id: documentId,
    ordinal: c.ordinal,
    content: c.content,
    locator: c.locator,
    content_hash: c.contentHash,
    embedding: emb.vectors ? emb.vectors[i] : null,
    embedding_model: emb.model,
  }))
  const { error: chunkError } = await admin.from('assistant_guide_chunks').insert(chunkRows)
  if (chunkError) return { ok: false, error: 'Gagal menyimpan cuplikan panduan.' }

  const permRows = [...new Map(perms.map(p => [`${p.role}:${p.assistant}`, p])).values()].map(p => ({
    document_id: documentId,
    role_code: p.role,
    assistant_code: p.assistant,
  }))
  const { error: permError } = await admin.from('assistant_guide_permissions').insert(permRows)
  if (permError) return { ok: false, error: 'Gagal menyimpan izin panduan.' }

  return { ok: true, data: { documentId, chunkCount: chunks.length, embeddingModel: emb.model } }
}

/** Tandai dokumen panduan draft sebagai reviewed (baru bisa diambil asisten). Hanya admin. */
export async function markGuideDocumentReviewed(documentId: string): Promise<IndexResult<{ documentId: string }>> {
  if (!isStrictUuid(documentId)) return { ok: false, error: 'Dokumen tidak valid.' }
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ok: false, error: 'Akses ditolak: peninjauan panduan hanya untuk admin.' }
  const { data, error } = await createAdminClient()
    .from('assistant_guide_documents')
    .update({ review_status: 'reviewed', reviewed_at: new Date().toISOString() })
    .eq('document_id', documentId)
    .eq('review_status', 'draft')
    .select('document_id')
    .maybeSingle()
  if (error || !data) return { ok: false, error: 'Dokumen tidak dapat ditandai reviewed.' }
  return { ok: true, data: { documentId } }
}
