"use server";

import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { revalidatePath } from "next/cache";
import { verifyMarketingAdmin } from "@/utils/marketing-admin-auth";
import { headers } from "next/headers";
import { validateLeadInput } from "@/lib/lead-validation";
import { allowPageView } from "@/lib/page-view-guard";

export type MarketingLead = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  program_interest: string | null;
  source: string;
  status: string;
  notes: string | null;
  converted_user_id: string | null;
  converted_at: string | null;
  last_activity: string;
  created_at: string;
  updated_at: string;
};

// CRM View Type
export type MarketingLeadCrm = MarketingLead & {
  latest_order_id: string | null;
  latest_order_tier: string | null;
  latest_order_amount: number | null;
  latest_order_status: string | null;
  order_created_at: string | null;
  converted_user_name: string | null;
};

// ==========================================
// PUBLIC ACTIONS (Form Register Marketing)
// ==========================================

// Sumber yang boleh dipilih pemanggil publik. 'whatsapp_form' punya aksi sendiri (lead-actions.ts),
// 'imported' hanya untuk admin.
const PUBLIC_LEAD_SOURCES = new Set(["web_register", "web_checkout_guest"]);
const PUBLIC_LEADS_PER_IP_PER_MINUTE = 5;

export async function submitMarketingLead(data: {
  fullName: string;
  email: string;
  phone: string;
  programInterest?: string;
  source?: string;
}) {
  // Validasi di server: nama, format email, nomor WhatsApp, dan slug program (batas panjang ikut diperiksa).
  const parsed = validateLeadInput({
    fullName: data?.fullName,
    email: data?.email,
    phone: data?.phone,
    programInterest: data?.programInterest ?? "",
  });
  if (!parsed.ok) return { success: false as const };

  let ip = "unknown";
  try {
    const headerStore = await headers();
    ip = headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() || headerStore.get("x-real-ip") || "unknown";
  } catch {
    // Di luar request (mis. tes), batas laju tetap memakai kunci "unknown".
  }
  if (!allowPageView(`lead:${ip}`, "", PUBLIC_LEADS_PER_IP_PER_MINUTE, false)) return { success: false as const };

  const lead = parsed.data;
  const source = typeof data.source === "string" && PUBLIC_LEAD_SOURCES.has(data.source) ? data.source : "web_register";
  const supabase = await createClient();

  // Write-only intake: never look up, update, or return an existing contact.
  const { error } = await supabase.from("marketing_leads").insert({
    full_name: lead.fullName,
    email: lead.email,
    phone: lead.phone,
    program_interest: lead.programInterest,
    source,
  });
  if (error && error.code !== "23505") throw new Error("Gagal mengirim formulir.");
  return { success: true };
}


// ==========================================
// ADMIN ACTIONS (CRM Dashboard)
// ==========================================

export async function getMarketingLeads(filters?: { status?: string; program?: string }) {
  const session = await createClient();
  const auth = await verifyMarketingAdmin(session);
  if (!auth.ok || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(auth.user.id)) {
    return [];
  }

  const supabase = createAdminClient();
  try {
    let query = supabase
      .from("marketing_leads_crm")
      .select("*")
      .order("created_at", { ascending: false });

    if (filters?.status) {
      query = query.eq("status", filters.status);
    }
    if (filters?.program) {
      query = query.eq("program_interest", filters.program);
    }

    const { data, error } = await query;
    if (!error && data) {
      return data as MarketingLeadCrm[];
    }
  } catch (e) {
    console.warn("View marketing_leads_crm not accessible, using fallback query:", e);
  }

  // Fallback tangguh jika view database belum dieksekusi di Supabase
  let leadsQuery = supabase
    .from("marketing_leads")
    .select(`
      *,
      converted_user:users!marketing_leads_converted_user_fkey(full_name)
    `)
    .order("created_at", { ascending: false });

  if (filters?.status) {
    leadsQuery = leadsQuery.eq("status", filters.status);
  }
  if (filters?.program) {
    leadsQuery = leadsQuery.eq("program_interest", filters.program);
  }

  const { data: rawLeads, error: leadsErr } = await leadsQuery;
  if (leadsErr) {
    console.error("Error fetching leads:", leadsErr);
    return [];
  }

  const { data: orders } = await supabase
    .from("checkout_orders")
    .select("id, lead_id, user_id, tier_type, amount, status, created_at")
    .order("created_at", { ascending: false });

  const mapped: MarketingLeadCrm[] = (rawLeads || []).map((lead: any) => {
    const latestOrder = (orders || []).find(
      (o: any) => (o.lead_id && o.lead_id === lead.id) || (lead.converted_user_id && o.user_id === lead.converted_user_id)
    );

    return {
      ...lead,
      latest_order_id: latestOrder?.id || null,
      latest_order_tier: latestOrder?.tier_type || null,
      latest_order_amount: latestOrder?.amount ? Number(latestOrder.amount) : null,
      latest_order_status: latestOrder?.status || null,
      order_created_at: latestOrder?.created_at || null,
      converted_user_name: lead.converted_user?.full_name || null,
    };
  });

  return mapped;
}

export async function updateLeadStatus(leadId: string, status: string) {
  const supabase = await createClient();
  const auth = await verifyMarketingAdmin(supabase);
  if (!auth.ok) throw new Error(auth.error);

  const { error } = await supabase
    .from("marketing_leads")
    .update({ 
      status,
      last_activity: new Date().toISOString()
    })
    .eq("id", leadId);

  if (error) throw new Error(error.message);
  revalidatePath('/admin/marketing/leads');
  return { success: true };
}

export async function updateLeadNotes(leadId: string, notes: string) {
  const supabase = await createClient();
  const auth = await verifyMarketingAdmin(supabase);
  if (!auth.ok) throw new Error(auth.error);

  const { error } = await supabase
    .from("marketing_leads")
    .update({ 
      notes,
      last_activity: new Date().toISOString()
    })
    .eq("id", leadId);

  if (error) throw new Error(error.message);
  revalidatePath('/admin/marketing/leads');
  return { success: true };
}

export async function deleteLead(leadId: string) {
  const supabase = await createClient();
  const auth = await verifyMarketingAdmin(supabase);
  if (!auth.ok) throw new Error(auth.error);

  const { error } = await supabase
    .from("marketing_leads")
    .delete()
    .eq("id", leadId);

  if (error) throw new Error(error.message);
  revalidatePath('/admin/marketing/leads');
  return { success: true };
}
