/**
 * src/lib/module-commerce.ts
 * 
 * Pure domain models, validators, and quote calculation engine for
 * individual course modules commerce (Package 1: Modular purchase).
 * 
 * ARCHITECTURAL BOUNDARY:
 * - Pure functions with zero side-effects, zero network calls, zero server-only dependencies.
 * - Client supplies module IDs ONLY; client NEVER supplies prices, totals, or ownership assertions.
 * - Authoritative catalog data and ownership verification MUST be supplied by the server caller.
 */

// ============================================================================
// CONSTANTS & BOUNDS
// ============================================================================

export const MODULE_COMMERCE_BOUNDS = Object.freeze({
  /** Maximum number of module IDs allowed in a single quote request (before normalization) */
  MAX_SELECTION_COUNT: 50,
  /** Minimum length for module and lesson titles */
  MIN_TITLE_LENGTH: 1,
  /** Maximum length for module and lesson titles */
  MAX_TITLE_LENGTH: 255,
  /** Maximum length for module and lesson descriptions */
  MAX_DESCRIPTION_LENGTH: 5000,
  /** Minimum allowed price for a course module in IDR (must be positive safe integer) */
  MIN_MODULE_PRICE_IDR: 1,
  /** Maximum allowed price for a course module in IDR (1 Miliar IDR) */
  MAX_MODULE_PRICE_IDR: 1_000_000_000,
  /** Maximum sort order */
  MAX_SORT_ORDER: 1_000_000,
  /** Maximum URL length for video resource references */
  MAX_URL_LENGTH: 2048,
})

// Standard RFC 4122 UUID v1-v5 regex (case-insensitive)
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// ============================================================================
// DOMAIN TYPES & DTOS
// ============================================================================

export interface CourseModule {
  id: string
  program_id: string
  title: string
  description: string | null
  price_idr: number
  sort_order: number
  is_published: boolean
  created_at: string
  updated_at: string
}

export interface CourseModuleLesson {
  id: string
  program_id: string
  module_id: string
  title: string
  description: string | null
  video_url: string | null
  sort_order: number
  is_published: boolean
  created_at: string
  updated_at: string
}

export interface ModuleAccessGrant {
  id: string
  user_id: string
  program_id: string
  module_id: string
  checkout_order_id: string
  is_active: boolean
  expires_at: string | null
  created_at: string
}

/** Safe public lesson metadata projection (video_url is strictly omitted) */
export interface SafePublicLessonDTO {
  id: string
  program_id: string
  module_id: string
  title: string
  description: string | null
  sort_order: number
  is_published: boolean
}

/** Safe public module metadata projection */
export interface SafePublicModuleDTO {
  id: string
  program_id: string
  title: string
  description: string | null
  price_idr: number
  sort_order: number
  is_published: boolean
  lessons: SafePublicLessonDTO[]
}

/** Single item snapshot in a generated quote */
export interface ModuleQuoteItem {
  readonly moduleId: string
  readonly title: string
  readonly priceIdr: number
  readonly sortOrder: number
}

/** Immutable calculation snapshot for modular checkout */
export interface ModuleQuote {
  readonly programId: string
  readonly items: ReadonlyArray<ModuleQuoteItem>
  readonly totalAmountIdr: number
  readonly itemCount: number
  readonly quoteCreatedAt: string
}

export interface CalculateQuoteInput {
  programId: string
  moduleIds: unknown
  catalogModules: Array<{
    id: string
    program_id: string
    title: string
    price_idr: number
    sort_order: number
    is_published: boolean
  }>
  ownedModuleIds?: Iterable<string>
}

export interface AuthorizedLessonVideoDTO {
  lessonId: string
  moduleId: string
  programId: string
  title: string
  videoUrl: string | null
}

// ============================================================================
// VALIDATION & NORMALIZATION HELPERS
// ============================================================================

/**
 * Validates whether an input is a valid RFC 4122 UUID string.
 */
