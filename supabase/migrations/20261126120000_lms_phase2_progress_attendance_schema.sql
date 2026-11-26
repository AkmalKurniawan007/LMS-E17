-- =============================================================================
-- 20261126120000_lms_phase2_progress_attendance_schema.sql
-- Fase 2 langkah 3 (26 Nov 2026). Idempoten: aman dijalankan ulang dan aman untuk data yang sudah ada.
-- Wajib sesudah 20261126100000_lms_security_hardening.sql.
--
--  1. material_progress unik per (user_id, material_id)
--  2. enrollments.attendance_percentage dihitung otomatis dari attendances
--     (+ penjaga enrollment kanonik mengizinkan perubahan yang HANYA menyentuh kolom ini)
--  3. public.messages masuk publikasi supabase_realtime
--  4. bucket bulk-imports hanya untuk admin
--  5. enum enrollment_status tanpa varian berspasi
--  6. CHECK tier_type marketing_program_tiers menerima bootcamp (sama dengan enrollments.tier)
--  7. pemetaan checkout_orders/video_access.program_id (teks) ke programs lewat satu fungsi,
--     dipakai confirm_checkout_order
-- =============================================================================

-- 0. Prasyarat ---------------------------------------------------------------
DO $pre$
DECLARE v_src text;
BEGIN
  IF to_regprocedure('public.app_is_admin()') IS NULL
     OR to_regprocedure('public.app_is_active_student(uuid)') IS NULL
     OR to_regprocedure('public.app_can_manage_batch(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Jalankan 20261126100000_lms_security_hardening.sql lebih dulu';
  END IF;
  IF to_regclass('public.material_progress') IS NULL OR to_regclass('public.attendances') IS NULL
     OR to_regclass('public.sessions') IS NULL OR to_regclass('public.enrollments') IS NULL THEN
    RAISE EXCEPTION 'Tabel material_progress/attendances/sessions/enrollments tidak ditemukan';
  END IF;

  -- Dua fungsi yang diganti di bawah harus masih versi yang kita kenal (atau sudah versi migrasi ini).
  SELECT replace(p.prosrc, chr(13), '') INTO v_src FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.guard_enrollments_canonical_order()');
  IF v_src IS NOT NULL AND md5(v_src) <> '00d2bf06e8d61036dec3db785ffe68c0'
     AND v_src NOT LIKE '%attendance_percentage%' THEN
    RAISE EXCEPTION 'guard_enrollments_canonical_order() berbeda dari versi yang diuji; periksa dulu sebelum menimpanya';
  END IF;

  SELECT replace(p.prosrc, chr(13), '') INTO v_src FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone)');
  IF v_src IS NULL THEN
    RAISE EXCEPTION 'confirm_checkout_order(uuid,uuid,text,timestamptz) tidak ditemukan';
  END IF;
  IF md5(v_src) <> '49c0ccb178533a17b779dc1d83904453' AND v_src NOT LIKE '%app_marketing_program_lms_id%' THEN
    RAISE EXCEPTION 'confirm_checkout_order berbeda dari versi yang diuji; periksa dulu sebelum menimpanya';
  END IF;
END $pre$;

-- 1. material_progress: satu baris per siswa per materi --------------------------
DO $mp$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid = 'public.material_progress'::regclass
      AND c.contype IN ('u', 'p')
      AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
             FROM unnest(c.conkey) AS k(attnum)
             JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) = ARRAY['material_id', 'user_id']
  ) THEN
    -- Duplikat lama: pertahankan baris yang selesai paling awal.
    DELETE FROM public.material_progress mp
    USING (
      SELECT id, row_number() OVER (
               PARTITION BY user_id, material_id
               ORDER BY is_completed DESC NULLS LAST, completed_at ASC NULLS LAST, id) AS rn
      FROM public.material_progress
      WHERE user_id IS NOT NULL AND material_id IS NOT NULL
    ) d
    WHERE mp.id = d.id AND d.rn > 1;
    ALTER TABLE public.material_progress
      ADD CONSTRAINT material_progress_user_material_unique UNIQUE (user_id, material_id);
  END IF;
