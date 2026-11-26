import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";

// Area login, dashboard, dan transaksi tidak perlu diindeks mesin pencari.
const PRIVATE_PATHS = [
  "/admin", "/mentor", "/siswa", "/profile", "/login", "/forgot-password", "/update-password",
  "/auth", "/api", "/verify",
  "/pembeli", "/checkout", "/kelas",
  "/en/pembeli", "/en/checkout", "/en/kelas",
];

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: PRIVATE_PATHS }],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
