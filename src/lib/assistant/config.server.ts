import 'server-only'

/**
 * Konfigurasi penyedia LLM & embedding untuk Asisten Pembelajaran/Administrasi.
 *
 * Tidak ada nama model yang di-hardcode: model dibaca dari environment. Satu-satunya
 * angka tetap adalah dimensi kolom `vector(768)` di database (migrasi
 * 20261127100000_assistant_rag_foundation). Konfigurasi yang dimensinya berbeda ditolak
 * (fail-closed) supaya vektor tidak pernah disimpan atau dibandingkan dengan ukuran keliru.
 *
 * Environment:
 *   GEMINI_API_KEY                   kunci API Google Gemini (wajib)
 *   ASSISTANT_LLM_PROVIDER           saat ini hanya 'gemini' (bawaan 'gemini')
 *   ASSISTANT_LLM_MODEL              contoh: gemini-2.5-flash
 *   ASSISTANT_EMBEDDING_MODEL        contoh: gemini-embedding-001
 *   ASSISTANT_EMBEDDING_DIMENSIONS   wajib 768 (sesuai kolom DB)
 */
export const DB_EMBEDDING_DIMENSIONS = 768

export type AssistantProviderName = 'gemini'

export type AssistantAiConfig = {
  provider: AssistantProviderName
  apiKey: string
  llmModel: string
  embeddingModel: string
  embeddingDimensions: number
}

export type AssistantConfigResult =
  | { ok: true; config: AssistantAiConfig }
  | { ok: false; error: string }

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._\-/]{1,127}$/

type EnvLike = Record<string, string | undefined>

export function readAssistantAiConfig(env: EnvLike = process.env): AssistantConfigResult {
  const provider = (env.ASSISTANT_LLM_PROVIDER ?? 'gemini').trim()
  if (provider !== 'gemini') {
    return { ok: false, error: `Penyedia LLM tidak didukung: ${provider}.` }
  }
  const apiKey = (env.GEMINI_API_KEY ?? '').trim()
  if (!apiKey) return { ok: false, error: 'GEMINI_API_KEY belum dikonfigurasi.' }

  const llmModel = (env.ASSISTANT_LLM_MODEL ?? '').trim()
  const embeddingModel = (env.ASSISTANT_EMBEDDING_MODEL ?? '').trim()
  if (!MODEL_NAME.test(llmModel)) return { ok: false, error: 'ASSISTANT_LLM_MODEL belum dikonfigurasi atau tidak valid.' }
  if (!MODEL_NAME.test(embeddingModel)) {
    return { ok: false, error: 'ASSISTANT_EMBEDDING_MODEL belum dikonfigurasi atau tidak valid.' }
  }

  const dims = Number(env.ASSISTANT_EMBEDDING_DIMENSIONS)
  if (dims !== DB_EMBEDDING_DIMENSIONS) {
    return {
      ok: false,
      error: `ASSISTANT_EMBEDDING_DIMENSIONS harus ${DB_EMBEDDING_DIMENSIONS} (sesuai kolom vector di database).`,
    }
  }

  return { ok: true, config: { provider, apiKey, llmModel, embeddingModel, embeddingDimensions: dims } }
}