export function isValidUuid(id: unknown): id is string {
  if (typeof id !== 'string') return false
  return UUID_REGEX.test(id.trim())
}

/**
 * Normalizes a UUID string to trimmed lowercase. Throws if invalid.
 */
export function normalizeUuid(id: unknown, fieldName: string = 'ID'): string {
  if (typeof id !== 'string') {
    throw new Error(`${fieldName} harus berupa string UUID yang valid`)
  }
  const trimmed = id.trim()
  if (!UUID_REGEX.test(trimmed)) {
    throw new Error(`${fieldName} format tidak valid (${trimmed})`)
  }
  return trimmed.toLowerCase()
}

/**
 * Validates integer IDR price: positive safe integer, strictly no floats,
 * no negative numbers, no zero, no strings, no NaN, no Infinity.
 */
export function isValidModulePrice(price: unknown): price is number {
  if (typeof price !== 'number') return false
  if (!Number.isFinite(price)) return false
  if (Number.isNaN(price)) return false
  if (!Number.isInteger(price)) return false
  if (!Number.isSafeInteger(price)) return false
  return price >= MODULE_COMMERCE_BOUNDS.MIN_MODULE_PRICE_IDR && price <= MODULE_COMMERCE_BOUNDS.MAX_MODULE_PRICE_IDR
}

/**
 * Validates module price with descriptive domain error.
 */
export function validateModulePrice(price: unknown, fieldName: string = 'Harga modul'): number {
  if (typeof price !== 'number' || !Number.isInteger(price) || !Number.isSafeInteger(price)) {
    throw new Error(`${fieldName} harus berupa bilangan bulat positif aman (safe integer) tanpa desimal`)
  }
  if (price < MODULE_COMMERCE_BOUNDS.MIN_MODULE_PRICE_IDR) {
    throw new Error(`${fieldName} harus lebih besar dari 0 IDR`)
  }
  if (price > MODULE_COMMERCE_BOUNDS.MAX_MODULE_PRICE_IDR) {
    throw new Error(`${fieldName} melebihi batas maksimum ${MODULE_COMMERCE_BOUNDS.MAX_MODULE_PRICE_IDR} IDR`)
  }
  return price
}

/**
 * Validates title text bounds.
 */
export function validateModuleTitle(title: unknown, fieldName: string = 'Judul'): string {
  if (typeof title !== 'string') {
    throw new Error(`${fieldName} harus berupa teks`)
  }
  const trimmed = title.trim()
  if (trimmed.length < MODULE_COMMERCE_BOUNDS.MIN_TITLE_LENGTH) {
    throw new Error(`${fieldName} tidak boleh kosong`)
  }
  if (trimmed.length > MODULE_COMMERCE_BOUNDS.MAX_TITLE_LENGTH) {
    throw new Error(`${fieldName} tidak boleh melebihi ${MODULE_COMMERCE_BOUNDS.MAX_TITLE_LENGTH} karakter`)
  }
  return trimmed
}

/**
 * Validates description text bounds (nullable).
 */
export function validateModuleDescription(description: unknown, fieldName: string = 'Deskripsi'): string | null {
  if (description === null || description === undefined || description === '') {
    return null
  }
  if (typeof description !== 'string') {
    throw new Error(`${fieldName} harus berupa teks atau null`)
  }
  const trimmed = description.trim()
  if (trimmed.length === 0) {
    return null
  }
  if (trimmed.length > MODULE_COMMERCE_BOUNDS.MAX_DESCRIPTION_LENGTH) {
    throw new Error(`${fieldName} tidak boleh melebihi ${MODULE_COMMERCE_BOUNDS.MAX_DESCRIPTION_LENGTH} karakter`)
  }
  return trimmed
}

/**
 * Validates sort order integer (>= 0).
 */