END $mp$;

-- 2. Persentase kehadiran ---------------------------------------------------------
-- Sesi dihitung "sudah berlangsung" bila status bukan not_started/cancelled, sudah punya started_at/ended_at,
-- atau sudah ada presensi. Persentase = sesi berlangsung yang dihadiri / semua sesi berlangsung di batch.
-- Batch tanpa sesi berlangsung tidak diubah (nilai lama dibiarkan).
CREATE OR REPLACE FUNCTION public.app_recalc_batch_attendance(p_batch_id uuid, p_user_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF p_batch_id IS NULL THEN
    RETURN;
  END IF;

  WITH held AS (
    SELECT s.id
    FROM public.sessions s
    WHERE s.batch_id = p_batch_id
      AND (COALESCE(s.status, 'not_started') NOT IN ('not_started', 'cancelled')
           OR s.started_at IS NOT NULL
           OR s.ended_at IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.attendances a WHERE a.session_id = s.id))
  ), total AS (
    SELECT count(*)::numeric AS n FROM held
  ), calc AS (
    SELECT e.id,
           round(100 * (SELECT count(DISTINCT a.session_id)
                          FROM public.attendances a
                          JOIN held h ON h.id = a.session_id
                         WHERE a.user_id = e.user_id)::numeric / t.n, 2) AS pct
    FROM public.enrollments e
    CROSS JOIN total t
    WHERE e.batch_id = p_batch_id
      AND t.n > 0
      AND (p_user_id IS NULL OR e.user_id = p_user_id)
  )
  UPDATE public.enrollments e
     SET attendance_percentage = c.pct
    FROM calc c
   WHERE e.id = c.id
     AND e.attendance_percentage IS DISTINCT FROM c.pct;
END
$fn$;

CREATE OR REPLACE FUNCTION public.trg_attendance_percentage_from_attendances()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_old uuid;
  v_new uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT s.batch_id INTO v_old FROM public.sessions s WHERE s.id = OLD.session_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT s.batch_id INTO v_new FROM public.sessions s WHERE s.id = NEW.session_id;
  END IF;
  BEGIN
    IF v_old IS NOT NULL THEN
      PERFORM public.app_recalc_batch_attendance(v_old);
    END IF;
    IF v_new IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      PERFORM public.app_recalc_batch_attendance(v_new);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Pencatatan presensi tidak boleh gagal hanya karena pembaruan persentase.
    RAISE WARNING 'attendance_percentage belum diperbarui: %', SQLERRM;
  END;
  RETURN NULL;
END
$fn$;

CREATE OR REPLACE FUNCTION public.trg_attendance_percentage_from_sessions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_old uuid;
  v_new uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := OLD.batch_id; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := NEW.batch_id; END IF;
  BEGIN
    IF v_old IS NOT NULL THEN
      PERFORM public.app_recalc_batch_attendance(v_old);
    END IF;
    IF v_new IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      PERFORM public.app_recalc_batch_attendance(v_new);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'attendance_percentage belum diperbarui: %', SQLERRM;
  END;
  RETURN NULL;
END
$fn$;

