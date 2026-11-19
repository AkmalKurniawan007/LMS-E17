/**
 * src/lib/module-selection.ts
 *
 * Pure validation, parsing, and formatting utilities for modular course selection.
 * Pure functions with zero side-effects, zero DB calls, zero server-only dependencies.
 *
 * BOUNDARIES:
 * - URL carries IDs ONLY; prices are ALWAYS retrieved from fresh safe catalog.
 * - Enforces bounded selection limits (<= 50 IDs).
 * - Fails closed on malformed UUIDs, empty comma tokens, duplicates, cross-program IDs,
 *   invalid prices, and unpublished modules.
 */

import {
  isValidUuid,
  normalizeUuid,
  MODULE_COMMERCE_BOUNDS,
  type SafePublicModuleDTO,
} from '@/lib/module-commerce'

export interface ParsedModuleSelection {
  validIds: string[]
  error?: string
}

export interface CatalogSelectionValidationResult {
  valid: boolean
  selectedModules: SafePublicModuleDTO[]
  error?: string
}

/**
 * Parses and strictly validates a module selection string from URL search params.
 * Accepts comma-separated UUIDs (e.g. "?modules=uuid1,uuid2").
 *
 * Rules:
 * - Empty or missing input -> { validIds: [] }
 * - Pre-normalization selection cap: maximum 50 elements, rejects oversized input.
 * - Empty comma tokens (e.g. "uuid,,uuid" or ",uuid") -> fails closed with error.
 * - Non-string or malformed UUIDs -> fails closed with descriptive error.
 * - Duplicate UUIDs -> fails closed with descriptive error.
 */
export function parseModuleSelectionParam(param: unknown): ParsedModuleSelection {
  if (param === null || param === undefined || param === '') {
    return { validIds: [] }
  }

  let tokens: string[] = []
  if (typeof param === 'string') {
    const trimmedParam = param.trim()
    if (trimmedParam === '') {
      return { validIds: [] }
    }
    tokens = trimmedParam.split(',')
  } else if (Array.isArray(param)) {
    for (const p of param) {
      if (typeof p !== 'string') {
        return { validIds: [], error: 'Format elemen pilihan modul harus berupa teks' }
      }
      tokens.push(...p.split(','))
    }
  } else {
    return { validIds: [], error: 'Format parameter modul tidak valid' }
  }

  // 1. Cap check BEFORE normalization to prevent memory exhaustion
  if (tokens.length > MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT) {
    return {
      validIds: [],
      error: `Pilihan modul melebihi batas maksimum (${MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT})`,
    }
  }

  const validIds: string[] = []
  const seen = new Set<string>()

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i].trim()
    if (raw.length === 0) {
      return {
        validIds: [],
        error: `Format parameter modul tidak valid: token ke-${i + 1} kosong`,
      }
    }

    if (!isValidUuid(raw)) {
      return {
        validIds: [],
        error: `ID modul "${raw}" memiliki format UUID yang tidak valid`,
      }
    }

    const normalized = normalizeUuid(raw, `Modul ke-${i + 1}`)
    if (seen.has(normalized)) {
      return {
        validIds: [],
        error: `Modul duplikat terdeteksi dalam pilihan URL: ${normalized}`,
      }
    }

    seen.add(normalized)
    validIds.push(normalized)
  }

  return { validIds }
}

/**
 * Formats a list of module UUIDs into a query string parameter.
 * Rejects selections exceeding MAX_SELECTION_COUNT without silent truncation.
 */
