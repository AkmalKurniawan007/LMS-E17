import type { Metadata } from "next";
import { routing } from "@/i18n/routing";

/** Origin publik situs. Diambil dari NEXT_PUBLIC_SITE_URL; fallback lokal hanya untuk dev. */
export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  try {
    if (raw) return new URL(raw).origin;
  } catch {
    // abaikan nilai tidak valid, pakai fallback
  }
  return "http://localhost:3000";
}

/** Path publik per locale sesuai `localePrefix: 'as-needed'` (default locale tanpa prefix). */
export function localizedPath(path: string, locale: string): string {
  const clean = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  if (locale === routing.defaultLocale) return clean || "/";
  return `/${locale}${clean}`;
}

/** canonical + hreflang untuk halaman marketing. */
export function localizedAlternates(path: string, locale: string): Metadata["alternates"] {
  const languages: Record<string, string> = {};
  for (const l of routing.locales) languages[l] = localizedPath(path, l);
  languages["x-default"] = localizedPath(path, routing.defaultLocale);
  return { canonical: localizedPath(path, locale), languages };
}

export function ogLocale(locale: string): string {
  return locale === "en" ? "en_US" : "id_ID";
}
