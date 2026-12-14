import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isDev = process.env.NODE_ENV !== "production";

function supabaseOrigins(): string[] {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return [url.origin, `wss://${url.host}`];
  } catch {
    return ["https://*.supabase.co", "wss://*.supabase.co"];
  }
}

const supabase = supabaseOrigins();
const midtrans = ["https://app.midtrans.com", "https://app.sandbox.midtrans.com", "https://api.midtrans.com", "https://api.sandbox.midtrans.com"];

// CSP lengkap masih mode laporan (Report-Only): pelanggaran hanya dicatat di console browser,
// tidak memblokir. Setelah checkout Midtrans, video, PDF, dan login Google dicek bersih,
// ganti nama header menjadi "Content-Security-Policy" agar benar-benar diterapkan.
const reportOnlyCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${midtrans.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://images.unsplash.com https://picsum.photos https://fastly.picsum.photos https://i.pravatar.cc https://i.ytimg.com ${supabase[0]} ${midtrans.join(" ")}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabase.join(" ")} ${midtrans.join(" ")}`,
  `frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com ${supabase[0]} ${midtrans.join(" ")}`,
  `media-src 'self' blob: ${supabase[0]}`,
  "object-src 'none'",
  "base-uri 'self'",
  `form-action 'self' https://accounts.google.com ${midtrans.join(" ")}`,
].join("; ");

const securityHeaders = [
  // Bagian CSP yang aman langsung diterapkan: situs tidak bisa dipasang di iframe situs lain.
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Content-Security-Policy-Report-Only", value: reportOnlyCsp },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // PDF sertifikat dibuat di server (Server Action); muat dari node_modules apa adanya.
  serverExternalPackages: ["jspdf", "qrcode"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  redirects() {
    return [
      { source: "/siswa/attendance", destination: "/siswa/courses", permanent: false },
      { source: "/admin/marketing", destination: "/admin/marketing/programs", permanent: false },
    ];
  },
  images: {
    // Foto marketing masih dari layanan luar; next/image mengubah ukuran & format (WebP) di server.
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "picsum.photos" },
    ],
  },
};

export default withNextIntl(nextConfig);