CREATE OR REPLACE FUNCTION public.trg_attendance_percentage_from_enrollments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  BEGIN
    PERFORM public.app_recalc_batch_attendance(NEW.batch_id, NEW.user_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'attendance_percentage belum diperbarui: %', SQLERRM;
  END;
  RETURN NULL;
END
$fn$;

REVOKE ALL ON FUNCTION public.app_recalc_batch_attendance(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_recalc_batch_attendance(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.trg_attendance_percentage_from_attendances() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_attendance_percentage_from_sessions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_attendance_percentage_from_enrollments() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_attendances_recalc_percentage ON public.attendances;
CREATE TRIGGER trg_attendances_recalc_percentage
  AFTER INSERT OR UPDATE OR DELETE ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.trg_attendance_percentage_from_attendances();

DROP TRIGGER IF EXISTS trg_sessions_recalc_attendance_percentage ON public.sessions;
CREATE TRIGGER trg_sessions_recalc_attendance_percentage
  AFTER INSERT OR DELETE OR UPDATE OF batch_id, status, started_at, ended_at ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.trg_attendance_percentage_from_sessions();

DROP TRIGGER IF EXISTS trg_enrollments_recalc_attendance_percentage ON public.enrollments;
CREATE TRIGGER trg_enrollments_recalc_attendance_percentage
  AFTER INSERT OR UPDATE OF batch_id, user_id ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.trg_attendance_percentage_from_enrollments();

-- Penjaga enrollment kanonik (Midtrans/checkout v2) menolak SEMUA update pada enrollment yang terikat
-- pesanan kanonik. Satu-satunya perubahan: update yang hanya mengubah attendance_percentage diizinkan,
-- karena kolom itu tidak menyentuh provenance pesanan. Sisa isi fungsi sama persis dengan versi produksi.
CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.checkout_orders%ROWTYPE; placement_order uuid;
BEGIN
 -- Fase 2: hanya attendance_percentage yang berubah (diisi trigger presensi) -> bukan perubahan provenance.
 IF TG_OP='UPDATE' AND (to_jsonb(NEW) - 'attendance_percentage') = (to_jsonb(OLD) - 'attendance_percentage') THEN RETURN NEW; END IF;
 IF TG_OP<>'DELETE' THEN
 SELECT a.order_id INTO placement_order FROM public.checkout_bundle_placements_v2 a WHERE a.enrollment_id=NEW.id ORDER BY a.created_at DESC,a.id DESC LIMIT 1;
 IF placement_order IS NOT NULL THEN
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') OR NEW.status IS DISTINCT FROM 'aktif' OR NOT public.midtrans_placement_valid_v2(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier,NEW.checkout_order_id,NEW.enrollment_source) THEN RAISE EXCEPTION 'Exact canonical placement authorization required'; END IF;
 IF TG_OP='UPDATE' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN RAISE EXCEPTION 'Placement cannot overwrite enrollment provenance'; END IF;
 RETURN NEW;
 END IF;
 END IF;
 IF TG_OP='DELETE' THEN
 IF EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 WHERE enrollment_id=OLD.id) THEN RAISE EXCEPTION 'Immutable canonical placement enrollment'; END IF;
 IF OLD.checkout_order_id IS NOT NULL THEN
 SELECT * INTO v_order FROM public.checkout_orders WHERE id=OLD.checkout_order_id;
 IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN RAISE EXCEPTION 'Cannot delete enrollment record bound to canonical order %',OLD.checkout_order_id; END IF;
 END IF; RETURN OLD;
 END IF;
 IF NEW.checkout_order_id IS NOT NULL THEN
 SELECT * INTO v_order FROM public.checkout_orders WHERE id=NEW.checkout_order_id;
 IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN RAISE EXCEPTION 'Canonical checkout orders require explicit benefit authorization'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND OLD.checkout_order_id IS NOT NULL THEN
 SELECT * INTO v_order FROM public.checkout_orders WHERE id=OLD.checkout_order_id;
 IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN RAISE EXCEPTION 'Cannot update enrollment record bound to canonical order %',OLD.checkout_order_id; END IF;
 END IF;
 RETURN NEW;
END $function$;

-- Isi awal untuk data yang sudah ada (hanya baris yang nilainya berubah).
DO $bf$
DECLARE b record;
BEGIN
  FOR b IN SELECT id FROM public.batches LOOP
    PERFORM public.app_recalc_batch_attendance(b.id);
  END LOOP;
END $bf$;

-- 3. Realtime chat: messages harus ada di publikasi supabase_realtime --------------
DO $rt$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime' AND NOT puballtables)
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $rt$;

-- 4. Bucket bulk-imports: hanya admin -----------------------------------------------
UPDATE storage.buckets SET public = false WHERE id = 'bulk-imports' AND public IS DISTINCT FROM false;

DROP POLICY IF EXISTS "Allow authenticated read from bulk-imports" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated upload to bulk-imports" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated delete from bulk-imports" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated update bulk-imports" ON storage.objects;

DROP POLICY IF EXISTS e17_bulk_imports_admin_select ON storage.objects;
CREATE POLICY e17_bulk_imports_admin_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'bulk-imports' AND public.app_is_admin());

DROP POLICY IF EXISTS e17_bulk_imports_admin_insert ON storage.objects;
CREATE POLICY e17_bulk_imports_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'bulk-imports' AND public.app_is_admin());

