/**
 * src/lib/marketing-return-path.ts
 * Safe Navigation & Return Path Sanitization for Marketing Auth Flows
 * 
 * Protects login, registration, modal, notifications, and redirects
 * against open redirects, protocol-relative URLs, control characters,
 * backslash bypasses, and unauthorized escalation into internal LMS roles (admin/mentor/siswa).
 */

const ALLOWED_MARKETING_PREFIXES = [
  '/',
  '/programs',
  '/program/',
  '/kurikulum',
  '/tentang-kami',
  '/verifikasi',
  '/belajar-mandiri/',
  '/checkout',
  '/pembeli/kelas-saya',
  '/pembeli/akun',
  '/pembeli/riwayat-chat',
  '/pembeli/publikasi-portofolio',
  '/pembeli/payment/',
  '/portfolio/',
]

const FORBIDDEN_ESCALATION_PREFIXES = [
  '/admin',
  '/mentor',
  '/siswa',
  '/api/',
  '/auth/',
]

const ALLOWED_QUERY_PARAMS = new Set([
  'program',
  'tier',
  'modules',
  'selectedmodules',
  'orderId',
  'reason',
  'ref',
  'locale',
  'error',
])

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface NormalizedModuleSelection {
  valid: boolean
  hasSelection: boolean
  normalized?: string
  error?: string
}

/**
 * Shared module selection normalizer across helpers, return paths, and UI entrypoints.
 * Enforces UUID format, uniqueness, max 50 bound, case-insensitivity, and consistency.
 * Distinguishes absent null/undefined from present empty strings/tokens.
 */
export function normalizeModuleSelection(
  rawModules?: string | null,
  rawSelectedModules?: string | null
): NormalizedModuleSelection {
  const isModulesPresent = rawModules !== undefined && rawModules !== null
  const isSelectedPresent = rawSelectedModules !== undefined && rawSelectedModules !== null

  if (!isModulesPresent && !isSelectedPresent) {
    return { valid: true, hasSelection: false }
  }

  const parseTokens = (
    rawInput: string | null | undefined,
    isPresent: boolean
  ): { valid: boolean; tokens: string[] } => {
    if (!isPresent) return { valid: true, tokens: [] }
    if (typeof rawInput !== 'string') return { valid: false, tokens: [] }
    const trimmed = rawInput.trim()
    if (trimmed.length === 0) {
      // Explicit blank/whitespace parameter is an invalid selection, NOT absence!
      return { valid: false, tokens: [] }
    }
    // Reject leading or trailing comma
    if (trimmed.startsWith(',') || trimmed.endsWith(',')) {
      return { valid: false, tokens: [] }
    }
    // Reject empty comma tokens (e.g. A,,B or A, ,B)
    const rawTokens = trimmed.split(',')
    if (rawTokens.some((t) => t.trim().length === 0)) {
      return { valid: false, tokens: [] }
    }
    if (rawTokens.length > 50) {
      return { valid: false, tokens: [] }
    }
    const seen = new Set<string>()
    const tokens: string[] = []
    for (const rawToken of rawTokens) {
      const token = rawToken.trim()
      const lower = token.toLowerCase()
      if (!UUID_REGEX.test(token) || seen.has(lower)) {
        return { valid: false, tokens: [] }
      }
      seen.add(lower)
      tokens.push(token)
    }
    return { valid: true, tokens }
  }

  const parsedM = parseTokens(rawModules, isModulesPresent)
  if (isModulesPresent && !parsedM.valid) {
    return { valid: false, hasSelection: true, error: 'invalid_selection' }
  }

  const parsedS = parseTokens(rawSelectedModules, isSelectedPresent)
  if (isSelectedPresent && !parsedS.valid) {
    return { valid: false, hasSelection: true, error: 'invalid_selection' }
  }

  if (isModulesPresent && isSelectedPresent) {
    if (parsedM.tokens.length !== parsedS.tokens.length) {
      return { valid: false, hasSelection: true, error: 'invalid_selection' }
    }
    for (let i = 0; i < parsedM.tokens.length; i++) {
      if (parsedM.tokens[i].toLowerCase() !== parsedS.tokens[i].toLowerCase()) {
        return { valid: false, hasSelection: true, error: 'invalid_selection' }
      }
    }
  }

  const activeTokens = parsedM.tokens.length > 0 ? parsedM.tokens : parsedS.tokens
  return {
    valid: true,
    hasSelection: true,
    normalized: activeTokens.join(','),
  }
}

