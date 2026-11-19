"use client";

import Link from "next/link";
import { ArrowLeft, Sparkles, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useTransition, Suspense, useEffect } from "react";
import { createBrowserClient } from '@supabase/ssr';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale } from 'next-intl';
import { sanitizeMarketingReturnPath, buildMarketingAuthLink } from "@/lib/marketing-return-path";
import {
  buildMarketingAuthTarget,
  isSignInReceiptValid,
  isSignOutReceiptValid,
  isCompletionSuccessReceipt,
  parseMarketingQueryParams,
} from "@/lib/marketing-auth-flow";
import { buildGoogleOAuthStartUrl, resolveGoogleAuthErrorMessage } from "@/lib/google-oauth";
import { completeMarketingProfileAction } from "../auth-actions";

function MarketingLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === 'en' ? 'en' : 'id') as 'id' | 'en';

  const querySelection = parseMarketingQueryParams(searchParams);
  const isIdleExpired = searchParams.get('reason') === 'idle';
  const initialUrlError =
    querySelection.error === 'auth_failed' || querySelection.error === 'google_not_configured'
      ? (resolveGoogleAuthErrorMessage(querySelection.error) ?? "")
      : "";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialUrlError);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [initiatingUserId, setInitiatingUserId] = useState<string | null>(null);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [isSignOutLoading, setIsSignOutLoading] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const errorParam = querySelection.error;
    if (errorParam === 'profile_unavailable') {
      setProfileUnavailable(true);
    } else if (errorParam === 'auth_failed' || errorParam === 'google_not_configured') {
      const msg = resolveGoogleAuthErrorMessage(errorParam);
      if (msg) {
        setError(msg);
      }
    }
  }, [querySelection.error]);

  const getRedirectUrl = () => {
    return buildMarketingAuthTarget({
      next: querySelection.next,
      program: querySelection.program,
      tier: querySelection.tier,
      modules: querySelection.modules,
      error: querySelection.error,
      locale: activeLocale,
    });
  };

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setProfileUnavailable(false);
    startTransition(async () => {
      try {
        const signInRes = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (!isSignInReceiptValid(signInRes)) {
          setError("Email atau kata sandi tidak sesuai.");
          return;
        }

        const authUserId = signInRes.data.user.id;
        setInitiatingUserId(authUserId);

        // Session-bound canonical profile verification
        const profileResult = await completeMarketingProfileAction();
        if (!isCompletionSuccessReceipt(profileResult)) {
          setProfileUnavailable(true);
          setError("Profil akun belum dapat diverifikasi. Silakan coba lagi.");
          return;
        }

        if (profileResult.userId !== authUserId) {
          setProfileUnavailable(true);
          setError("Gagal memverifikasi identitas akun. Silakan coba lagi.");
          return;
        }

        router.push(getRedirectUrl());
        router.refresh();
      } catch {
        setError("Terjadi kegagalan komunikasi. Silakan coba lagi.");
      }
    });
  };

  const handleGoogleLogin = async () => {
    setError("");
    setProfileUnavailable(false);
    setIsOAuthLoading(true);
    try {
      const targetUrl = getRedirectUrl();
      const startUrl = buildGoogleOAuthStartUrl({
        flow: 'marketing',
        locale: activeLocale,
        next: targetUrl,
      });
      if (typeof window.location.assign === 'function') {
        window.location.assign(startUrl);
      } else {
        window.location.href = startUrl;
      }
    } catch {
      setError("Terjadi kesalahan saat memulai autentikasi Google.");
      setIsOAuthLoading(false);
    }
  };

  const handleRetryProfile = () => {
    setError("");
    startTransition(async () => {
      try {
        const res = await completeMarketingProfileAction();
        if (!isCompletionSuccessReceipt(res)) {
          setError("Profil akun belum dapat diverifikasi di database. Silakan coba beberapa saat lagi.");
          return;
        }

        if (initiatingUserId && res.userId !== initiatingUserId) {
          setError("Identitas akun tidak sesuai. Silakan coba lagi.");
          return;
        }

        if (!initiatingUserId) {
          setInitiatingUserId(res.userId);
        }

        setProfileUnavailable(false);
        router.push(getRedirectUrl());
        router.refresh();
      } catch {
        setError("Gagal memeriksa profil akun. Silakan coba beberapa saat lagi.");
      }
    });
  };

  const handleSignOut = async () => {
    setIsSignOutLoading(true);
    try {
      const res = await supabase.auth.signOut();
      if (!isSignOutReceiptValid(res)) {
        setError("Gagal keluar akun. Silakan coba lagi.");
        return;
      }
      setProfileUnavailable(false);
      setInitiatingUserId(null);
      setError("");
      router.refresh();
    } catch {
      setError("Gagal keluar akun. Silakan coba lagi.");
    } finally {
      setIsSignOutLoading(false);
    }
  };

  const recoveryTarget = getRedirectUrl();
  const forgotPasswordHref = recoveryTarget && recoveryTarget !== '/' && recoveryTarget !== '/en'
    ? `/forgot-password?next=${encodeURIComponent(recoveryTarget)}`
    : (activeLocale === 'en' ? '/forgot-password?next=%2Fen' : '/forgot-password');

  return (
    <div className="min-h-screen flex bg-white font-sans">
      {/* Left: Branding Banner (Hidden on mobile) */}
      <div 
        className="hidden lg:flex lg:w-[45%] p-12 flex-col justify-between relative overflow-hidden bg-cover bg-center bg-[var(--color-ink)]"
        style={{ backgroundImage: "url('/assets/BG LOGIN 2.jpg')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--color-ink)]/95 via-[var(--color-ink)]/80 to-[var(--color-ink)]/40 mix-blend-multiply"></div>
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-[var(--color-signal)] opacity-20 rounded-full blur-[120px] -ml-40 -mb-40 pointer-events-none"></div>
        <div aria-hidden className="absolute inset-0 z-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.2) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
        
        <div className="relative z-10 flex items-center justify-between">
          <Link href="/" className="inline-block transition-opacity hover:opacity-80">
            <img src="/assets/logo-wide.png" alt="E17 Course" className="h-10 lg:h-12 object-contain" />
          </Link>
          <Link href="/" className="flex items-center text-white/80 hover:text-[var(--color-ink)] hover:bg-[var(--color-signal)] transition-colors text-[13px] font-bold uppercase tracking-widest gap-2 bg-white/10 px-5 py-2.5 rounded-full backdrop-blur-sm border border-white/20">
            <ArrowLeft className="w-4 h-4" /> Kembali
          </Link>
        </div>

        <div className="relative z-10 max-w-[460px] mt-20">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/20 bg-white/5 backdrop-blur-md mb-6">
             <Sparkles className="w-3.5 h-3.5 text-[var(--color-signal)]" />
             <span className="text-[10px] font-black tracking-widest text-white uppercase">Portal Pembelajar</span>
          </div>
          
          <h1 className="font-display italic text-white text-[56px] lg:text-[64px] font-black mb-6 leading-[1] tracking-tight uppercase text-balance">
            Selamat datang <br/><span className="text-[var(--color-signal)]">kembali.</span>
          </h1>
          <p className="text-white/80 text-[17px] font-medium leading-relaxed mb-10 max-w-sm">
            Lanjutkan perjalanan belajar Anda. Akses materi, kumpulkan portfolio, dan capai karir impian di industri teknologi.
          </p>
          
          <div className="bg-white/5 border border-white/10 rounded-[24px] p-6 backdrop-blur-xl relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--color-signal)]/10 rounded-full blur-[40px] -translate-y-1/2 translate-x-1/2 group-hover:bg-[var(--color-signal)]/20 transition-colors duration-700"></div>
            
            <div className="flex -space-x-3 mb-5 relative z-10">
               {[1, 2, 3, 4].map((i) => (
                 <div key={i} className="w-10 h-10 rounded-full bg-[var(--color-ink)] border-2 border-black/40 flex items-center justify-center overflow-hidden">
                    <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${i+20}&backgroundColor=f8fafc`} alt="Avatar" />
                 </div>
               ))}
               <div className="w-10 h-10 rounded-full bg-[var(--color-signal)] border-2 border-black/40 flex items-center justify-center text-[var(--color-ink)] text-xs font-black z-10">
                 +10k
               </div>
            </div>
            <p className="text-white/90 text-[14px] font-medium leading-snug relative z-10">
              Bergabung bersama ribuan alumni yang telah berkarir di tech company ternama.
            </p>
          </div>
        </div>
        
        <div className="relative z-10 text-white/50 text-[13px] font-medium">
          © {new Date().getFullYear()} E17 Course. Hak Cipta Dilindungi.
        </div>
      </div>

      {/* Right: Auth Form */}
      <div className="w-full lg:w-[55%] flex items-center justify-center p-6 lg:p-12 relative bg-white">
        <Link href="/" className="absolute top-6 left-6 lg:hidden flex items-center justify-center w-10 h-10 bg-[var(--color-paper)] border border-[var(--color-cream-line)] rounded-full text-[var(--color-ink)] hover:bg-[var(--color-signal)] shadow-sm transition-all z-10">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        
        <div className="w-full max-w-[400px] my-auto pt-8 pb-8">
          <div className="text-center mb-10 flex flex-col items-center">
            <Link href="/" className="inline-flex items-center gap-2 group transition-opacity hover:opacity-80 mb-8 lg:hidden">
              <span className="bg-[var(--color-signal)] text-[var(--color-ink)] font-black text-[18px] px-2 py-0.5 rounded italic">E17</span>
              <span className="text-[var(--color-ink)] font-display italic font-black text-2xl tracking-tight uppercase">Course</span>
            </Link>
            <h2 className="font-display italic uppercase text-[36px] lg:text-[40px] font-black text-[var(--color-ink)] mb-2 tracking-tight leading-[1]">
              Masuk Akun
            </h2>
            <p className="text-[var(--color-muted)] text-[16px] font-medium">Silakan masuk untuk melanjutkan.</p>
          </div>

          {isIdleExpired && (
            <div className="mb-6 p-4 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-3 text-left">
              <Clock className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-bold">Sesi Anda Telah Berakhir</p>
                <p className="mt-0.5 text-xs text-amber-800">Tidak ada aktivitas selama 12 jam. Silakan masuk kembali untuk melanjutkan.</p>
              </div>
            </div>
          )}

          {profileUnavailable && (
            <div className="mb-6 p-5 text-sm text-amber-900 bg-amber-50 border-2 border-amber-300 rounded-2xl flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-bold">Profil Akun Belum Siap</p>
                  <p className="mt-1 text-xs text-amber-800 leading-relaxed">
                    Sesi autentikasi Anda aktif, namun data profil akun belum dapat diverifikasi di sistem. Akun tidak diduplikasi. Silakan coba beberapa saat lagi atau keluar akun.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-2 border-t border-amber-200">
                <button
                  type="button"
                  onClick={handleRetryProfile}
                  disabled={isPending || isSignOutLoading}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isPending ? "Memeriksa..." : "Coba Lagi"}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isPending || isSignOutLoading}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSignOutLoading ? "Keluar..." : "Keluar Akun"}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-6">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isPending || isOAuthLoading}
              className="w-full h-[54px] flex items-center justify-center gap-3 border-2 border-[var(--color-cream-line)] hover:border-[var(--color-ink)] bg-white rounded-xl text-[var(--color-ink)] font-bold text-[15px] transition-all disabled:opacity-50 hover:bg-slate-50 cursor-pointer shadow-sm"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
              <span>{isOAuthLoading ? "Menghubungkan ke Google..." : "Lanjutkan dengan Google"}</span>
            </button>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[var(--color-cream-line)]"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-4 bg-white text-[var(--color-muted)] text-[11px] font-black uppercase tracking-widest">atau dengan email</span>
              </div>
            </div>

            <form className="space-y-5" onSubmit={handleLogin}>
              {error && (
                <div className="p-4 text-[14px] text-red-600 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg">
                  {error}
                </div>
              )}
              
              <div className="space-y-2.5">
                <label className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">Alamat Email</label>
                <input 
                  type="email" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com" 
                  className="w-full h-[54px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-bold placeholder:text-[var(--color-muted-light)] placeholder:font-medium" 
                  required 
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">Kata Sandi</label>
                  <Link
                    href={forgotPasswordHref}
                    className="text-[13px] font-bold text-[var(--color-ink)] hover:text-[var(--color-signal)] hover:underline transition-colors"
                  >
                    Lupa sandi?
                  </Link>
                </div>
                <input 
                  type="password" 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••" 
                  className="w-full h-[54px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-bold placeholder:text-[var(--color-muted-light)] placeholder:font-medium" 
                  required 
                />
              </div>
              
              <Button 
                type="submit" 
                disabled={isPending}
                className="w-full h-[54px] mt-6 bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-[15px] font-black rounded-full transition-all disabled:opacity-50 disabled:hover:scale-100 focus:ring-4 focus:ring-[var(--color-ink)]/20 cursor-pointer"
              >
                {isPending ? "Memproses..." : "Masuk ke Akun"}
              </Button>
            </form>

            <p className="text-center text-[15px] text-[var(--color-muted)] pt-6 font-medium">
              Belum punya akun?{" "}
              <Link
                href={buildMarketingAuthLink('register', {
                  next: querySelection.next,
                  program: querySelection.program,
                  tier: querySelection.tier,
                  modules: querySelection.modules,
                  locale: activeLocale,
                  error: querySelection.error,
                })}
                className="font-bold text-[var(--color-ink)] hover:bg-[var(--color-signal)] hover:text-[var(--color-ink)] px-2 py-1 rounded transition-colors underline decoration-2 decoration-[var(--color-signal)]/50 underline-offset-4"
              >
                Daftar sekarang
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MarketingLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)] p-4"><div className="animate-spin h-8 w-8 border-4 border-[var(--color-signal)] border-t-transparent rounded-full"></div></div>}>
      <MarketingLoginForm />
    </Suspense>
  );
}