DROP POLICY IF EXISTS e17_bulk_imports_admin_update ON storage.objects;
CREATE POLICY e17_bulk_imports_admin_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'bulk-imports' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'bulk-imports' AND public.app_is_admin());

DROP POLICY IF EXISTS e17_bulk_imports_admin_delete ON storage.objects;
CREATE POLICY e17_bulk_imports_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'bulk-imports' AND public.app_is_admin());

-- 5. enum enrollment_status tanpa varian berspasi -------------------------------------
-- 'tidak lulus' -> 'tidak_lulus', 'mengundurkan diri' -> 'mengundurkan_diri'. Postgres tidak bisa menghapus
-- label enum, jadi tipenya dibuat ulang. Semua kolom tabel bertipe ini ikut dikonversi (enrollments.status,
-- dan salinan cadangan seperti backup_staging_20261126.enrollments di staging). Objek lain yang memakai tipe ini
-- (view, fungsi, policy, tipe komposit, kolom array) membuat migrasi berhenti supaya diperiksa dulu.
DO $enum$
DECLARE
  r record;
  v_defaults text[] := ARRAY[]::text[];
  v_def text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = 'public.enrollment_status'::regtype
             AND enumlabel IN ('tidak lulus', 'mengundurkan diri')) THEN
    IF EXISTS (
      SELECT 1 FROM pg_depend d
      LEFT JOIN pg_class c ON d.classid = 'pg_class'::regclass AND c.oid = d.objid
      WHERE d.refobjid = 'public.enrollment_status'::regtype
        AND d.deptype = 'n'
        AND d.classid <> 'pg_attrdef'::regclass
        AND NOT (d.classid = 'pg_class'::regclass AND d.objsubid > 0 AND c.relkind IN ('r', 'p'))
    ) OR EXISTS (
      SELECT 1 FROM pg_attribute a
      WHERE a.atttypid = (SELECT typarray FROM pg_type WHERE oid = 'public.enrollment_status'::regtype)
        AND a.attnum > 0 AND NOT a.attisdropped
    ) THEN
      RAISE EXCEPTION 'enrollment_status dipakai objek selain kolom tabel (view/fungsi/policy/array); periksa sebelum membuat ulang tipe';
    END IF;

    DROP TYPE IF EXISTS public.enrollment_status_v2;
    CREATE TYPE public.enrollment_status_v2 AS ENUM ('aktif', 'lulus', 'tidak_lulus', 'mengundurkan_diri', 'nonaktif');

    FOR r IN
      SELECT a.attrelid::regclass AS rel, a.attname, pg_get_expr(ad.adbin, ad.adrelid) AS def
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.atttypid = 'public.enrollment_status'::regtype
        AND a.attnum > 0 AND NOT a.attisdropped AND a.attinhcount = 0
        AND c.relkind IN ('r', 'p')
    LOOP
      IF r.def IS NOT NULL THEN
        EXECUTE format('ALTER TABLE %s ALTER COLUMN %I DROP DEFAULT', r.rel, r.attname);
        -- Default kolom ini berupa label enum; labelnya dipasang lagi sesudah tipe baru diberi nama lama.
        v_def := replace(substring(r.def FROM '^''([^'']*)'''), ' ', '_');
        IF v_def IS NOT NULL THEN
          v_defaults := v_defaults || format('ALTER TABLE %s ALTER COLUMN %I SET DEFAULT %L::public.enrollment_status', r.rel, r.attname, v_def);
        END IF;
      END IF;
      EXECUTE format('ALTER TABLE %s ALTER COLUMN %I TYPE public.enrollment_status_v2 USING (replace(%I::text, %L, %L))::public.enrollment_status_v2',
                     r.rel, r.attname, r.attname, ' ', '_');
    END LOOP;

    DROP TYPE public.enrollment_status;
    ALTER TYPE public.enrollment_status_v2 RENAME TO enrollment_status;
    FOREACH v_def IN ARRAY v_defaults LOOP
      EXECUTE v_def;
    END LOOP;
  END IF;
