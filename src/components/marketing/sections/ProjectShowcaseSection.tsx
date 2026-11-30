"use client";

import React, { useState, Suspense } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { 
  PlayCircle, 
  Laptop, 
  Users, 
  CheckCircle2, 
  Award, 
  ChevronRight, 
  ChevronDown, 
  Check, 
  Sparkles,
  ArrowRight
} from "lucide-react";
import { Link, useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { 
  formatPrice, 
  getDiscountPercent, 
  PricingTier 
} from "../data/marketing-data";
import CheckoutLoginModal from "./CheckoutLoginModal";

export default function ProjectShowcaseSection(props: { isLoggedIn?: boolean; dynamicPrograms?: any[] }) {
  const tLoading = useTranslations("Showcase")("loading");
  return (
    <Suspense fallback={<div className="py-24 text-center text-[16px] text-[var(--color-muted)]">{tLoading}</div>}>
      <ProjectShowcaseInner {...props} />
    </Suspense>
  );
}

function ProjectShowcaseInner({ isLoggedIn = false, dynamicPrograms }: { isLoggedIn?: boolean; dynamicPrograms?: any[] }) {
  const programsToUse: any[] = dynamicPrograms ?? [];
  const router = useRouter();
  const t = useTranslations("Showcase");
  const shouldReduceMotion = useReducedMotion();

  // State untuk perbandingan paket (drawer/accordion)
  const [showPricingTiers, setShowPricingTiers] = useState(true);

  // Ambil program utama atau pertama sebagai referensi harga & paket
  // Program flagship menjadi pilihan awal; pengunjung bisa berganti program di perbandingan paket.
  const defaultFeatured = programsToUse.find((p: any) => p.is_flagship) || programsToUse[0];
  const [selectedProgramId, setSelectedProgramId] = useState<string | undefined>(defaultFeatured?.id);
  const featuredProgram = programsToUse.find((p: any) => p.id === selectedProgramId) || defaultFeatured;
  const hasCatalog = Boolean(featuredProgram);

  // Hitung harga termurah dari semua program & tier yang ada
  const allPrices: number[] = [];
  programsToUse.forEach((p: any) => {
    if (Array.isArray(p.tiers)) {
      p.tiers.forEach((t: any) => {
        const pr = Number(t.price);
        if (pr > 0) allPrices.push(pr);
      });
    }
    if (p.price && Number(p.price) > 0) {
      allPrices.push(Number(p.price));
    }
  });
  const minPrice = allPrices.length > 0 ? Math.min(...allPrices) : null;

  // State modal login/checkout
  const [authTrigger, setAuthTrigger] = useState<HTMLButtonElement | null>(null);
  const [authSelectedProgram, setAuthSelectedProgram] = useState<any>(undefined);
  const [authSelectedTier, setAuthSelectedTier] = useState<PricingTier | undefined>(undefined);

  const handleCheckoutClick = (tier: PricingTier | any, trigger: HTMLButtonElement) => {
    if (!featuredProgram) return;
    const tierType = tier.tier_type ?? tier.type;
    const programSlug = featuredProgram.slug || featuredProgram.id;
    
    // Paket 1 (Self Paced) navigates directly to public modular landing page even logged out
    if (tierType === "junior" || tierType === "self_paced") {
      router.push(`/belajar-mandiri/${programSlug}`);
      return;
    }

    if (isLoggedIn) {
      router.push(`/checkout?program=${programSlug}&tier=${tierType}`);
    } else {
      setAuthSelectedProgram(featuredProgram);
      setAuthSelectedTier(tier);
      setAuthTrigger(trigger);
    }
  };

  return (
    <>
      <CheckoutLoginModal
        isOpen={authTrigger !== null}
        onClose={() => setAuthTrigger(null)}
        trigger={authTrigger}
        program={authSelectedProgram}
        tier={authSelectedTier}
      />

      {/* Container dengan id="projects" dan id="pricing" serta scroll-margin-top agar tidak tertutup navbar */}
      <section 
        id="projects" 
        className="relative py-20 md:py-28 bg-[var(--color-paper)] text-[var(--color-ink)] scroll-mt-28 overflow-hidden"
      >
        {/* Anchor point #pricing untuk menjaga kompatibilitas link lama */}
        <div id="pricing" aria-hidden className="absolute -top-28 left-0 w-0 h-0 pointer-events-none" />

        {/* Ambient Subtle Background Accents */}
        <div 
          aria-hidden 
          className="absolute -top-32 right-1/4 w-[450px] h-[450px] bg-[var(--color-signal)]/10 rounded-full blur-[130px] pointer-events-none" 
        />
        <div 
          aria-hidden 
          className="absolute -bottom-32 left-10 w-[400px] h-[400px] bg-blue-500/5 rounded-full blur-[120px] pointer-events-none" 
        />

        <div className="max-w-[1200px] mx-auto px-6 relative z-10">

          {/* 1. Judul & Subjudul */}
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.5 }}
            className="text-center max-w-3xl mx-auto mb-14 md:mb-16"
          >
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[var(--color-signal)]/15 border border-[var(--color-signal)]/30 text-[var(--color-ink)] font-bold text-[14px] mb-4">
              <Sparkles className="w-4 h-4 text-[var(--color-bronze)]" />
              <span>{t("badge")}</span>
            </div>

            <h2 className="font-display italic uppercase text-[34px] md:text-[46px] lg:text-[54px] font-black tracking-tight leading-[1.08] text-[var(--color-ink)] mb-4">
              {t("title1")} <br className="hidden sm:block" />
              <span className="text-[var(--color-signal-deep)]">{t("title2")}</span>
            </h2>

            <p className="text-[17px] md:text-[19px] text-[var(--color-muted)] font-medium leading-relaxed max-w-2xl mx-auto">
              {t("subtitle")}
            </p>
          </motion.div>

          {/* 2. Grid Kartu: Bento Sempurna (Baris Atas: 2 Kartu Lebar, Baris Bawah: 3 Kartu Seimbang) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-6 mb-12">
            
            {/* KARTU 1: Video Belajar Dari Nol (6 cols desktop) */}
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.4 }}
              className="lg:col-span-6 bg-white border border-[var(--color-cream-line)] rounded-[24px] p-7 md:p-8 flex flex-col justify-between shadow-sm hover:shadow-xl hover:border-[var(--color-signal)]/60 hover:-translate-y-1 transition-all duration-300 relative group overflow-hidden"
            >
              <div>
                <div className="flex items-center justify-between gap-4 mb-6">
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-[var(--color-signal)] shrink-0 shadow-sm">
                    <PlayCircle className="w-7 h-7 text-[var(--color-bronze)]" />
                  </div>
                  <span className="inline-block px-3.5 py-1.5 rounded-full text-[14px] font-bold text-gray-700 bg-gray-100 border border-gray-200">
                    {t("all_packages")}
                  </span>
                </div>

                <h3 className="font-display italic uppercase text-[22px] md:text-[25px] font-black text-[var(--color-ink)] mb-3 leading-snug">
                  {t("c1_title")}
                </h3>

                <p className="text-[16px] text-[var(--color-muted)] leading-relaxed mb-6">
                  {t("c1_desc")}
                </p>
              </div>

              {/* Micro Pills Preview */}
              <div className="flex flex-wrap gap-2 pt-4 border-t border-[var(--color-cream-line)]">
                <span className="px-3 py-1 rounded-lg bg-[var(--color-paper)] text-[14px] font-medium text-gray-700">
                  {t("c1_p1")}
                </span>
                <span className="px-3 py-1 rounded-lg bg-[var(--color-paper)] text-[14px] font-medium text-gray-700">
                  {t("c1_p2")}
                </span>
                <span className="px-3 py-1 rounded-lg bg-[var(--color-paper)] text-[14px] font-medium text-gray-700">
                  {t("c1_p3")}
                </span>
              </div>
            </motion.div>

            {/* KARTU 2: Praktik Langsung Bikin Aplikasi (6 cols desktop) */}
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.4, delay: shouldReduceMotion ? 0 : 0.08 }}
              className="lg:col-span-6 bg-white border border-[var(--color-cream-line)] rounded-[24px] p-7 md:p-8 flex flex-col justify-between shadow-sm hover:shadow-xl hover:border-[var(--color-signal)]/60 hover:-translate-y-1 transition-all duration-300 relative group overflow-hidden"
            >
              <div>
                <div className="flex items-center justify-between gap-4 mb-6">
                  <div className="w-14 h-14 rounded-2xl bg-[var(--color-ink)]/10 border border-[var(--color-ink)]/20 flex items-center justify-center text-[var(--color-ink)] shrink-0 shadow-sm">
                    <Laptop className="w-7 h-7 text-[var(--color-ink)]" />
                  </div>
                  <span className="inline-block px-3.5 py-1.5 rounded-full text-[14px] font-bold text-gray-700 bg-gray-100 border border-gray-200">
                    {t("all_packages")}
                  </span>
                </div>

                <h3 className="font-display italic uppercase text-[22px] md:text-[25px] font-black text-[var(--color-ink)] mb-3 leading-snug">
                  {t("c2_title")}
                </h3>

                <p className="text-[16px] text-[var(--color-muted)] leading-relaxed mb-6">
                  {t("c2_desc")}
                </p>
              </div>

              {/* Micro Pills Preview */}
              <div className="flex flex-wrap gap-2 pt-4 border-t border-[var(--color-cream-line)]">
                <span className="px-3 py-1 rounded-lg bg-[var(--color-paper)] text-[14px] font-medium text-gray-700">
                  {t("c2_p1")}
                </span>
                <span className="px-3 py-1 rounded-lg bg-[var(--color-paper)] text-[14px] font-medium text-gray-700">
                  {t("c2_p2")}
                </span>
                <span className="px-3 py-1 rounded-lg bg-[var(--color-paper)] text-[14px] font-medium text-gray-700">
                  {t("c2_p3")}
                </span>
              </div>
            </motion.div>

            {/* KARTU 3: Mentoring Live Via Zoom (4 cols desktop) */}
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.4, delay: shouldReduceMotion ? 0 : 0.12 }}
              className="md:col-span-1 lg:col-span-4 bg-white border border-[var(--color-cream-line)] rounded-[24px] p-7 flex flex-col justify-between shadow-sm hover:shadow-xl hover:border-blue-400/60 hover:-translate-y-1 transition-all duration-300"
            >
              <div>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 shrink-0">
                    <Users className="w-6 h-6 text-blue-600" />
                  </div>
                  <span className="inline-block px-3 py-1 rounded-full text-[14px] font-bold text-blue-700 bg-blue-50 border border-blue-200">
                    {t("mentoring_plus")}
                  </span>
                </div>

                <h3 className="font-display italic uppercase text-[20px] md:text-[22px] font-black text-[var(--color-ink)] mb-3 leading-snug">
                  {t("c3_title")}
                </h3>

                <p className="text-[15px] md:text-[16px] text-[var(--color-muted)] leading-relaxed">
                  {t("c3_desc")}
                </p>
              </div>

              <div className="pt-4 border-t border-[var(--color-cream-line)] mt-6">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-50 text-blue-800 text-[14px] font-medium">
                  <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                  {t("c3_p1")}
                </span>
              </div>
            </motion.div>

            {/* KARTU 4: Bimbingan Tugas 1-on-1 (4 cols desktop) */}
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.4, delay: shouldReduceMotion ? 0 : 0.16 }}
              className="md:col-span-1 lg:col-span-4 bg-white border border-[var(--color-cream-line)] rounded-[24px] p-7 flex flex-col justify-between shadow-sm hover:shadow-xl hover:border-emerald-400/60 hover:-translate-y-1 transition-all duration-300"
            >
              <div>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 shrink-0">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  </div>
                  <span className="inline-block px-3 py-1 rounded-full text-[14px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200">
                    {t("mentoring_plus")}
                  </span>
                </div>

                <h3 className="font-display italic uppercase text-[20px] md:text-[22px] font-black text-[var(--color-ink)] mb-3 leading-snug">
                  {t("c4_title")}
                </h3>

                <p className="text-[15px] md:text-[16px] text-[var(--color-muted)] leading-relaxed">
                  {t("c4_desc")}
                </p>
              </div>

              <div className="pt-4 border-t border-[var(--color-cream-line)] mt-6">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[14px] font-medium">
                  <Check className="w-4 h-4 text-emerald-600" strokeWidth={3} />
                  {t("c4_p1")}
                </span>
              </div>
            </motion.div>

            {/* KARTU 5: Ujian & Sertifikat BNSP (4 cols desktop, Highlighted Luxury) */}
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.4, delay: shouldReduceMotion ? 0 : 0.20 }}
              className="md:col-span-2 lg:col-span-4 bg-gradient-to-br from-white via-amber-50/20 to-amber-100/30 border-2 border-[var(--color-signal)]/50 rounded-[24px] p-7 flex flex-col justify-between shadow-md hover:shadow-xl hover:border-[var(--color-signal)] hover:-translate-y-1 transition-all duration-300"
            >
              <div>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div className="w-12 h-12 rounded-xl bg-[var(--color-signal)] text-[var(--color-ink)] flex items-center justify-center shrink-0 shadow-md">
                    <Award className="w-6 h-6 text-[var(--color-ink)]" />
                  </div>
                  <span className="inline-block px-3 py-1 rounded-full text-[14px] font-black text-amber-900 bg-amber-100 border border-amber-300">
                    {t("bootcamp_only")}
                  </span>
                </div>

                <h3 className="font-display italic uppercase text-[20px] md:text-[22px] font-black text-[var(--color-ink)] mb-3 leading-snug">
                  {t("c5_title")}
                </h3>

                <p className="text-[15px] md:text-[16px] text-[var(--color-muted)] leading-relaxed">
                  {t("c5_desc")}
                </p>
              </div>

              <div className="pt-4 border-t border-amber-200 mt-6">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-100/80 text-amber-900 text-[14px] font-bold">
                  {t("c5_p1")}
                </span>
              </div>
            </motion.div>

          </div>

          {/* 3 & 4. Banner Aksi Terintegrasi (Harga Sederhana + Dua Tombol) */}
          <div className="bg-white border-2 border-[var(--color-cream-line)] rounded-[28px] p-8 md:p-10 shadow-lg shadow-black/5 flex flex-col lg:flex-row items-center justify-between gap-8">
            <div className="text-center lg:text-left">
              <span className="text-[14px] font-bold text-[var(--color-signal-deep)] uppercase tracking-wider block mb-1">
                {t("invest")}
              </span>
              {minPrice !== null ? (
                <div className="text-[34px] md:text-[44px] font-black text-[var(--color-ink)] tracking-tight leading-tight mb-1">
                  {t("starting_from")} <span className="text-[var(--color-ink)] underline decoration-[var(--color-signal)] decoration-4 underline-offset-8">{formatPrice(minPrice)}</span>
                </div>
              ) : (
                <div className="text-[24px] md:text-[30px] font-black text-[var(--color-ink)] tracking-tight leading-tight mb-1">
                  {t("price_updating")}
                </div>
              )}
              <p className="text-[15px] text-[var(--color-muted)] font-medium">
                {t("price_note")}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4 w-full lg:w-auto shrink-0">
              <Link
                href="/programs"
                className="w-full sm:w-auto px-8 py-4 rounded-full bg-[var(--color-signal)] hover:bg-[var(--color-signal-hover)] text-[var(--color-ink)] font-black text-[15px] md:text-[16px] shadow-[var(--shadow-btn)] hover:-translate-y-0.5 transition-all text-center flex items-center justify-center gap-2"
              >
                <span>{t("see_programs")}</span>
                <ChevronRight className="w-5 h-5" strokeWidth={3} />
              </Link>

              {hasCatalog && <button
                type="button"
                aria-expanded={showPricingTiers}
                aria-controls="pricing-tiers"
                onClick={() => setShowPricingTiers(!showPricingTiers)}
                className="w-full sm:w-auto px-7 py-4 rounded-full bg-[var(--color-paper)] hover:bg-gray-100 border-2 border-[var(--color-ink)]/15 text-[var(--color-ink)] font-bold text-[15px] md:text-[16px] transition-all text-center flex items-center justify-center gap-2"
              >
                <span>{showPricingTiers ? t("close_compare") : t("compare")}</span>
                <ChevronDown className={`w-5 h-5 transform transition-transform ${showPricingTiers ? "rotate-180" : ""}`} />
              </button>}
            </div>
          </div>

          {/* Bagian Perbandingan Paket (Terbuka dengan animasi halus jika tombol ditekan) */}
          <AnimatePresence>
            {showPricingTiers && hasCatalog && (
              <motion.div
                id="pricing-tiers"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.35, ease: "easeInOut" }}
                className="overflow-hidden pt-12"
              >
                <div className="text-center mb-8">
                  <h3 className="font-display italic uppercase text-[24px] md:text-[28px] font-black text-[var(--color-ink)] mb-2">
                    {t("packages_for")} {featuredProgram.name}
                  </h3>
                  <p className="text-[15px] md:text-[16px] text-[var(--color-muted)]">
                    {t("packages_desc")}
                  </p>
                </div>

                {programsToUse.length > 1 && (
                  <div className="flex justify-center mb-10">
                    <div role="group" aria-label={t("choose_program")} className="inline-flex flex-wrap justify-center gap-2 bg-white border border-[var(--color-cream-line)] p-1.5 rounded-full shadow-sm max-w-full">
                      {programsToUse.map((program: any) => {
                        const isActive = program.id === featuredProgram?.id;
                        return (
                          <button
                            key={program.id}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => setSelectedProgramId(program.id)}
                            className={`px-5 py-2 rounded-full text-[15px] transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ink)] ${isActive ? "bg-[var(--color-signal)] text-[var(--color-ink)] font-bold" : "text-[var(--color-muted)] hover:text-[var(--color-ink)] font-medium"}`}
                          >
                            {program.shortName || program.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={`grid grid-cols-1 gap-6 items-stretch ${(featuredProgram.tiers?.length ?? 0) >= 4 ? "md:grid-cols-2 lg:grid-cols-4" : "md:grid-cols-3"}`}>
                  {featuredProgram.tiers?.map((tier: any, i: number) => {
                    const originalPrice = tier.original_price ?? tier.originalPrice ?? 0;
                    const price = tier.price ?? 0;
                    const discount = getDiscountPercent(originalPrice, price);
                    const isPopular = tier.is_popular ?? tier.popular ?? (tier.tier_type === "complete" || tier.type === "complete");

                    return (
                      <div
                        key={tier.tier_type ?? tier.type ?? i}
                        className={`rounded-[24px] p-8 flex flex-col justify-between transition-all duration-200 ${
                          isPopular
                            ? "bg-[var(--color-ink)] text-white shadow-2xl border-2 border-[var(--color-signal)] relative"
                            : "bg-white text-[var(--color-ink)] border border-[var(--color-cream-line)] shadow-sm"
                        }`}
                      >
                        {isPopular && (
                          <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                            <span className="bg-[var(--color-signal)] text-[var(--color-ink)] text-[14px] font-black uppercase tracking-wider px-4 py-1 rounded-full shadow-md">
                              {t("popular")}
                            </span>
                          </div>
                        )}

                        <div>
                          <h4 className={`font-display italic uppercase text-[22px] md:text-[24px] font-black text-center mb-4 ${isPopular ? "text-white" : "text-[var(--color-ink)]"}`}>
                            {tier.label}
                          </h4>

                          <div className="text-center mb-6">
                            {discount > 0 && (
                              <div className="flex items-center justify-center gap-2 mb-1.5">
                                <span className={`text-[14px] line-through font-bold ${isPopular ? "text-white/50" : "text-[var(--color-muted)]"}`}>
                                  {formatPrice(originalPrice)}
                                </span>
                                <span className="text-[14px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-600">
                                  {t("save")} {discount}%
                                </span>
                              </div>
                            )}
                            <p className={`text-[30px] md:text-[36px] font-black ${isPopular ? "text-white" : "text-[var(--color-ink)]"}`}>
                              {formatPrice(price)}
                            </p>
                          </div>

                          <ul className={`space-y-3 mb-8 text-[14px] md:text-[15px] border-t pt-5 ${isPopular ? "border-white/15 text-white/90" : "border-[var(--color-cream-line)] text-[var(--color-muted)]"}`}>
                            {Array.isArray(tier.features) && tier.features.map((f: string, fi: number) => (
                              <li key={fi} className="flex items-start gap-2.5">
                                <Check className={`w-4 h-4 shrink-0 mt-0.5 ${isPopular ? "text-[var(--color-signal)]" : "text-emerald-600"}`} strokeWidth={3} />
                                <span>{f}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <button
                          onClick={(event) => handleCheckoutClick(tier, event.currentTarget)}
                          className={`w-full py-4 px-6 rounded-full text-[15px] font-black transition-all ${
                            isPopular
                              ? "bg-[var(--color-signal)] text-[var(--color-ink)] hover:bg-[var(--color-signal-hover)] shadow-md"
                              : "bg-[var(--color-ink)] text-white hover:bg-[var(--color-ink-2)]"
                          }`}
                        >
                          {t("choose_package")}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        </div>
      </section>
    </>
  );
}
