"use server";

import { headers } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getCachedActiveMarketingPrograms } from "@/lib/marketing-catalog.server";
import { allowPageView } from "@/lib/page-view-guard";
import { validateLeadInput, type LeadErrorCode, type LeadField } from "@/lib/lead-validation";

export type ConsultationLeadResult =
  | { ok: true }
  | { ok: false; errors?: Partial<Record<LeadField, LeadErrorCode>>; error?: "err_rate" | "err_server" };

const LEADS_PER_IP_PER_MINUTE = 5;

/**
 * Form konsultasi publik: hanya menulis (write-only) ke marketing_leads dengan source 'whatsapp_form'.
 * Tidak pernah membaca/mengembalikan data lead yang sudah ada; email ganda dijawab sama seperti sukses.
 */
export async function submitConsultationLead(input: {
  fullName?: unknown;
  email?: unknown;
  phone?: unknown;
  programInterest?: unknown;
  website?: unknown;
}): Promise<ConsultationLeadResult> {
  try {
    // Honeypot: kolom tersembunyi yang hanya diisi bot. Jawab "sukses" tanpa menyimpan apa pun.
    if (typeof input?.website === "string" && input.website.trim() !== "") return { ok: true };

    const headerStore = await headers();
    const ip = headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() || headerStore.get("x-real-ip") || "unknown";
    if (!allowPageView(`lead:${ip}`, "", LEADS_PER_IP_PER_MINUTE, false)) return { ok: false, error: "err_rate" };

    const result = validateLeadInput(input ?? {});
    if (!result.ok) return { ok: false, errors: result.errors };
    const lead = result.data;

    // Minat program harus slug program aktif di katalog publik; bila katalog gagal dibaca, simpan tanpa minat.
    let programInterest: string | null = null;
    if (lead.programInterest) {
      try {
        const catalog = await getCachedActiveMarketingPrograms();
        if (!catalog.some((p) => p.slug === lead.programInterest)) return { ok: false, errors: { programInterest: "err_program" } };
        programInterest = lead.programInterest;
      } catch {
        programInterest = null;
      }
    }

    const supabase = await createClient();
    const { error } = await supabase.from("marketing_leads").insert({
      full_name: lead.fullName,
      email: lead.email,
      phone: lead.phone,
      program_interest: programInterest,
      source: "whatsapp_form",
    });
    // 23505 = email sudah pernah terdaftar; dijawab sama agar data orang lain tidak bisa ditebak.
    if (error && error.code !== "23505") {
      console.error("submitConsultationLead insert error:", error.code);
      return { ok: false, error: "err_server" };
    }
    return { ok: true };
  } catch (err) {
    console.error("submitConsultationLead error:", err);
    return { ok: false, error: "err_server" };
  }
}