export interface MarketingQuerySelection {
  next: string | null
  program: string | null
  tier: string | null
  modules: string | null
  selectedmodules: string | null
  error: string | null
  isSelectionInvalid: boolean
  hasSelection: boolean
}

/**
 * Shared query selection parser reading all case-insensitive selection entries
 * from URLSearchParams or similar searchParams containers.
 */
export function parseMarketingQueryParams(
  searchParams: { forEach?: (cb: (val: string, key: string) => void) => void } | URLSearchParams | null | undefined
): MarketingQuerySelection {
  if (!searchParams || typeof searchParams.forEach !== 'function') {
    return {
      next: null,
      program: null,
      tier: null,
      modules: null,
      selectedmodules: null,
      error: null,
      isSelectionInvalid: false,
      hasSelection: false,
    }
  }

  let next: string | null = null
  let program: string | null = null
  let tier: string | null = null
  let rawError: string | null = null
  const modulesValues: string[] = []
  const selectedModulesValues: string[] = []
  const seenContext = new Set<string>()
  let ambiguousContext = false

  searchParams.forEach((val, key) => {
    const lower = key.toLowerCase()
    if (lower === 'next' || lower === 'program' || lower === 'tier') {
      if (seenContext.has(lower)) ambiguousContext = true
      seenContext.add(lower)
    }
    if (lower === 'next' && next === null) next = val
    if (lower === 'program' && program === null) program = val
    if (lower === 'tier' && tier === null) tier = val
    if (lower === 'error' && rawError === null) rawError = val
    if (lower === 'modules') modulesValues.push(val)
    if (lower === 'selectedmodules') selectedModulesValues.push(val)
  })

  const isRepeated = modulesValues.length > 1 || selectedModulesValues.length > 1
  let isSelectionInvalid = ambiguousContext || isRepeated || (rawError === 'invalid_selection')
  let normalizedModules: string | null = null
  const hasSelection = modulesValues.length > 0 || selectedModulesValues.length > 0

  if (!isSelectionInvalid && hasSelection) {
    const norm = normalizeModuleSelection(
      modulesValues.length > 0 ? modulesValues[0] : null,
      selectedModulesValues.length > 0 ? selectedModulesValues[0] : null
    )
    if (!norm.valid) {
      isSelectionInvalid = true
    } else {
      normalizedModules = norm.normalized || null
    }
  }

  return {
    next: ambiguousContext ? null : next,
    program: ambiguousContext ? null : program,
    tier: ambiguousContext ? null : tier,
    modules: normalizedModules,
    selectedmodules: null,
    error: isSelectionInvalid ? 'invalid_selection' : rawError,
    isSelectionInvalid,
    hasSelection,
  }
}


/**
 * Checks if a path begins with an allowed marketing route and does not match any
 * internal escalation route.
 */
function isAllowedMarketingPathname(pathname: string): boolean {
  if (!pathname.startsWith('/')) return false

  for (const forbidden of FORBIDDEN_ESCALATION_PREFIXES) {
    if (pathname === forbidden || pathname.startsWith(forbidden + '/') || pathname.startsWith(forbidden + '?')) {
      return false
    }
  }

  // Exact matches
  if (pathname === '/' || pathname === '/programs' || pathname === '/kurikulum' || pathname === '/tentang-kami' || pathname === '/verifikasi' || pathname === '/checkout' || pathname === '/pembeli/kelas-saya' || pathname === '/pembeli/akun' || pathname === '/pembeli/riwayat-chat' || pathname === '/pembeli/publikasi-portofolio') {
    return true
  }

  // Prefix matches
  if (pathname.startsWith('/program/') || pathname.startsWith('/belajar-mandiri/') || pathname.startsWith('/pembeli/payment/') || pathname.startsWith('/portfolio/')) {
    return true
  }

  return false
}

