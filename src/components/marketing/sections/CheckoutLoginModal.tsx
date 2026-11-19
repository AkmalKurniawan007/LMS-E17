"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Mail, Lock, User, ArrowRight, AlertCircle, CheckCircle } from "lucide-react";
import { formatPrice } from "../data/marketing-data";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { sanitizeMarketingReturnPath } from "@/lib/marketing-return-path";
import {
  buildMarketingAuthTarget,
  buildMarketingOAuthCallbackUrl,
  isSignInReceiptValid,
  isSignUpReceiptValid,
  isSignOutReceiptValid,
  isCompletionSuccessReceipt,
  parseMarketingQueryParams,
  reconcileModalBasket,
  isValidMarketingEmail,
  validateMarketingRegisterInput,
  resolveMarketingSignUpError,
} from "@/lib/marketing-auth-flow";
import { buildGoogleOAuthStartUrl } from "@/lib/google-oauth";
import { completeMarketingProfileAction } from "@/app/[locale]/(marketing)/pembeli/auth-actions";

interface CheckoutLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  program?: { id: string; name?: string; slug?: string };
  tier?: { type?: string; tier_type?: string; label?: string; price?: number };
  modules?: string | null;
  next?: string | null;
}

export default function CheckoutLoginModal({
  isOpen,
  onClose,
  program,
  tier,
  modules: modulesProp,
  next: nextProp,
}: CheckoutLoginModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [initiatingUserId, setInitiatingUserId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === "en" ? "en" : "id") as "id" | "en";

  const getModalTarget = () => {
    const querySelection = parseMarketingQueryParams(searchParams);
    const basket = reconcileModalBasket(modulesProp, querySelection);
    const selectedTierType = tier ? tier.tier_type || tier.type : querySelection.tier;
    const programId = (program as any)?.slug || program?.id || querySelection.program;
    const effectiveNext = nextProp !== undefined ? nextProp : querySelection.next;

    return buildMarketingAuthTarget({
      next: effectiveNext,
      program: programId,
      tier: selectedTierType,
      modules: basket.modules,
      error: basket.error || querySelection.error,
      locale: activeLocale,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setProfileUnavailable(false);
    setSuccessMessage(null);

    try {
      const { createClient } = await import("@/utils/supabase/client");
      const supabase = createClient();
      const safeTarget = getModalTarget();

      if (mode === "login") {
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
        setProfileUnavailable(true);

        const profileResult = await completeMarketingProfileAction();
        if (!isCompletionSuccessReceipt(profileResult) || profileResult.userId !== authUserId) {
          setProfileUnavailable(true);
          setError("Profil akun belum dapat diverifikasi. Silakan coba lagi.");
          return;
        }

        setProfileUnavailable(false);
        onClose();
        router.push(safeTarget);
      } else {
        const validationError = validateMarketingRegisterInput({
          name,
          email,
          password,
          minPasswordLength: 8,
        });
        if (validationError) {
          setError(validationError);
          return;
        }

        const callbackUrl = buildMarketingOAuthCallbackUrl(window.location.origin, safeTarget);
        const signUpRes = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: name.trim(),
              signup_source: "marketing",
            },
            emailRedirectTo: callbackUrl,
          },
        });

        const validated = isSignUpReceiptValid(signUpRes);
        if (!validated.valid) {
          setError(
            resolveMarketingSignUpError(
              signUpRes,
              "Gagal membuat akun. Silakan periksa kembali data pendaftaran Anda."
            )
          );
          return;
        }

        if (validated.requiresConfirmation) {
          setSuccessMessage(
            "Pendaftaran berhasil! Silakan periksa email Anda untuk verifikasi akun sebelum masuk."
          );
          return;
        }

        const authUserId = validated.user.id;
        setInitiatingUserId(authUserId);
        // Auth succeeded: a rejected completion transport must not expose signup again.
        setProfileUnavailable(true);

        const profileResult = await completeMarketingProfileAction();
        if (!isCompletionSuccessReceipt(profileResult) || profileResult.userId !== authUserId) {
          setProfileUnavailable(true);
          setError("Profil akun belum dapat diverifikasi di sistem. Silakan coba lagi.");
          return;
        }

        setProfileUnavailable(false);
        onClose();
        router.push(safeTarget);
      }
    } catch {
      setError("Terjadi kesalahan tak terduga. Silakan coba lagi.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    setProfileUnavailable(false);
    setSuccessMessage(null);
    try {
      const safeTarget = getModalTarget();
      const startUrl = buildGoogleOAuthStartUrl({
        flow: "marketing",
        locale: activeLocale,
        next: safeTarget,
      });
      if (typeof window.location.assign === "function") {
        window.location.assign(startUrl);
      } else {
        window.location.href = startUrl;
      }
    } catch {
      setError("Terjadi kesalahan saat memulai login dengan Google.");
      setIsLoading(false);
    }
  };

  const handleRetryProfile = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const res = await completeMarketingProfileAction();
      if (!isCompletionSuccessReceipt(res)) {
        setError("Profil akun belum dapat diverifikasi. Silakan coba beberapa saat lagi.");
        return;
      }

      if (initiatingUserId && res.userId !== initiatingUserId) {
        setError("Identitas akun tidak sesuai. Silakan keluar akun dan coba lagi.");
        return;
      }

      if (!initiatingUserId) {
        setInitiatingUserId(res.userId);
      }

      setProfileUnavailable(false);
      onClose();
      router.push(getModalTarget());
    } catch {
      setError("Gagal memeriksa profil akun. Silakan coba beberapa saat lagi.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const { createClient } = await import("@/utils/supabase/client");
      const supabase = createClient();
      const res = await supabase.auth.signOut();
      if (!isSignOutReceiptValid(res)) {
        setError("Gagal keluar akun. Silakan coba lagi.");
        setIsLoading(false);
        return;
      }
      setProfileUnavailable(false);
      setInitiatingUserId(null);
      setError(null);
    } catch {
      setError("Gagal keluar akun. Silakan coba lagi.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleModeChange = (newMode: "login" | "register") => {
    setMode(newMode);
    setError(null);
    setSuccessMessage(null);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row"
            role="dialog"
            aria-modal="true"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
            }}
          >
            {/* Close */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 z-10 w-8 h-8 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 transition-colors cursor-pointer"
              aria-label="Tutup modal"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Left: Order summary */}
            <div className="bg-slate-50 p-8 md:p-10 md:w-5/12 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col justify-center">
              <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-6">
                Ringkasan Pesanan
              </h3>

              {program && tier ? (
                <div className="bg-white p-6 rounded-xl border border-slate-100 mb-6">
                  <h4 className="font-bold text-slate-900 text-lg leading-tight mb-1">
                    {program.name}
                  </h4>
                  <p className="text-orange-600 font-semibold text-sm mb-4">
                    Paket: {tier.label}
                  </p>
                  <div className="pt-4 border-t border-slate-100 flex items-end justify-between">
                    <span className="text-slate-500 text-sm">Total</span>
                    <span className="font-extrabold text-slate-900 text-xl">
                      {formatPrice(tier.price || 0)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-white p-6 rounded-xl border border-slate-100 mb-6 text-center text-slate-500">
                  Tidak ada program terpilih.
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sm text-slate-600">
                  <Lock className="w-4 h-4 text-emerald-500" />
                  Pembayaran aman dan terenkripsi
                </div>
              </div>
            </div>

            {/* Right: Form / Partial Profile State */}
            <div className="p-8 md:p-10 md:w-7/12 flex flex-col justify-center">
              {profileUnavailable ? (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-2xl font-extrabold text-slate-900 mb-1.5">
                      Profil Belum Terverifikasi
                    </h2>
                    <p className="text-slate-500 text-sm">
                      Sesi autentikasi Anda aktif, namun data profil akun belum dapat diverifikasi di sistem. Anda dapat mencoba lagi atau keluar akun.
                    </p>
                  </div>

                  {error && (
                    <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                      <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}

                  <div className="space-y-3 pt-2">
                    <button
                      type="button"
                      onClick={handleRetryProfile}
                      disabled={isLoading}
                      className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white py-3.5 rounded-lg font-semibold text-sm hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isLoading ? "Memeriksa..." : "Coba Lagi"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      disabled={isLoading}
                      className="w-full flex items-center justify-center gap-2 bg-white border border-slate-200 text-slate-700 py-3 rounded-lg font-medium text-sm hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Keluar Akun
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-7">
                    <h2 className="text-2xl font-extrabold text-slate-900 mb-1.5">
                      {mode === "login" ? "Login untuk lanjut" : "Buat akun baru"}
                    </h2>
                    <p className="text-slate-500 text-sm">
                      {mode === "login"
                        ? "Masuk ke akun Anda untuk menyelesaikan pembayaran."
                        : "Daftar sekarang untuk memulai."}
                    </p>
                  </div>

                  {/* Tabs */}
                  <div className="flex p-1 bg-slate-100 rounded-lg mb-7">
                    <button
                      type="button"
                      onClick={() => handleModeChange("login")}
                      className={`flex-1 py-2 text-sm font-semibold rounded-md transition-all cursor-pointer ${
                        mode === "login"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      Login
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModeChange("register")}
                      className={`flex-1 py-2 text-sm font-semibold rounded-md transition-all cursor-pointer ${
                        mode === "register"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      Register
                    </button>
                  </div>

                  {/* Error Banner */}
                  {error && (
                    <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-4">
                      <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}

                  {/* Success Banner */}
                  {successMessage && (
                    <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 mb-4">
                      <CheckCircle className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <p className="text-sm text-emerald-800">{successMessage}</p>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-4">
                    {mode === "register" && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">
                          Nama Lengkap
                        </label>
                        <div className="relative">
                          <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-200 transition-all outline-none text-sm"
                            placeholder="Nama lengkap Anda"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Email
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          type="email"
                          required
                          maxLength={254}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-200 transition-all outline-none text-sm"
                          placeholder="nama@email.com"
                        />
                      </div>
                      {mode === "register" && email.trim().length > 0 && !isValidMarketingEmail(email) && (
                        <p className="text-xs font-medium text-rose-600 mt-1">
                          Format email belum valid (contoh: nama@email.com).
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-200 transition-all outline-none text-sm"
                          placeholder="Minimal 8 karakter"
                          minLength={8}
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white py-3.5 rounded-lg font-semibold text-sm hover:bg-slate-800 transition-colors mt-2 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isLoading ? (
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <>
                          {mode === "login" ? "Masuk" : "Daftar"} dan lanjut bayar
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>

                  <div className="mt-6 flex items-center gap-4">
                    <div className="h-px bg-slate-200 flex-1" />
                    <span className="text-xs font-medium text-slate-400">ATAU</span>
                    <div className="h-px bg-slate-200 flex-1" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isLoading}
                    className="mt-5 w-full flex items-center justify-center gap-3 bg-white border border-slate-200 text-slate-700 py-3 rounded-lg font-medium text-sm hover:bg-slate-50 transition-colors disabled:opacity-70 cursor-pointer"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    Lanjutkan dengan Google
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
