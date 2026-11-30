"use client";

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

type Props = {
  variant: 'login' | 'register' | 'recovery';
  title: string;
  subtitle?: string;
  backHref?: string;
  children: ReactNode;
};

const hero = {
  login: ['portal', 'welcome1', 'welcome2', 'login_intro', 'one_account'],
  register: ['start_journey', 'register1', 'register2', 'register_intro', 'register_card'],
  recovery: ['portal', 'reset_hero_first', 'reset_hero_second', 'reset_hero_intro', 'one_account'],
} as const;

export default function MarketingAuthShell({ variant, title, subtitle, backHref, children }: Props) {
  const t = useTranslations('Auth');
  const homeHref = useLocale() === 'en' ? '/en' : '/';
  const [badge, first, second, intro, card] = hero[variant];
  const backLabel = t(backHref ? 'fp_back_login' : 'back');

  return (
    <div className="min-h-screen flex bg-white font-sans">
      <div
        className="hidden lg:flex lg:w-[45%] p-12 flex-col justify-between relative overflow-hidden bg-cover bg-center bg-[var(--color-ink)]"
        style={{ backgroundImage: "url('/assets/bg-login-2.webp')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--color-ink)]/95 via-[var(--color-ink)]/80 to-[var(--color-ink)]/40 mix-blend-multiply" />
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-[var(--color-signal)] opacity-20 rounded-full blur-[120px] -ml-40 -mb-40 pointer-events-none" />
        <div aria-hidden className="absolute inset-0 z-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.2) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
        <div className="relative z-10 flex items-center justify-between">
          <Link href={homeHref} className="inline-block transition-opacity hover:opacity-80">
            <img src="/assets/logo-wide.png" alt="E17 Course" className="h-10 lg:h-12 object-contain" />
          </Link>
          <Link href={backHref ?? homeHref} className="flex items-center text-white/80 hover:text-[var(--color-ink)] hover:bg-[var(--color-signal)] transition-colors text-[13px] font-bold uppercase tracking-widest gap-2 bg-white/10 px-5 py-2.5 rounded-full backdrop-blur-sm border border-white/20">
            <ArrowLeft className="w-4 h-4" aria-hidden /> {backLabel}
          </Link>
        </div>
        <div className="relative z-10 max-w-[460px] mt-20">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/20 bg-white/5 backdrop-blur-md mb-6">
            <Sparkles className="w-3.5 h-3.5 text-[var(--color-signal)]" aria-hidden />
            <span className="text-[10px] font-black tracking-widest text-white uppercase">{t(badge)}</span>
          </div>
          <h1 className="font-display italic text-white text-[56px] lg:text-[64px] font-black mb-6 leading-[1] tracking-tight uppercase text-balance">
            {t(first)} <br /><span className="text-[var(--color-signal)]">{t(second)}</span>
          </h1>
          <p className="text-white/80 text-[17px] font-medium leading-relaxed mb-10 max-w-sm">{t(intro)}</p>
          <div className="bg-white/5 border border-white/10 rounded-[24px] p-6 backdrop-blur-xl relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--color-signal)]/10 rounded-full blur-[40px] -translate-y-1/2 translate-x-1/2 group-hover:bg-[var(--color-signal)]/20 transition-colors duration-700" />
            <p className="text-white/90 text-[14px] font-medium leading-snug relative z-10">{t(card)}</p>
          </div>
        </div>
        <div className="relative z-10 text-white/50 text-[13px] font-medium">
          © {new Date().getFullYear()} E17 Course. {t('copyright')}
        </div>
      </div>

      <div className="w-full lg:w-[55%] flex items-center justify-center p-6 lg:p-12 relative bg-white">
        <Link href={backHref ?? homeHref} aria-label={backLabel} className="absolute top-6 left-6 lg:hidden flex items-center justify-center w-10 h-10 bg-[var(--color-paper)] border border-[var(--color-cream-line)] rounded-full text-[var(--color-ink)] hover:bg-[var(--color-signal)] shadow-sm transition-all z-10">
          <ArrowLeft className="w-5 h-5" aria-hidden />
        </Link>
        <div className="w-full max-w-[400px] my-auto pt-8 pb-8">
          <div className="text-center mb-10 flex flex-col items-center">
            <Link href={homeHref} className="inline-flex items-center gap-2 group transition-opacity hover:opacity-80 mb-8 lg:hidden">
              <span className="bg-[var(--color-signal)] text-[var(--color-ink)] font-black text-[18px] px-2 py-0.5 rounded italic">E17</span>
              <span className="text-[var(--color-ink)] font-display italic font-black text-2xl tracking-tight uppercase">Course</span>
            </Link>
            <h2 className="font-display italic uppercase text-[36px] lg:text-[40px] font-black text-[var(--color-ink)] mb-2 tracking-tight leading-[1]">
              {title}
            </h2>
            {subtitle && <p className="text-[var(--color-muted)] text-[16px] font-medium">{subtitle}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