/**
 * Sanitizes a redirect destination (`next` parameter).
 * Rejects:
 * - External hosts (http://, https://, ftp://, etc.)
 * - Protocol-relative hosts (//evil.com)
 * - Backslash tricks (/\evil, \evil, %5c)
 * - Control characters (\0, \r, \n, tabs)
 * - LMS escalation paths (/admin, /mentor, /siswa)
 * Preserves:
 * - Valid marketing routes
 * - Optional locale prefix (/en or /id)
 * - Whitelisted query parameters (program, tier, selectedmodules, etc.)
 */
export function sanitizeMarketingReturnPath(
  rawNext: string | null | undefined,
  options?: {
    defaultPath?: string
    currentLocale?: string
  }
): string {
  const fallback = options?.defaultPath || (options?.currentLocale === 'en' ? '/en' : '/')

  if (!rawNext || typeof rawNext !== 'string') {
    return fallback
  }

  // 1. Block control characters (tested on raw input before trimming)
  if (/[\x00-\x1F\x7F]/.test(rawNext)) {
    return fallback
  }

  const trimmed = rawNext.trim()
  if (!trimmed) return fallback

  // 2. Block backslashes in raw or encoded form
  if (trimmed.includes('\\') || /%5c/i.test(trimmed)) {
    return fallback
  }

  // 3. Block schemes (http:, https:, javascript:, data:, vbscript:)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return fallback
  }

  // 4. Block protocol-relative (starts with // or /%2f)
  if (trimmed.startsWith('//') || /^\/%2f/i.test(trimmed)) {
    return fallback
  }

  // 5. Must start with a single slash
  if (!trimmed.startsWith('/')) {
    return fallback
  }

  // 6. Test URL-decoded version for sneaky bypasses
  try {
    const decoded = decodeURIComponent(trimmed)
    if (decoded.includes('\\') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded) || decoded.startsWith('//')) {
      return fallback
    }
  } catch {
    return fallback
  }

  // 7. Parse pathname and query using a dummy origin
  try {
    const parsed = new URL(trimmed, 'http://localhost')
    let pathname = parsed.pathname

    // Extract locale if present (/en or /id)
    let localePrefix = ''
    if (pathname === '/en' || pathname.startsWith('/en/')) {
      localePrefix = '/en'
      pathname = pathname.substring(3) || '/'
    } else if (pathname === '/id' || pathname.startsWith('/id/')) {
      localePrefix = '/id'
      pathname = pathname.substring(3) || '/'
    } else if (options?.currentLocale === 'en' && !pathname.startsWith('/en')) {
      // Keep user's active locale if not explicitly specified
      localePrefix = '/en'
    }

    if (!isAllowedMarketingPathname(pathname)) {
      return fallback
    }

    // Collect allowed query parameters case-insensitively
    const modulesValues: string[] = []
    const selectedModulesValues: string[] = []
    const paramEntries: Array<{ key: string; val: string; lower: string }> = []

    parsed.searchParams.forEach((val, key) => {
      const lower = key.toLowerCase()
      if (lower === 'modules') {
        modulesValues.push(val)
      } else if (lower === 'selectedmodules') {
        selectedModulesValues.push(val)
      }
      if (ALLOWED_QUERY_PARAMS.has(lower)) {
        paramEntries.push({ key, val, lower })
      }
    })

    for (const field of ['program', 'tier']) {
      if (paramEntries.filter(({ lower }) => lower === field).length > 1) return fallback
    }

    const sanitizedParams = new URLSearchParams()
    let hasInvalidSelection = false
    let normalizedModules: string | null = null

    if (modulesValues.length > 1 || selectedModulesValues.length > 1) {
      hasInvalidSelection = true
    } else if (modulesValues.length === 1 || selectedModulesValues.length === 1) {
      const norm = normalizeModuleSelection(modulesValues[0], selectedModulesValues[0])
      if (norm.hasSelection) {
        if (!norm.valid) {
          hasInvalidSelection = true
        } else {
          normalizedModules = norm.normalized!
        }
      }
    }

    let modulesInserted = false
    let errorInserted = false

    for (const { key, val, lower } of paramEntries) {
      if (lower === 'modules' || lower === 'selectedmodules') {
        if (!modulesInserted) {
          modulesInserted = true
          if (hasInvalidSelection && !errorInserted) {
            sanitizedParams.set('error', 'invalid_selection')
            errorInserted = true
          } else if (normalizedModules) {
            sanitizedParams.set('modules', normalizedModules)
          }
        }
      } else if (lower === 'error') {
        if (hasInvalidSelection) {
          if (!errorInserted) {
            sanitizedParams.set('error', 'invalid_selection')
            errorInserted = true
          }
        } else if (!sanitizedParams.has('error')) {
          if (!/[\x00-\x1F\x7F<>"'`\\]/.test(val)) {
            sanitizedParams.set(key, val.slice(0, 500))
          }
        }
      } else {
        if (!/[\x00-\x1F\x7F<>"'`\\]/.test(val)) {
          sanitizedParams.set(lower === 'program' || lower === 'tier' ? lower : key, val.slice(0, 500))
        }
      }
    }

    if (hasInvalidSelection) {
      sanitizedParams.set('error', 'invalid_selection')
      if (pathname === '/checkout') {
        const prog = parsed.searchParams.get('program')
        if (prog && !/[\x00-\x1F\x7F<>"'`\\]/.test(prog)) {
          pathname = `/belajar-mandiri/${encodeURIComponent(prog.slice(0, 100))}`
        } else {
          pathname = '/'
        }
      }
    }

    const finalPathname = localePrefix ? (pathname === '/' ? localePrefix : `${localePrefix}${pathname}`) : pathname
    const queryString = sanitizedParams.toString()

    return queryString ? `${finalPathname}?${queryString}` : finalPathname
  } catch {
    return fallback
  }
}

/**
 * Validates action_url for in-app notification clicks.
 * Never allows arbitrary javascript: or external domains.
 */
export function isSafeActionUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false
  if (/[\x00-\x1F\x7F]/.test(url)) return false
  const trimmed = url.trim()
  if (!trimmed.startsWith('/')) return false
  if (trimmed.startsWith('//') || trimmed.includes('\\')) return false
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false
  return true
}

/**
 * Constructs cross-links between login and register with preserved return params
 * (program, tier, selectedmodules, and next).
 * Encodes safe rejection next when selections are invalid or conflicting so authenticated
 * middleware redirects land safely on non-checkout landings.
 */
export interface AuthContextReconciliation {
  valid: boolean
  safeNext: string
  error: string | null
}

/**
 * Reconciles outer context (program, tier, modules) with explicit next destination.
 * Preserves explicit route priority when compatible.
 * Rejects on program or non-equivalent tier conflict, or conflicting module selections,
 * returning a safe non-checkout landing URL.
 */
export function reconcileAuthContext(input: {
  next?: string | null
  program?: string | null
  tier?: string | null
  modules?: string | null
  selectedmodules?: string | null
  error?: string | null
  locale?: string | null
}): AuthContextReconciliation {
  const base = input.locale === 'en' ? '/en' : ''

  const buildSafeLanding = (prog?: string | null) => {
    if (prog) {
      return `${base}/belajar-mandiri/${encodeURIComponent(prog)}?error=invalid_selection`
    }
    return base ? `${base}?error=invalid_selection` : '/?error=invalid_selection'
  }

  const isInvalidError =
    input.error === 'invalid_selection' ||
    (typeof input.error === 'string' && input.error.includes('invalid_selection'))

  const outerNorm = normalizeModuleSelection(
    typeof input.modules === 'string' ? input.modules : undefined,
    typeof input.selectedmodules === 'string' ? input.selectedmodules : undefined
  )

  if (isInvalidError || (outerNorm.hasSelection && !outerNorm.valid)) {
    return {
      valid: false,
      safeNext: buildSafeLanding(input.program),
      error: 'invalid_selection',
    }
  }

  if (!input.next) {
    return {
      valid: true,
      safeNext: '',
      error: null,
    }
  }

  const safeNext = sanitizeMarketingReturnPath(input.next, { currentLocale: input.locale || undefined })
  if (!safeNext || safeNext === '/' || safeNext === '/en') {
    return {
      valid: true,
      safeNext: safeNext || (base || '/'),
      error: null,
    }
  }

  if (safeNext.includes('error=invalid_selection')) {
    return {
      valid: false,
      safeNext,
      error: 'invalid_selection',
    }
  }

  try {
    const nextParsed = new URL(safeNext, 'http://localhost')
    const nextModules: string[] = []
    const nextSelectedModules: string[] = []

    nextParsed.searchParams.forEach((val, key) => {
      const lower = key.toLowerCase()
      if (lower === 'modules') nextModules.push(val)
      if (lower === 'selectedmodules') nextSelectedModules.push(val)
    })

    if (nextModules.length > 1 || nextSelectedModules.length > 1) {
      return {
        valid: false,
        safeNext: buildSafeLanding(input.program),
        error: 'invalid_selection',
      }
    }

    const nextNorm = normalizeModuleSelection(nextModules[0], nextSelectedModules[0])
    if (nextNorm.hasSelection && !nextNorm.valid) {
      return {
        valid: false,
        safeNext: buildSafeLanding(input.program),
        error: 'invalid_selection',
      }
    }

    const queryProgram = nextParsed.searchParams.get('program')?.trim() || null
    const queryTier = nextParsed.searchParams.get('tier')?.trim() || null
    const pathWithoutLocale = nextParsed.pathname.replace(/^\/(?:en|id)(?=\/|$)/, '')
    const modularMatch = pathWithoutLocale.match(/^\/belajar-mandiri\/([^/?#]+)/)
    const programMatch = pathWithoutLocale.match(/^\/program\/([^/?#]+)/)
    const pathMatch = modularMatch || programMatch
    const pathProgram = pathMatch ? decodeURIComponent(pathMatch[1]).trim() : null

    // The route identifies the program independently of query/outer context.
    // Never let a compatible query hide a contradictory path or modular tier.
    if (
      (pathProgram && queryProgram && pathProgram.toLowerCase() !== queryProgram.toLowerCase()) ||
      (modularMatch && queryTier && !['junior', 'self_paced'].includes(queryTier.toLowerCase()))
    ) {
      return {
        valid: false,
        safeNext: buildSafeLanding(input.program),
        error: 'invalid_selection',
      }
    }

    const nextProgram = pathProgram || queryProgram
    const nextTier = modularMatch ? 'junior' : queryTier
    const outerProgram = input.program ? input.program.trim() : null
    const cleanNextProg = nextProgram ? nextProgram.trim() : null

    if (outerProgram && cleanNextProg && outerProgram.toLowerCase() !== cleanNextProg.toLowerCase()) {
      return {
        valid: false,
        safeNext: buildSafeLanding(outerProgram),
        error: 'invalid_selection',
      }
    }

    const outerTier = input.tier ? input.tier.trim() : null
    const cleanNextTier = nextTier ? nextTier.trim() : null

    if (outerTier && cleanNextTier) {
      const normOuterTier = outerTier.toLowerCase()
      const normNextTier = cleanNextTier.toLowerCase()
      const isJuniorA = normOuterTier === 'junior' || normOuterTier === 'self_paced'
      const isJuniorB = normNextTier === 'junior' || normNextTier === 'self_paced'
      const isEquiv = normOuterTier === normNextTier || (isJuniorA && isJuniorB)
      if (!isEquiv) {
        return {
          valid: false,
          safeNext: buildSafeLanding(outerProgram || cleanNextProg),
          error: 'invalid_selection',
        }
      }
    }

    if (outerNorm.hasSelection && nextNorm.hasSelection) {
      if (outerNorm.normalized?.toLowerCase() !== nextNorm.normalized?.toLowerCase()) {
        return {
          valid: false,
          safeNext: buildSafeLanding(outerProgram || cleanNextProg),
          error: 'invalid_selection',
        }
      }
    }

    if (outerNorm.hasSelection && outerNorm.valid) {
      const keysToDelete: string[] = []
      nextParsed.searchParams.forEach((_, k) => {
        const l = k.toLowerCase()
        if (l === 'modules' || l === 'selectedmodules') keysToDelete.push(k)
      })
      keysToDelete.forEach((k) => nextParsed.searchParams.delete(k))
      nextParsed.searchParams.set('modules', outerNorm.normalized!)
    } else if (!outerNorm.hasSelection && nextNorm.hasSelection && nextNorm.valid) {
      const keysToDelete: string[] = []
      nextParsed.searchParams.forEach((_, k) => {
        const l = k.toLowerCase()
        if (l === 'modules' || l === 'selectedmodules') keysToDelete.push(k)
      })
      keysToDelete.forEach((k) => nextParsed.searchParams.delete(k))
      nextParsed.searchParams.set('modules', nextNorm.normalized!)
    }

    if (pathWithoutLocale === '/checkout') {
      if (outerProgram && !queryProgram) nextParsed.searchParams.set('program', outerProgram)
      if (outerTier && !queryTier) nextParsed.searchParams.set('tier', outerTier)
    }

    const finalSafeNext = nextParsed.pathname + (nextParsed.search ? `?${nextParsed.searchParams.toString()}` : '')
    return {
      valid: true,
      safeNext: finalSafeNext,
      error: null,
    }
  } catch {
    return {
      valid: true,
      safeNext,
      error: null,
    }
  }
}

/**
 * Reconciles component modal props with parsed query basket BEFORE precedence.
 * Detects conflicts between props and query, rejecting invalid or mismatched selections.
 */
export function reconcileModalBasket(
  modulesProp: string | null | undefined,
  querySelection: MarketingQuerySelection
): { modules: string | null; error: string | null; isSelectionInvalid: boolean } {
  if (querySelection.isSelectionInvalid || querySelection.error === 'invalid_selection') {
    return { modules: null, error: 'invalid_selection', isSelectionInvalid: true }
  }

  const propIsPresent = modulesProp !== undefined && modulesProp !== null
  if (propIsPresent) {
    if (typeof modulesProp !== 'string') {
      return { modules: null, error: 'invalid_selection', isSelectionInvalid: true }
    }
    const propNorm = normalizeModuleSelection(modulesProp, null)
    if (!propNorm.valid) {
      return { modules: null, error: 'invalid_selection', isSelectionInvalid: true }
    }

    if (querySelection.hasSelection && querySelection.modules) {
      const matchNorm = normalizeModuleSelection(modulesProp, querySelection.modules)
      if (!matchNorm.valid) {
        return { modules: null, error: 'invalid_selection', isSelectionInvalid: true }
      }
      return { modules: matchNorm.normalized || null, error: null, isSelectionInvalid: false }
    }

    return { modules: propNorm.normalized || null, error: null, isSelectionInvalid: false }
  }

  return {
    modules: querySelection.modules,
    error: querySelection.error,
    isSelectionInvalid: false,
  }
}

export function buildMarketingAuthLink(
  target: 'login' | 'register',
  params: {
    next?: string | null
    program?: string | null
    tier?: string | null
    modules?: string | null
    selectedmodules?: string | null
    locale?: string | null
    error?: string | null
  }
): string {
  const baseLocale = params.locale === 'en' ? '/en' : ''
  const base = params.locale === 'en' ? `/en/pembeli/${target}` : `/pembeli/${target}`
  const search = new URLSearchParams()

  const reconciled = reconcileAuthContext({
    next: params.next,
    program: params.program,
    tier: params.tier,
    modules: params.modules,
    selectedmodules: params.selectedmodules,
    error: params.error,
    locale: params.locale === 'en' ? 'en' : 'id',
  })

  const norm = normalizeModuleSelection(params.modules, params.selectedmodules)

  if (params.program) search.set('program', params.program.slice(0, 100))
  if (params.tier) search.set('tier', params.tier.slice(0, 50))

  if (!reconciled.valid) {
    search.set('error', 'invalid_selection')
    search.set('next', reconciled.safeNext)
  } else {
    if (norm.hasSelection && norm.valid) {
      search.set('modules', norm.normalized!)
    }
    if (reconciled.safeNext && reconciled.safeNext !== '/' && reconciled.safeNext !== '/en') {
      search.set('next', reconciled.safeNext)
    }
  }

  const qs = search.toString()
  return qs ? `${base}?${qs}` : base
}
