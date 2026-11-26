import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { getSiteUrl, localizedPath } from "@/lib/seo";
import { createClient } from "@supabase/supabase-js";

export const revalidate = 3600;

const STATIC_PATHS = ["/", "/programs", "/kurikulum", "/tentang-kami", "/verifikasi", "/kebijakan-privasi"];

function entry(path: string, lastModified?: Date): MetadataRoute.Sitemap[number] {
  const siteUrl = getSiteUrl();
  const languages: Record<string, string> = {};
  for (const l of routing.locales) languages[l] = `${siteUrl}${localizedPath(path, l)}`;
  return {
    url: `${siteUrl}${localizedPath(path, routing.defaultLocale)}`,
    lastModified,
    alternates: { languages },
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Klien anon tanpa cookie: sitemap bisa di-cache dan hanya membaca katalog publik.
  let programs: { slug: string | null; updated_at: string | null }[] = [];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key) {
    const supabase = createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await supabase
      .from("marketing_programs")
      .select("slug, updated_at")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (error) console.error("sitemap: gagal memuat program", error.message);
    programs = data ?? [];
  }
  const programEntries = programs
    .filter((p) => p.slug)
    .flatMap((p) => {
      const updated = p.updated_at ? new Date(p.updated_at) : undefined;
      return [entry(`/program/${p.slug}`, updated), entry(`/belajar-mandiri/${p.slug}`, updated)];
    });
  return [...STATIC_PATHS.map((p) => entry(p)), ...programEntries];
}