END $enum$;

-- 6. marketing_program_tiers.tier_type selaras dengan 4 tier (bootcamp seperti di enrollments.tier) ----
-- Hanya memperluas nilai yang boleh; baris lama (junior/expert/complete) tetap valid.
ALTER TABLE public.marketing_program_tiers DROP CONSTRAINT IF EXISTS marketing_program_tiers_tier_type_check;
ALTER TABLE public.marketing_program_tiers
  ADD CONSTRAINT marketing_program_tiers_tier_type_check
  CHECK (tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text, 'bootcamp'::text]));

-- 7. Pemetaan program_id ------------------------------------------------------------
-- checkout_orders.program_id dan video_access.program_id berisi id marketing_programs (teks) atau,
-- pada data lama, slug-nya. Kolomnya tetap teks karena dipakai luas di kode; pemetaan ke programs
-- (LMS) kini lewat satu fungsi yang sama dengan cek di enrollment-authority.server.ts (id atau slug).
CREATE OR REPLACE FUNCTION public.app_marketing_program_lms_id(p_program_ref text)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT m.lms_program_id
  FROM public.marketing_programs m
  WHERE m.id::text = btrim(p_program_ref) OR m.slug = btrim(p_program_ref)
  ORDER BY (m.id::text = btrim(p_program_ref)) DESC
  LIMIT 1
$fn$;

REVOKE ALL ON FUNCTION public.app_marketing_program_lms_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_marketing_program_lms_id(text) TO authenticated, service_role;

-- confirm_checkout_order: sama persis dengan versi produksi kecuali langkah pemetaan program,
-- yang kini juga menerima slug. Pesanan ber-id tetap berjalan seperti sebelumnya.
CREATE OR REPLACE FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid DEFAULT NULL::uuid, p_admin_notes text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.checkout_orders;
  v_lms uuid;
  v_enroll uuid := NULL;
  v_old_tier text;
  v_old_rank int;
  v_new_rank int;
  v_video_tier text;
