"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { User, Mail, Phone, MapPin, Building2, Shield, KeyRound, CheckCircle2, AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import type { BuyerProfileDTO, BuyerProfileUpdateReceipt } from "@/lib/marketing-account";
import { handleUpdateProfile } from "./actions";

interface AccountFormClientProps {
  initialProfile: BuyerProfileDTO;
}

export default function AccountFormClient({ initialProfile }: AccountFormClientProps) {
  const [fullName, setFullName] = useState(initialProfile.full_name || "");
  const [phone, setPhone] = useState(initialProfile.phone || "");
  const [domicile, setDomicile] = useState(initialProfile.domicile || "");
  const [institution, setInstitution] = useState(initialProfile.institution || "");

  const [receipt, setReceipt] = useState<BuyerProfileUpdateReceipt | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setReceipt(null);

    startTransition(async () => {
      const res = await handleUpdateProfile({
        full_name: fullName,
        phone: phone || null,
        domicile: domicile || null,
        institution: institution || null,
      });

      if (!res.success) {
        setErrorMessage(res.error || "Gagal memperbarui profil.");
      } else if (res.receipt) {
        setReceipt(res.receipt);
        setFullName(res.receipt.full_name);
        setPhone(res.receipt.phone || "");
        setDomicile(res.receipt.domicile || "");
        setInstitution(res.receipt.institution || "");
      }
    });
  };

  const getRoleBadge = (role: string | null) => {
    if (!role) {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
          <Shield className="w-3.5 h-3.5 text-amber-600" /> Akun Pembeli
        </span>
      );
    }
    if (role === "admin") {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-800 border border-purple-200">
          <Shield className="w-3.5 h-3.5 text-purple-600" /> Administrator
        </span>
      );
    }
    if (role === "mentor") {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200">
          <Shield className="w-3.5 h-3.5 text-blue-600" /> Mentor
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <Shield className="w-3.5 h-3.5 text-emerald-600" /> Siswa LMS
      </span>
    );
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <Link
            href="/pembeli/kelas-saya"
            className="inline-flex items-center gap-2 text-sm font-bold text-[var(--color-muted)] hover:text-[var(--color-ink)] transition-colors mb-2"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali ke Kelas Saya
          </Link>
          <h1 className="font-display italic text-3xl sm:text-4xl font-black text-[var(--color-ink)] uppercase tracking-tight">
            Pengaturan Akun
          </h1>
          <p className="text-sm text-[var(--color-muted)] mt-1">
            Kelola data diri dan informasi kontak akun pembelajaran Anda.
          </p>
        </div>
        <div className="hidden sm:block">
          {getRoleBadge(initialProfile.role)}
        </div>
      </div>

      {receipt && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3 animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">Profil berhasil diperbarui!</p>
            <p className="text-xs text-emerald-800 mt-0.5">
              Tersimpan pada {new Date(receipt.timestamp).toLocaleString("id-ID")} untuk akun {receipt.email}.
            </p>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3 animate-in fade-in">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">Terjadi kesalahan</p>
            <p className="text-xs text-rose-800 mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-6 sm:p-8 space-y-8">
        {/* Identitas Akun (Read-only) */}
        <div>
          <h2 className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] mb-4 flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--color-signal)]" /> Identitas Akun
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[var(--color-muted)] uppercase mb-1">
                Alamat Email (Tetap)
              </label>
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-sm font-semibold select-none">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate">{initialProfile.email}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Email terdaftar di otentikasi Supabase dan tidak dapat diedit langsung.
              </p>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--color-muted)] uppercase mb-1">
                Status Peran
              </label>
              <div className="pt-1 sm:hidden">
                {getRoleBadge(initialProfile.role)}
              </div>
              <div className="hidden sm:block pt-1">
                {getRoleBadge(initialProfile.role)}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Peran sistem dikelola secara otomatis oleh platform.
              </p>
            </div>
          </div>
        </div>

        <hr className="border-[var(--color-cream-line)]" />

        {/* Form Biodata Pembeli */}
        <form onSubmit={handleSubmit} className="space-y-6">
          <h2 className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] flex items-center gap-2">
            <User className="w-4 h-4 text-[var(--color-signal)]" /> Biodata Diri
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                Nama Lengkap <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama Lengkap"
                  required
                  maxLength={100}
                  className="w-full h-12 px-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-bold text-[var(--color-ink)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                Nomor WhatsApp / Telepon
              </label>
              <div className="relative flex items-center">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="08123456789"
                  maxLength={25}
                  className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-medium text-[var(--color-ink)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                Kota / Domisili
              </label>
              <div className="relative flex items-center">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={domicile}
                  onChange={(e) => setDomicile(e.target.value)}
                  placeholder="Contoh: Jakarta Selatan"
                  maxLength={100}
                  className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-medium text-[var(--color-ink)]"
                />
              </div>
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                Asal Institusi / Kampus / Perusahaan
              </label>
              <div className="relative flex items-center">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Contoh: Universitas Indonesia / PT Maju Mundur"
                  maxLength={100}
                  className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-medium text-[var(--color-ink)]"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-sm font-black transition-all disabled:opacity-50"
            >
              {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              {isPending ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>
        </form>

        <hr className="border-[var(--color-cream-line)]" />

        {/* Keamanan & Sandi */}
        <div className="p-5 rounded-xl bg-slate-50 border border-slate-200">
          <div className="flex items-start gap-3.5">
            <KeyRound className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">Kata Sandi Akun</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Kata sandi Anda dilindungi oleh enkripsi Supabase Auth. Untuk mengubah atau menyetel ulang kata sandi, gunakan tautan permintaan reset sandi aman ke email Anda.
              </p>
              <div className="mt-3">
                <Link
                  href="/forgot-password"
                  className="inline-flex items-center text-xs font-bold text-[var(--color-ink)] hover:underline"
                >
                  Kirim Tautan Atur Ulang Sandi &rarr;
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
