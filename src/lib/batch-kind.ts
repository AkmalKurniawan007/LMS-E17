export const BATCH_KIND_LABELS = {
  training: "Training",
  mini_bootcamp: "Mini Bootcamp",
  bootcamp: "Bootcamp",
} as const

export type BatchKind = keyof typeof BATCH_KIND_LABELS

export function isBatchKind(value: unknown): value is BatchKind {
  return typeof value === "string" && Object.hasOwn(BATCH_KIND_LABELS, value)
}

export function batchKindLabel(value: unknown): string {
  return isBatchKind(value) ? BATCH_KIND_LABELS[value] : "Belum ditentukan"
}