export function validateSortOrder(order: unknown, fieldName: string = 'Urutan'): number {
  if (typeof order !== 'number' || !Number.isInteger(order) || !Number.isSafeInteger(order)) {
    throw new Error(`${fieldName} harus berupa bilangan bulat non-negatif`)
  }
  if (order < 0) {
    throw new Error(`${fieldName} tidak boleh negatif`)
  }
  if (order > MODULE_COMMERCE_BOUNDS.MAX_SORT_ORDER) {
    throw new Error(`${fieldName} melebihi batas maksimum ${MODULE_COMMERCE_BOUNDS.MAX_SORT_ORDER}`)
  }
  return order
}

/**
 * Validates video URL string (nullable).
 * Strictly forbids userinfo credentials and invalid protocols.
 */
export function validateVideoUrl(url: unknown, fieldName: string = 'URL Video'): string | null {
  if (url === null || url === undefined || url === '') {
    return null
  }
  if (typeof url !== 'string') {
    throw new Error(`${fieldName} harus berupa teks URL atau null`)
  }
  const trimmed = url.trim()
  if (trimmed.length === 0) {
    return null
  }
  if (trimmed.length > MODULE_COMMERCE_BOUNDS.MAX_URL_LENGTH) {
    throw new Error(`${fieldName} tidak boleh melebihi ${MODULE_COMMERCE_BOUNDS.MAX_URL_LENGTH} karakter`)
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`${fieldName} harus menggunakan protokol http atau https`)
    }
    if (parsed.username || parsed.password) {
      throw new Error(`${fieldName} tidak boleh mengandung kredensial (userinfo)`)
    }
  } catch (err: any) {
    throw new Error(`${fieldName} tidak memiliki format URL yang valid: ${err.message}`)
  }
  return trimmed
}

// ============================================================================
// PURE QUOTE CALCULATION ENGINE
// ============================================================================

/**
 * Calculates an authoritative, immutable module commerce quote.
 * 
 * SECURITY & TRUST BOUNDARY:
 * 1. Bounded selection cap checked BEFORE normalization to prevent allocation attacks.
 * 2. Client provides ONLY module IDs; client prices and client ownership claims are rejected.
 * 3. Catalog items MUST be provided by the server DAL as authoritative current records.
 * 4. Rejects:
 *    - Empty selection
 *    - Excess selection (> MAX_SELECTION_COUNT)
 *    - Malformed or non-string UUIDs
 *    - Duplicate module selections
 *    - Duplicate catalog records (rejects ambiguity)
 *    - Non-boolean publication status
 *    - Unknown modules not in authoritative catalog
 *    - Unpublished / inactive modules
 *    - Cross-program selections (all selected modules must match requested programId)
 *    - Modules already owned by the user
 * 5. Guarantees safe integer arithmetic without numeric overflow.
 * 6. Returns a deeply frozen immutable snapshot suitable for checkout review and order creation.
 */
