-- ====================================================================
-- DRAFT SQL: DRAFT_MARKETING_LEADS_INTAKE_CHECK.sql
-- Status: DRAFT ONLY - NOT APPLIED TO DATABASE (butuh izin Mal sebelum diterapkan)
-- Target: policy INSERT publik pada public.marketing_leads
--
-- Kondisi sekarang (migrasi 20261113152205_marketing_data_security_batch1_v1):
--   CREATE POLICY batch1_leads_intake ON public.marketing_leads
--     FOR INSERT TO anon, authenticated WITH CHECK (true);
--   Artinya siapa pun yang memegang anon key bisa insert langsung lewat REST API
--   dengan isi bebas (nama kosong, email asal, teks sangat panjang, source 'imported').
--
-- Sejak 2026-11-26 semua insert dari web lewat server action yang memvalidasi data
-- (src/lib/lead-validation.ts): lead-actions.ts (source whatsapp_form) dan
-- admin/marketing/leads-actions.ts submitMarketingLead (web_register, web_checkout_guest).
-- Policy di bawah memasang aturan yang sama di database, jadi insert langsung lewat
-- REST API juga ikut tersaring. Service role (admin/impor) tidak terkena RLS.
--
-- Uji dulu di staging: insert valid harus lolos, insert dengan email salah,
-- nomor bukan angka, nama < 2 huruf, atau source 'imported' harus ditolak.
-- ====================================================================

BEGIN;

DROP POLICY IF EXISTS batch1_leads_intake ON public.marketing_leads;

CREATE POLICY batch1_leads_intake ON public.marketing_leads
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    char_length(btrim(full_name)) BETWEEN 2 AND 100
    AND full_name !~ '[<>[:cntrl:]]'
    AND char_length(email) <= 254
    AND email = lower(email)
    AND email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'
    AND (phone IS NULL OR phone ~ '^[0-9]{9,15}$')
    AND (program_interest IS NULL OR (char_length(program_interest) <= 120
         AND program_interest ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
    AND source IN ('web_register', 'web_checkout_guest', 'whatsapp_form')
  );

COMMIT;

-- ROLLBACK (kembali ke kondisi sebelumnya):
-- BEGIN;
-- DROP POLICY IF EXISTS batch1_leads_intake ON public.marketing_leads;
-- CREATE POLICY batch1_leads_intake ON public.marketing_leads
--   FOR INSERT TO anon, authenticated WITH CHECK (true);
-- COMMIT;