BEGIN
  -- 1. Validasi akses admin
  IF NOT public.app_is_admin() THEN 
    RAISE EXCEPTION 'Akses ditolak: hanya admin'; 
  END IF;

  -- 2. Ambil data order dan kunci baris untuk transaksi aman (FOR UPDATE)
  SELECT * INTO v_order 
  FROM public.checkout_orders 
  WHERE id = p_order_id 
  FOR UPDATE;

  IF NOT FOUND THEN 
    RAISE EXCEPTION 'Pesanan tidak ditemukan'; 
  END IF;
  IF v_order.status <> 'pending' THEN 
    RAISE EXCEPTION 'Pesanan sudah diproses'; 
  END IF;
  IF v_order.user_id IS NULL THEN 
    RAISE EXCEPTION 'Pesanan tidak memiliki user'; 
  END IF;
  IF v_order.payment_proof_url IS NULL THEN 
    RAISE EXCEPTION 'Bukti bayar belum diunggah'; 
  END IF;

  -- 3. Validasi tier_type pesanan
  IF v_order.tier_type IS NULL OR v_order.tier_type NOT IN ('junior', 'expert', 'complete', 'bootcamp') THEN
    RAISE EXCEPTION 'Tipe tier tidak valid'; 
  END IF;

  -- 4. Penanganan Alur Mentoring / Bootcamp vs Junior (Self Paced)
  IF v_order.tier_type IN ('expert', 'complete', 'bootcamp') THEN
    -- Wajib menyertakan batch_id untuk paket live mentoring
    IF p_batch_id IS NULL THEN
      RAISE EXCEPTION 'Batch kelas harus dipilih untuk paket %', v_order.tier_type;
    END IF;

    -- Validasi pemetaan program marketing ke LMS (program_id = id atau slug marketing_programs)
    v_lms := public.app_marketing_program_lms_id(v_order.program_id);

    IF v_lms IS NULL THEN 
      RAISE EXCEPTION 'Paket belum dipetakan ke program LMS'; 
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.batches WHERE id = p_batch_id AND program_id = v_lms) THEN
      RAISE EXCEPTION 'Batch tidak sesuai dengan program yang dibeli';
    END IF;

    -- Update role user menjadi 'siswa' jika sebelumnya belum memiliki role
    UPDATE public.users 
    SET role = 'siswa'
    WHERE id = v_order.user_id AND role IS NULL;

    -- Cek apakah user sudah terdaftar di batch ini sebelumnya
    SELECT id, tier INTO v_enroll, v_old_tier 
    FROM public.enrollments
    WHERE user_id = v_order.user_id AND batch_id = p_batch_id;

    IF v_enroll IS NULL THEN
      -- Belum terdaftar: Buat enrollment baru
      INSERT INTO public.enrollments (
        user_id, batch_id, status, enrollment_source, checkout_order_id, tier
      ) VALUES (
        v_order.user_id, p_batch_id, 'aktif', 'marketing', p_order_id, v_order.tier_type
      )
      RETURNING id INTO v_enroll;
    ELSE
      -- Sudah terdaftar: Cek upgrade tier berdasarkan rank
      v_new_rank := CASE v_order.tier_type
                      WHEN 'expert' THEN 2
                      WHEN 'complete' THEN 3
                      WHEN 'bootcamp' THEN 4
                      ELSE 1
                    END;
      v_old_rank := CASE v_old_tier
                      WHEN 'expert' THEN 2
                      WHEN 'complete' THEN 3
                      WHEN 'bootcamp' THEN 4
                      ELSE 1
                    END;

      IF v_new_rank > v_old_rank THEN
        UPDATE public.enrollments
        SET tier = v_order.tier_type
        WHERE id = v_enroll;

        INSERT INTO public.audit_logs (
          user_id, action_type, entity_type, entity_id, old_values, new_values
        ) VALUES (
          auth.uid(),
          'tier_upgrade',
          'enrollment',
          v_enroll,
          jsonb_build_object('tier', v_old_tier),
          jsonb_build_object('tier', v_order.tier_type, 'order_id', p_order_id)
        );
      END IF;
    END IF;

    v_video_tier := 'expert';
  ELSE
    -- Paket Junior (Self Paced): Murni akses video, TIDAK membutuhkan batch atau enrollment LMS
    v_enroll := NULL;
    v_video_tier := 'junior';
  END IF;

  -- 5. Berikan Hak Akses Video di public.video_access (Berlaku untuk SEMUA paket)
  INSERT INTO public.video_access (
    user_id,
    program_id,
    tier,
    order_id,
    granted_by,
    granted_at,
    is_active,
    notes,
    expires_at
  ) VALUES (
    v_order.user_id,
    v_order.program_id,
    v_video_tier,
    p_order_id,
    auth.uid(),
    now(),
    true,
    'Akses otomatis saat konfirmasi pesanan (' || v_order.tier_type || ')',
    p_expires_at
  )
  ON CONFLICT (user_id, program_id) DO UPDATE SET
    tier = CASE 
      WHEN EXCLUDED.tier = 'expert' THEN 'expert' 
      ELSE public.video_access.tier 
    END,
    order_id = EXCLUDED.order_id,
    granted_by = EXCLUDED.granted_by,
    granted_at = now(),
    is_active = true,
    expires_at = COALESCE(EXCLUDED.expires_at, public.video_access.expires_at),
    notes = EXCLUDED.notes;

  -- 6. Update status order menjadi confirmed dan tandai access_granted = true
  UPDATE public.checkout_orders
  SET status = 'confirmed',
      confirmed_by = auth.uid(),
      confirmed_at = now(),
      admin_notes = p_admin_notes,
      access_granted = true,
      access_granted_at = now(),
      updated_at = now()
  WHERE id = p_order_id;

  -- 7. Update status marketing lead jika ada
  IF v_order.lead_id IS NOT NULL THEN
    UPDATE public.marketing_leads
    SET status = 'converted',
        converted_user_id = v_order.user_id,
        converted_at = now(),
        updated_at = now()
    WHERE id = v_order.lead_id;
  END IF;

  -- 8. Kirim notifikasi in-app sesuai tier pesanan
  IF v_order.tier_type = 'junior' THEN
    INSERT INTO public.in_app_notifications (user_id, title, message, action_url)
    VALUES (
      v_order.user_id,
      'Pembayaran Dikonfirmasi!',
      'Akses materi video pembelajaran Anda sudah aktif. Selamat belajar!',
      '/pembeli/kelas-saya'
    );
  ELSE
    INSERT INTO public.in_app_notifications (user_id, title, message, action_url)
    VALUES (
      v_order.user_id,
      'Pembayaran Dikonfirmasi & Batch Aktif',
      'Akun LMS Anda sudah aktif. Silakan masuk ke portal kelas untuk melihat jadwal sesi mentoring.',
      '/siswa'
    );
  END IF;

  -- 9. Catat ke audit_logs
  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, new_values)
  VALUES (
    auth.uid(),
    'confirm',
    'checkout_order',
    p_order_id,
    jsonb_build_object(
      'batch_id', p_batch_id,
      'enrollment_id', v_enroll,
      'tier', v_order.tier_type,
      'video_tier', v_video_tier,
      'expires_at', p_expires_at
    )
  );

  RETURN v_enroll;
END $function$;

-- 8. Pemeriksaan akhir --------------------------------------------------------------
DO $post$
BEGIN
  IF (SELECT string_agg(enumlabel, ',' ORDER BY enumsortorder) FROM pg_enum
      WHERE enumtypid = 'public.enrollment_status'::regtype) <> 'aktif,lulus,tidak_lulus,mengundurkan_diri,nonaktif' THEN
    RAISE EXCEPTION 'enum enrollment_status belum standar';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
             AND policyname LIKE 'Allow authenticated % bulk-imports') THEN
    RAISE EXCEPTION 'policy lama bulk-imports masih ada';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname LIKE 'e17_bulk_imports_admin_%') <> 4 THEN
    RAISE EXCEPTION 'policy admin bulk-imports tidak lengkap';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN (
        'trg_attendances_recalc_percentage', 'trg_sessions_recalc_attendance_percentage',
        'trg_enrollments_recalc_attendance_percentage')) <> 3 THEN
    RAISE EXCEPTION 'trigger persentase kehadiran tidak lengkap';
  END IF;
  IF has_function_privilege('authenticated', 'public.app_recalc_batch_attendance(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_recalc_batch_attendance tidak boleh dipanggil langsung oleh user';
  END IF;
END $post$;
