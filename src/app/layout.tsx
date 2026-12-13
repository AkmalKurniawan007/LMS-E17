import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Archivo, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { getLocale } from "next-intl/server";
import { getAppSettings } from "@/lib/app-settings.server";
import { getSiteUrl } from "@/lib/seo";
import IdleSessionWatcher from "@/components/session/IdleSessionWatcher";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
  display: "swap",
});

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: "E17 Course | Learning Management System",
  description: "Platform manajemen pembelajaran terpadu untuk bootcamp E17 Course — pelatihan berstandar nasional.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Locale dari next-intl (marketing /en -> "en"); halaman LMS jatuh ke default "id".
  const [locale, { idleTimeoutMinutes }] = await Promise.all([getLocale(), getAppSettings()]);
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${archivo.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col font-sans">
        <IdleSessionWatcher idleTimeoutMinutes={idleTimeoutMinutes} />
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}