export function formatModuleSelectionParam(moduleIds: string[]): string {
  if (!Array.isArray(moduleIds) || moduleIds.length === 0) return ''

  if (moduleIds.length > MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT) {
    throw new Error(
      `Jumlah modul melebihi batas maksimum (${MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT})`
    )
  }

  const seen = new Set<string>()
  const result: string[] = []

  for (const id of moduleIds) {
    if (typeof id !== 'string') continue
    const trimmed = id.trim()
    if (!isValidUuid(trimmed)) continue
    const normalized = trimmed.toLowerCase()
    if (!seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }

  return result.join(',')
}

/**
 * Validates selected module IDs against authoritative fresh catalog items.
 *
 * Rules:
 * - Every selected ID must be valid UUID and non-duplicate.
 * - Total selection count must not exceed MAX_SELECTION_COUNT.
 * - Every catalog item price must be safe positive integer IDR.
 * - Every selected ID must exist in catalog.
 * - Every selected module must be published (is_published = true).
 * - Cross-program selections are strictly rejected.
 * - Returns matching catalog modules sorted deterministically (sort_order asc, id tiebreaker).
 */
export function validateModuleSelectionAgainstCatalog(
  selectedIds: string[],
  catalog: SafePublicModuleDTO[],
  programId?: string
): CatalogSelectionValidationResult {
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) {
    return { valid: true, selectedModules: [] }
  }

  if (selectedIds.length > MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT) {
    return {
      valid: false,
      selectedModules: [],
      error: `Pilihan modul melebihi batas maksimum (${MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT})`,
    }
  }

  if (!Array.isArray(catalog)) {
    return { valid: false, selectedModules: [], error: 'Katalog modul tidak tersedia' }
  }

  const catalogMap = new Map<string, SafePublicModuleDTO>()
  for (const item of catalog) {
    if (item && item.id) {
      if (!isValidUuid(item.id)) {
        return {
          valid: false,
          selectedModules: [],
          error: `ID modul katalog tidak valid (${item.id})`,
        }
      }
      if (
        typeof item.price_idr !== 'number' ||
        item.price_idr <= 0 ||
        !Number.isSafeInteger(item.price_idr)
      ) {
        return {
          valid: false,
          selectedModules: [],
          error: `Harga modul katalog "${item.title}" tidak valid`,
        }
      }
      catalogMap.set(item.id.toLowerCase(), item)
    }
  }

  const selectedModules: SafePublicModuleDTO[] = []
  const seen = new Set<string>()

  for (const rawId of selectedIds) {
    if (!isValidUuid(rawId)) {
      return {
        valid: false,
        selectedModules: [],
        error: `ID modul "${rawId}" memiliki format UUID yang tidak valid`,
      }
    }
    const cleanId = rawId.toLowerCase()
    if (seen.has(cleanId)) {
      return {
        valid: false,
        selectedModules: [],
        error: `Modul duplikat terdeteksi dalam pilihan: ${cleanId}`,
      }
    }
    seen.add(cleanId)

    const moduleItem = catalogMap.get(cleanId)

    if (!moduleItem) {
      return {
        valid: false,
        selectedModules: [],
        error: `Modul dengan ID ${rawId} tidak ditemukan dalam katalog program`,
      }
    }

    if (!moduleItem.is_published) {
      return {
        valid: false,
        selectedModules: [],
        error: `Modul "${moduleItem.title}" saat ini belum dipublikasikan`,
      }
    }

    if (
      programId &&
      isValidUuid(programId) &&
      isValidUuid(moduleItem.program_id) &&
      normalizeUuid(programId) !== normalizeUuid(moduleItem.program_id)
    ) {
      return {
        valid: false,
        selectedModules: [],
        error: `Modul "${moduleItem.title}" bukan bagian dari program yang dipilih`,
      }
    }

    selectedModules.push(moduleItem)
  }

  // Deterministic sort: sort_order asc, then id tiebreaker
  selectedModules.sort((a, b) => {
    if (a.sort_order !== b.sort_order) {
      return a.sort_order - b.sort_order
    }
    return a.id.localeCompare(b.id)
  })

  return { valid: true, selectedModules }
}

/**
 * Calculates safe integer IDR total for a list of selected modules.
 */
export function calculateSelectedModulesTotal(selectedModules: SafePublicModuleDTO[]): number {
  if (!Array.isArray(selectedModules) || selectedModules.length === 0) {
    return 0
  }

  let total = 0
  for (const item of selectedModules) {
    const price = typeof item.price_idr === 'number' ? item.price_idr : 0
    if (!Number.isSafeInteger(total + price)) {
      throw new Error('Total harga modul melebihi batas safe integer')
    }
    total += price
  }

  return total
}
