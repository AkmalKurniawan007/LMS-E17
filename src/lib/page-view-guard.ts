// Penjaga pelacak page view marketing: validasi path, saring bot, dan batas laju sederhana.

const LOCALES = new Set(["id", "en"]);

// Segmen pertama route marketing (src/app/[locale]/(marketing)); "" = beranda.
const MARKETING_SECTIONS = new Set([
  "",
  "belajar-mandiri",
  "checkout",
  "kebijakan-privasi",
  "kelas",
  "kurikulum",
  "pembeli",
  "portfolio",
  "program",
  "programs",
  "tentang-kami",
  "verifikasi",
]);

const MAX_PATH_LENGTH = 200;
const SAFE_PATH = /^\/[A-Za-z0-9\-._~%/]*$/;

/** Path bersih (tanpa query/hash) jika itu halaman marketing; selain itu null. */
export function normalizeTrackedPath(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 512) return null;
  const path = input.split(/[?#]/, 1)[0];
  if (path.length > MAX_PATH_LENGTH || path.startsWith("//") || !SAFE_PATH.test(path)) return null;
  const segments = path.split("/").filter(Boolean);
  const offset = segments.length > 0 && LOCALES.has(segments[0]) ? 1 : 0;
  return MARKETING_SECTIONS.has(segments[offset] ?? "") ? path : null;
}

const BOT_PATTERN = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|curl|wget|python|axios|node-fetch|go-http/i;

/** User-agent kosong atau milik bot/otomasi tidak dihitung sebagai kunjungan. */
export function isLikelyBot(userAgent: string | null | undefined): boolean {
  return !userAgent || BOT_PATTERN.test(userAgent);
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidSessionId(value: string | undefined): value is string {
  return typeof value === "string" && SESSION_ID.test(value);
}

type Hit = { start: number; count: number; lastPath: string; lastAt: number };

const WINDOW_MS = 60_000;
const DUPLICATE_MS = 5_000;
const MAX_KEYS = 5_000;
const hits = new Map<string, Hit>();

/**
 * Batas laju di memori server (per instance, reset saat server restart).
 * `dedupe` menolak path yang sama dari kunci yang sama dalam 5 detik.
 */
export function allowPageView(key: string, path: string, limit: number, dedupe: boolean, now = Date.now()): boolean {
  let entry = hits.get(key);
  if (!entry || now - entry.start >= WINDOW_MS) {
    if (hits.size >= MAX_KEYS) hits.clear();
    entry = { start: now, count: 0, lastPath: "", lastAt: 0 };
    hits.set(key, entry);
  }
  if (dedupe && entry.lastPath === path && now - entry.lastAt < DUPLICATE_MS) return false;
  if (entry.count >= limit) return false;
  entry.count++;
  entry.lastPath = path;
  entry.lastAt = now;
  return true;
}
