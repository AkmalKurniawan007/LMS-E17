import 'server-only'
import { GoogleGenAI } from '@google/genai'
import { readAssistantAiConfig, type AssistantAiConfig } from '@/lib/assistant/config.server'

/**
 * Pembungkus LLM & embedding untuk asisten (server saja).
 *
 * - `generateAssistantText` mengembalikan `modelVersion` yang DILAPORKAN penyedia pada
 *   respons (bukan sekadar nama yang diminta), untuk disimpan di
 *   assistant_generation_runs.model_version.
 * - `embedAssistantTexts` memvalidasi jumlah & dimensi setiap vektor terhadap kolom DB.
 * Penyedia lain cukup mengimplementasikan `AssistantLlmProvider`.
 */

export type EmbeddingPurpose = 'document' | 'query'

export type GenerateTextInput = {
  systemInstruction: string
  prompt: string
  temperature?: number
  maxOutputTokens?: number
  responseMimeType?: 'text/plain' | 'application/json'
  /** JSON Schema keluaran terstruktur (dipakai bersama responseMimeType application/json). */
  responseJsonSchema?: Record<string, unknown>
}

export type GenerateTextResult = {
  text: string
  /** Nama + versi model yang benar-benar dipakai menurut respons penyedia. */
  modelVersion: string
  requestedModel: string
  usage: { promptTokens: number | null; outputTokens: number | null }
}

export type EmbedResult = {
  vectors: number[][]
  /** Nama model embedding; disimpan di kolom embedding_model. */
  model: string
  dimensions: number
}

export interface AssistantLlmProvider {
  readonly config: AssistantAiConfig
  generateText(input: GenerateTextInput): Promise<GenerateTextResult>
  embed(texts: string[], purpose: EmbeddingPurpose): Promise<EmbedResult>
}

const EMBED_BATCH = 100
const MAX_EMBED_CHARS = 8000

export class AssistantLlmError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AssistantLlmError'
  }
}

export function createGeminiProvider(config: AssistantAiConfig): AssistantLlmProvider {
  const ai = new GoogleGenAI({ apiKey: config.apiKey })

  return {
    config,

    async generateText(input) {
      if (!input.prompt?.trim()) throw new AssistantLlmError('Prompt kosong.')
      const response = await ai.models.generateContent({
        model: config.llmModel,
        contents: input.prompt,
        config: {
          systemInstruction: input.systemInstruction,
          temperature: input.temperature ?? 0.2,
          maxOutputTokens: input.maxOutputTokens,
          responseMimeType: input.responseMimeType,
          responseJsonSchema: input.responseJsonSchema,
        },
      })
      const text = response.text ?? ''
      if (!text.trim()) throw new AssistantLlmError('Model tidak mengembalikan teks.')
      const reported = typeof response.modelVersion === 'string' ? response.modelVersion.trim() : ''
      return {
        text,
        modelVersion: reported || config.llmModel,
        requestedModel: config.llmModel,
        usage: {
          promptTokens: response.usageMetadata?.promptTokenCount ?? null,
          outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
        },
      }
    },

    async embed(texts, purpose) {
      if (texts.length === 0) {
        return { vectors: [], model: config.embeddingModel, dimensions: config.embeddingDimensions }
      }
      for (const t of texts) {
        if (typeof t !== 'string' || !t.trim()) throw new AssistantLlmError('Teks embedding kosong.')
        if (t.length > MAX_EMBED_CHARS) throw new AssistantLlmError('Teks embedding terlalu panjang.')
      }
      const vectors: number[][] = []
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        const batch = texts.slice(i, i + EMBED_BATCH)
        const response = await ai.models.embedContent({
          model: config.embeddingModel,
          contents: batch,
          config: {
            taskType: purpose === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
            outputDimensionality: config.embeddingDimensions,
          },
        })
        const got = response.embeddings ?? []
        if (got.length !== batch.length) {
          throw new AssistantLlmError('Jumlah embedding dari penyedia tidak sesuai jumlah teks.')
        }
        for (const e of got) vectors.push(assertVector(e.values, config.embeddingDimensions))
      }
      return { vectors, model: config.embeddingModel, dimensions: config.embeddingDimensions }
    },
  }
}

export function assertVector(values: unknown, dimensions: number): number[] {
  if (!Array.isArray(values) || values.length !== dimensions) {
    throw new AssistantLlmError(`Dimensi embedding harus ${dimensions}.`)
  }
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new AssistantLlmError('Embedding berisi nilai tidak valid.')
  }
  return values as number[]
}

/** Format literal pgvector untuk parameter RPC/insert: "[0.1,0.2,...]". */
export function toPgVector(values: number[]): string {
  return `[${values.join(',')}]`
}

let cached: { key: string; provider: AssistantLlmProvider } | null = null

/** Penyedia dari environment; `null` bila konfigurasi belum lengkap (pemanggil memutuskan fallback). */
export function getAssistantProvider(): { ok: true; provider: AssistantLlmProvider } | { ok: false; error: string } {
  const cfg = readAssistantAiConfig()
  if (!cfg.ok) return cfg
  const key = [cfg.config.provider, cfg.config.apiKey, cfg.config.llmModel, cfg.config.embeddingModel].join('|')
  if (!cached || cached.key !== key) cached = { key, provider: createGeminiProvider(cfg.config) }
  return { ok: true, provider: cached.provider }
}

export async function generateAssistantText(input: GenerateTextInput): Promise<GenerateTextResult> {
  const p = getAssistantProvider()
  if (!p.ok) throw new AssistantLlmError(p.error)
  return p.provider.generateText(input)
}

export async function embedAssistantTexts(texts: string[], purpose: EmbeddingPurpose): Promise<EmbedResult> {
  const p = getAssistantProvider()
  if (!p.ok) throw new AssistantLlmError(p.error)
  return p.provider.embed(texts, purpose)
}
