"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import {
  normalizePublicCertificateToken,
  MAX_CERTIFICATE_TOKEN_LENGTH,
} from "@/lib/public-certificate";

export default function VerifikasiForm() {
  const [certId, setCertId] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const token = normalizePublicCertificateToken(certId);
    if (!token) {
      setErrorMessage(
        "Format nomor atau kode verifikasi tidak valid. Masukkan huruf, angka, tanda hubung, garis bawah, atau garis miring."
      );
      return;
    }
    setErrorMessage(null);
    router.push(`/verify/${encodeURIComponent(token)}`);
  };

  return (
    <div className="w-full max-w-2xl mx-auto">
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
            <Search className="h-5 w-5 text-[var(--color-muted)]" />
          </div>
          <input
            type="text"
            value={certId}
            maxLength={MAX_CERTIFICATE_TOKEN_LENGTH}
            onChange={(e) => {
              setCertId(e.target.value);
              if (errorMessage) {
                setErrorMessage(null);
              }
            }}
            placeholder="Masukkan ID Sertifikat..."
            aria-invalid={errorMessage ? "true" : "false"}
            aria-describedby={errorMessage ? "cert-error" : undefined}
            className="w-full pl-12 pr-4 py-4 bg-white/5 border border-white/10 rounded-2xl text-white placeholder-[var(--color-muted-light)] focus:outline-none focus:ring-2 focus:ring-[var(--color-signal)] focus:border-transparent transition-all backdrop-blur-sm"
          />
        </div>
        <button
          type="submit"
          className="px-8 py-4 bg-[var(--color-signal)] hover:bg-[var(--color-signal-hover)] text-[var(--color-ink)] font-bold rounded-2xl transition-all shadow-[var(--shadow-btn)] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-[var(--color-ink)] focus:ring-[var(--color-signal)] whitespace-nowrap"
        >
          Cek Sertifikat
        </button>
      </form>
      {errorMessage && (
        <p id="cert-error" role="alert" className="text-sm text-red-400 font-medium mt-3 text-left">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