export function calculateModuleQuote(input: CalculateQuoteInput): ModuleQuote {
  // 1. Validate selection cap BEFORE normalization
  if (!Array.isArray(input.moduleIds)) {
    throw new Error('Pilihan modul harus berupa daftar (array)')
  }

  if (input.moduleIds.length === 0) {
    throw new Error('Pilihan modul tidak boleh kosong')
  }

  if (input.moduleIds.length > MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT) {
    throw new Error(`Jumlah modul yang dipilih melebihi batas maksimum (${MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT})`)
  }

  // 2. Normalize and validate programId
  const normalizedProgramId = normalizeUuid(input.programId, 'Program ID')

  // 3. Normalize module IDs and detect duplicates
  const requestedModuleIds: string[] = []
  const seenModuleIds = new Set<string>()

  for (let i = 0; i < input.moduleIds.length; i++) {
    const rawId = input.moduleIds[i]
    const normalizedId = normalizeUuid(rawId, `Modul ke-${i + 1}`)
    if (seenModuleIds.has(normalizedId)) {
      throw new Error(`Modul duplikat terdeteksi dalam pilihan: ${normalizedId}`)
    }
    seenModuleIds.add(normalizedId)
    requestedModuleIds.push(normalizedId)
  }

  // 4. Index and strictly validate authoritative catalog modules
  if (!Array.isArray(input.catalogModules)) {
    throw new Error('Data katalog modul harus berupa array')
  }

  const catalogMap = new Map<string, {
    id: string
    program_id: string
    title: string
    price_idr: number
    sort_order: number
    is_published: boolean
  }>()

  for (let i = 0; i < input.catalogModules.length; i++) {
    const cat = input.catalogModules[i]
    if (!cat || typeof cat !== 'object') {
      throw new Error(`Item katalog ke-${i + 1} tidak valid`)
    }

    const catId = normalizeUuid(cat.id, `ID Modul Katalog ke-${i + 1}`)
    if (catalogMap.has(catId)) {
      throw new Error(`Data katalog ambigu: ID modul duplikat terdeteksi (${catId})`)
    }

    const catProgId = normalizeUuid(cat.program_id, `Program ID Modul ${catId}`)
    const catTitle = validateModuleTitle(cat.title, `Judul modul katalog ${catId}`)
    const catSort = validateSortOrder(cat.sort_order ?? 0, `Urutan modul katalog ${catId}`)
    const catPrice = validateModulePrice(cat.price_idr, `Harga katalog "${catTitle}"`)

    if (typeof cat.is_published !== 'boolean') {
      throw new Error(`Status publikasi modul "${catTitle}" harus berupa boolean eksplisit`)
    }

    catalogMap.set(catId, {
      id: catId,
      program_id: catProgId,
      title: catTitle,
      price_idr: catPrice,
      sort_order: catSort,
      is_published: cat.is_published,
    })
  }

  // 5. Build normalized owned modules set
  const ownedSet = new Set<string>()
  if (input.ownedModuleIds) {
    let idx = 1
    for (const rawOwned of input.ownedModuleIds) {
      const ownedId = normalizeUuid(rawOwned, `ID Modul Terdaftar ke-${idx++}`)
      ownedSet.add(ownedId)
    }
  }

  // 6. Resolve items, verify publication, program binding, ownership, and prices
  const items: ModuleQuoteItem[] = []
  let totalAmountIdr = 0

  for (const modId of requestedModuleIds) {
    const catalogItem = catalogMap.get(modId)
    if (!catalogItem) {
      throw new Error(`Modul dengan ID ${modId} tidak ditemukan dalam katalog program`)
    }

    // Program binding check (reject cross-program selections)
    if (catalogItem.program_id !== normalizedProgramId) {
      throw new Error(`Modul "${catalogItem.title}" (${modId}) bukan bagian dari program yang dipilih`)
    }

    // Publication check (reject unpublished/draft/archived modules)
    if (catalogItem.is_published !== true) {
      throw new Error(`Modul "${catalogItem.title}" tidak aktif atau belum dipublikasikan`)
    }

    // Ownership check (reject buying already owned modules)
    if (ownedSet.has(modId)) {
      throw new Error(`Modul "${catalogItem.title}" sudah dimiliki oleh pengguna`)
    }

    const unitPrice = catalogItem.price_idr

    // Safe integer summation check
    if (!Number.isSafeInteger(totalAmountIdr + unitPrice)) {
      throw new Error('Total harga pesanan modul melebihi batas safe integer')
    }
    totalAmountIdr += unitPrice

    items.push(Object.freeze({
      moduleId: modId,
      title: catalogItem.title,
      priceIdr: unitPrice,
      sortOrder: catalogItem.sort_order,
    }))
  }

  // 7. Sort items deterministically: by sortOrder ascending, UUID localeCompare tiebreaker
  items.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder
    }
    return a.moduleId.localeCompare(b.moduleId)
  })

  // 8. Produce deeply frozen immutable quote snapshot
  const quote: ModuleQuote = Object.freeze({
    programId: normalizedProgramId,
    items: Object.freeze(items),
    totalAmountIdr,
    itemCount: items.length,
    quoteCreatedAt: new Date().toISOString(),
  })

  return quote
}
