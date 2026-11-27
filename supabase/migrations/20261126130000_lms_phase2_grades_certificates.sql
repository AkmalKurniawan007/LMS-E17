-- =============================================================================
-- 20261126130000_lms_phase2_grades_certificates.sql
-- Fase 2 langkah 4 (26 Nov 2026). Idempoten: aman dijalankan ulang dan aman untuk data yang sudah ada.
-- Wajib sesudah 20261126120000_lms_phase2_progress_attendance_schema.sql.
--
--  1. Pengaturan nilai dari global_settings (passingGrade, minAttendance, bobot) dengan default jelas
--  2. Agregasi nilai akhir per peserta -> enrollments.final_grade (otomatis lewat trigger)
--  3. Aturan kelulusan: status 'lulus' hanya bila final_grade >= passingGrade DAN presensi >= minAttendance
--  4. Penjaga enrollment kanonik mengizinkan perubahan akademik (nilai, presensi, status aktif/lulus/tidak_lulus)
--  5. RPC admin: laporan nilai batch, penetapan kelulusan, terbit sertifikat, cabut sertifikat (+ audit_logs)
--  6. generate_certificate_number(): urutan aman untuk nomor format lama, hanya untuk server
--  7. Tabel certificates tidak bisa ditulis langsung dari browser (hanya lewat RPC di atas)
--
-- Rumus nilai akhir (skala 0-100):
--   kuis   = rata-rata skor terbaik tiap kuis reguler batch (kuis BNSP tidak dihitung; belum dikerjakan = 0)
--   tugas  = rata-rata nilai terbaik (manual_grades) tiap tugas reguler batch (belum dinilai = 0)
--   proyek = sama seperti tugas, khusus tasks.is_final_project = true
--   tugas_kuis = (kuis * batches.quiz_weight + tugas * batches.task_weight) / (quiz_weight + task_weight)
--   akhir  = (presensi * weightAttendance + tugas_kuis * weightTaskAndQuiz + proyek * weightProject)
--            / jumlah bobot komponen yang ada
--   Komponen yang tidak ada di batch (mis. batch tanpa proyek akhir) tidak ikut dihitung bobotnya.
-- =============================================================================

-- 0. Prasyarat ---------------------------------------------------------------
DO $pre$
DECLARE v_src text;
BEGIN
  IF to_regprocedure('public.app_recalc_batch_attendance(uuid,uuid)') IS NULL
     OR to_regprocedure('public.app_is_admin()') IS NULL
     OR to_regprocedure('public.app_quiz_batch_id(uuid)') IS NULL
     OR to_regprocedure('public.app_task_batch_id(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Jalankan 20261126100000_lms_security_hardening.sql dan 20261126120000_lms_phase2_progress_attendance_schema.sql lebih dulu';
  END IF;
  IF to_regclass('public.global_settings') IS NULL OR to_regclass('public.certificates') IS NULL
     OR to_regclass('public.manual_grades') IS NULL OR to_regclass('public.quiz_attempts') IS NULL THEN
    RAISE EXCEPTION 'Tabel global_settings/certificates/manual_grades/quiz_attempts tidak ditemukan';
  END IF;

  SELECT replace(p.prosrc, chr(13), '') INTO v_src FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.guard_enrollments_canonical_order()');
  IF v_src IS NULL THEN
    RAISE EXCEPTION 'guard_enrollments_canonical_order() tidak ditemukan';
  END IF;
  IF md5(v_src) <> 'd8fe01f35c535d2ca2b9460d9de4211d' AND v_src NOT LIKE '%Fase 2 langkah 4%' THEN
    RAISE EXCEPTION 'guard_enrollments_canonical_order() berbeda dari versi yang diuji; periksa dulu sebelum menimpanya';
  END IF;

  SELECT replace(p.prosrc, chr(13), '') INTO v_src FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.generate_certificate_number(character varying,integer)');
  IF v_src IS NOT NULL AND md5(v_src) <> '26ef9f1adde38fcc78ac11f98ab443cb' AND v_src NOT LIKE '%Fase 2 langkah 4%' THEN
    RAISE EXCEPTION 'generate_certificate_number() berbeda dari versi yang diuji; periksa dulu sebelum menimpanya';
  END IF;
END $pre$;

-- 1. Pengaturan nilai ------------------------------------------------------------
-- Kunci global_settings.data sama dengan halaman Pengaturan admin. Nilai angka atau teks angka diterima.
-- Bobot dipakai hanya bila ketiganya sah (>= 0) dan jumlahnya > 0; selain itu default 10/40/50.
CREATE OR REPLACE FUNCTION public.app_grade_settings()
RETURNS TABLE (passing_grade numeric, min_attendance numeric, weight_attendance numeric,
               weight_task_quiz numeric, weight_project numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  d jsonb;
  v_pg numeric; v_ma numeric; v_wa numeric; v_wtq numeric; v_wp numeric;
BEGIN
  SELECT gs.data INTO d FROM public.global_settings gs WHERE gs.id = 1;
  d := coalesce(d, '{}'::jsonb);

  v_pg  := CASE WHEN coalesce(d->>'passingGrade', '')      ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (d->>'passingGrade')::numeric END;
  v_ma  := CASE WHEN coalesce(d->>'minAttendance', '')     ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (d->>'minAttendance')::numeric END;
  v_wa  := CASE WHEN coalesce(d->>'weightAttendance', '')  ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (d->>'weightAttendance')::numeric END;
  v_wtq := CASE WHEN coalesce(d->>'weightTaskAndQuiz', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (d->>'weightTaskAndQuiz')::numeric END;
  v_wp  := CASE WHEN coalesce(d->>'weightProject', '')     ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (d->>'weightProject')::numeric END;

  passing_grade  := CASE WHEN v_pg BETWEEN 0 AND 100 THEN v_pg ELSE 70 END;
  min_attendance := CASE WHEN v_ma BETWEEN 0 AND 100 THEN v_ma ELSE 80 END;
  IF v_wa IS NOT NULL AND v_wtq IS NOT NULL AND v_wp IS NOT NULL AND v_wa + v_wtq + v_wp > 0 THEN
    weight_attendance := v_wa; weight_task_quiz := v_wtq; weight_project := v_wp;
  ELSE
    weight_attendance := 10; weight_task_quiz := 40; weight_project := 50;
  END IF;
  RETURN NEXT;
END $fn$;

-- 2. Agregasi nilai ----------------------------------------------------------------
-- Nilai satu peserta di satu batch. p_attendance dipisah supaya trigger BEFORE bisa memakai NEW.
CREATE OR REPLACE FUNCTION public.app_compute_enrollment_grade(p_batch_id uuid, p_user_id uuid, p_attendance numeric)
RETURNS TABLE (quiz_score numeric, task_score numeric, project_score numeric,
               task_quiz_score numeric, final_grade numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  s record;
  v_qw numeric; v_tw numeric;
  v_num numeric := 0; v_den numeric := 0;
  v_att numeric;
BEGIN
  IF p_batch_id IS NULL OR p_user_id IS NULL THEN
    RETURN NEXT; RETURN;
  END IF;
  SELECT * INTO s FROM public.app_grade_settings();

  SELECT avg(least(greatest(coalesce(best.score, 0), 0), 100)) INTO quiz_score
  FROM public.quizzes q
  JOIN public.sessions se ON se.id = q.session_id
  LEFT JOIN LATERAL (
    SELECT max(qa.score) AS score FROM public.quiz_attempts qa
    WHERE qa.quiz_id = q.id AND qa.user_id = p_user_id
  ) best ON true
  WHERE se.batch_id = p_batch_id AND NOT coalesce(q.is_bnsp, false);

  SELECT avg(least(greatest(coalesce(best.score, 0), 0), 100)) FILTER (WHERE NOT coalesce(t.is_final_project, false)),
         avg(least(greatest(coalesce(best.score, 0), 0), 100)) FILTER (WHERE coalesce(t.is_final_project, false))
    INTO task_score, project_score
  FROM public.tasks t
  JOIN public.sessions se ON se.id = t.session_id
  LEFT JOIN LATERAL (
    SELECT max(mg.score) AS score
    FROM public.task_submissions ts
    JOIN public.manual_grades mg ON mg.task_submission_id = ts.id
    WHERE ts.task_id = t.id AND ts.user_id = p_user_id
  ) best ON true
  WHERE se.batch_id = p_batch_id AND NOT coalesce(t.is_bnsp, false);

  SELECT greatest(coalesce(b.quiz_weight, 50), 0), greatest(coalesce(b.task_weight, 50), 0)
    INTO v_qw, v_tw
  FROM public.batches b WHERE b.id = p_batch_id;
  IF coalesce(v_qw, 0) + coalesce(v_tw, 0) = 0 THEN v_qw := 50; v_tw := 50; END IF;

  task_quiz_score := CASE
    WHEN quiz_score IS NOT NULL AND task_score IS NOT NULL THEN (quiz_score * v_qw + task_score * v_tw) / (v_qw + v_tw)
    WHEN quiz_score IS NOT NULL THEN quiz_score
    ELSE task_score
  END;

  IF task_quiz_score IS NULL AND project_score IS NULL THEN
    final_grade := NULL;
  ELSE
    v_att := least(greatest(p_attendance, 0), 100);
    IF v_att IS NOT NULL THEN v_num := v_num + v_att * s.weight_attendance; v_den := v_den + s.weight_attendance; END IF;
    IF task_quiz_score IS NOT NULL THEN v_num := v_num + task_quiz_score * s.weight_task_quiz; v_den := v_den + s.weight_task_quiz; END IF;
    IF project_score IS NOT NULL THEN v_num := v_num + project_score * s.weight_project; v_den := v_den + s.weight_project; END IF;
    final_grade := CASE WHEN v_den > 0 THEN round(v_num / v_den, 2) END;
  END IF;

  quiz_score := round(quiz_score, 2);
  task_score := round(task_score, 2);
  project_score := round(project_score, 2);
  task_quiz_score := round(task_quiz_score, 2);
  RETURN NEXT;
END $fn$;

-- Simpan nilai akhir yang berubah. Nilai lama dibiarkan bila belum ada komponen apa pun yang bisa dihitung.
CREATE OR REPLACE FUNCTION public.app_recalc_final_grades(p_batch_id uuid, p_user_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_count integer;
BEGIN
  IF p_batch_id IS NULL THEN RETURN 0; END IF;
  UPDATE public.enrollments e
     SET final_grade = g.final_grade
    FROM public.enrollments e2
    CROSS JOIN LATERAL public.app_compute_enrollment_grade(e2.batch_id, e2.user_id, e2.attendance_percentage) g
   WHERE e.id = e2.id
     AND e2.batch_id = p_batch_id
     AND (p_user_id IS NULL OR e2.user_id = p_user_id)
     AND g.final_grade IS NOT NULL
     AND e.final_grade IS DISTINCT FROM g.final_grade;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $fn$;

-- Satu fungsi trigger untuk semua sumber nilai. Kegagalan hitung ulang hanya jadi WARNING supaya
-- penyimpanan kuis/nilai/presensi tidak ikut gagal; nilai disegarkan lagi saat laporan/penetapan kelulusan.
CREATE OR REPLACE FUNCTION public.trg_app_final_grade_recalc()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_new_batch uuid; v_new_user uuid; v_old_batch uuid; v_old_user uuid; v_all boolean := false;
  b record;
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'quiz_attempts' THEN
      IF TG_OP <> 'DELETE' THEN v_new_batch := public.app_quiz_batch_id(NEW.quiz_id); v_new_user := NEW.user_id; END IF;
      IF TG_OP <> 'INSERT' THEN v_old_batch := public.app_quiz_batch_id(OLD.quiz_id); v_old_user := OLD.user_id; END IF;
    ELSIF TG_TABLE_NAME = 'manual_grades' THEN
      IF TG_OP <> 'DELETE' THEN
        SELECT e.batch_id, e.user_id INTO v_new_batch, v_new_user FROM public.enrollments e WHERE e.id = NEW.enrollment_id;
        IF v_new_batch IS NULL THEN
          SELECT public.app_task_batch_id(ts.task_id), ts.user_id INTO v_new_batch, v_new_user
          FROM public.task_submissions ts WHERE ts.id = NEW.task_submission_id;
        END IF;
      END IF;
      IF TG_OP <> 'INSERT' THEN
        SELECT e.batch_id, e.user_id INTO v_old_batch, v_old_user FROM public.enrollments e WHERE e.id = OLD.enrollment_id;
        IF v_old_batch IS NULL THEN
          SELECT public.app_task_batch_id(ts.task_id), ts.user_id INTO v_old_batch, v_old_user
          FROM public.task_submissions ts WHERE ts.id = OLD.task_submission_id;
        END IF;
      END IF;
    ELSIF TG_TABLE_NAME = 'enrollments' THEN
      v_new_batch := NEW.batch_id; v_new_user := NEW.user_id;
    ELSIF TG_TABLE_NAME IN ('quizzes', 'tasks') THEN
      IF TG_OP <> 'DELETE' THEN SELECT se.batch_id INTO v_new_batch FROM public.sessions se WHERE se.id = NEW.session_id; END IF;
      IF TG_OP <> 'INSERT' THEN SELECT se.batch_id INTO v_old_batch FROM public.sessions se WHERE se.id = OLD.session_id; END IF;
    ELSIF TG_TABLE_NAME = 'batches' THEN
      v_new_batch := NEW.id;
    ELSIF TG_TABLE_NAME = 'global_settings' THEN
      v_all := true;
    END IF;

    IF v_all THEN
      FOR b IN SELECT id FROM public.batches LOOP
        PERFORM public.app_recalc_final_grades(b.id, NULL);
      END LOOP;
    ELSE
      IF v_new_batch IS NOT NULL THEN
        PERFORM public.app_recalc_final_grades(v_new_batch, v_new_user);
      END IF;
      IF v_old_batch IS NOT NULL
         AND (v_old_batch IS DISTINCT FROM v_new_batch OR v_old_user IS DISTINCT FROM v_new_user) THEN
        PERFORM public.app_recalc_final_grades(v_old_batch, v_old_user);
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Hitung ulang nilai akhir gagal (%): %', TG_TABLE_NAME, SQLERRM;
  END;
  RETURN NULL;
END $fn$;

DROP TRIGGER IF EXISTS trg_quiz_attempts_recalc_final_grade ON public.quiz_attempts;
CREATE TRIGGER trg_quiz_attempts_recalc_final_grade
  AFTER INSERT OR UPDATE OR DELETE ON public.quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

DROP TRIGGER IF EXISTS trg_manual_grades_recalc_final_grade ON public.manual_grades;
CREATE TRIGGER trg_manual_grades_recalc_final_grade
  AFTER INSERT OR UPDATE OR DELETE ON public.manual_grades
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

DROP TRIGGER IF EXISTS trg_enrollments_recalc_final_grade ON public.enrollments;
CREATE TRIGGER trg_enrollments_recalc_final_grade
  AFTER INSERT OR UPDATE OF attendance_percentage, batch_id, user_id ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

DROP TRIGGER IF EXISTS trg_quizzes_recalc_final_grade ON public.quizzes;
CREATE TRIGGER trg_quizzes_recalc_final_grade
  AFTER INSERT OR DELETE OR UPDATE OF is_bnsp, session_id ON public.quizzes
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

DROP TRIGGER IF EXISTS trg_tasks_recalc_final_grade ON public.tasks;
CREATE TRIGGER trg_tasks_recalc_final_grade
  AFTER INSERT OR DELETE OR UPDATE OF is_bnsp, is_final_project, session_id ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

DROP TRIGGER IF EXISTS trg_batches_recalc_final_grade ON public.batches;
CREATE TRIGGER trg_batches_recalc_final_grade
  AFTER UPDATE OF quiz_weight, task_weight ON public.batches
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

DROP TRIGGER IF EXISTS trg_global_settings_recalc_final_grade ON public.global_settings;
CREATE TRIGGER trg_global_settings_recalc_final_grade
  AFTER INSERT OR UPDATE OF data ON public.global_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_final_grade_recalc();

-- 3. Aturan kelulusan ---------------------------------------------------------------
-- Berlaku untuk semua jalur (halaman admin, RPC, service role). Nilai akhir ikut disimpan saat lulus.
CREATE OR REPLACE FUNCTION public.trg_enrollments_pass_rule()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE s record; g record;
BEGIN
  IF NEW.status::text = 'lulus' AND (TG_OP = 'INSERT' OR OLD.status::text IS DISTINCT FROM 'lulus') THEN
    SELECT * INTO s FROM public.app_grade_settings();
    SELECT * INTO g FROM public.app_compute_enrollment_grade(NEW.batch_id, NEW.user_id, NEW.attendance_percentage);
    IF g.final_grade IS NULL OR g.final_grade < s.passing_grade
       OR NEW.attendance_percentage IS NULL OR NEW.attendance_percentage < s.min_attendance THEN
      RAISE EXCEPTION 'Status lulus ditolak: nilai akhir % (minimal %), presensi % (minimal %).',
        coalesce(g.final_grade::text, 'belum ada'), s.passing_grade,
        coalesce(round(NEW.attendance_percentage, 2)::text || '%', 'belum ada'), s.min_attendance::text || '%'
        USING ERRCODE = '23514';
    END IF;
    NEW.final_grade := g.final_grade;
  END IF;
  RETURN NEW;
END $fn$;

DROP TRIGGER IF EXISTS trg_enrollments_pass_rule ON public.enrollments;
CREATE TRIGGER trg_enrollments_pass_rule
  BEFORE INSERT OR UPDATE OF status ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.trg_enrollments_pass_rule();

-- 4. Penjaga enrollment kanonik --------------------------------------------------------
-- Sama dengan versi 20261126120000, kecuali baris pertama: update yang hanya menyentuh kolom akademik
-- (attendance_percentage, final_grade, status_reason, dan status antara aktif/lulus/tidak_lulus) bukan
-- perubahan provenance pesanan, jadi peserta Midtrans/checkout kanonik tetap bisa dinilai dan diluluskan.
-- Status lain (nonaktif, mengundurkan_diri) tetap lewat aturan lama.
CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.checkout_orders%ROWTYPE; placement_order uuid;
BEGIN
 -- Fase 2 langkah 4: hanya kolom akademik yang berubah -> bukan perubahan provenance.
 IF TG_OP='UPDATE'
    AND (to_jsonb(NEW) - ARRAY['attendance_percentage','final_grade','status','status_reason']) = (to_jsonb(OLD) - ARRAY['attendance_percentage','final_grade','status','status_reason'])
    AND (NEW.status IS NOT DISTINCT FROM OLD.status
         OR (OLD.status::text IN ('aktif','lulus','tidak_lulus') AND NEW.status::text IN ('aktif','lulus','tidak_lulus')))
 THEN RETURN NEW; END IF;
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

-- 5. Nomor sertifikat ---------------------------------------------------------------
-- Format tetap: E17/<KODE>/BATCH-<nn>/<bulan romawi>/<tahun>/<urut 4 digit>.
-- Urutan hanya membaca nomor yang formatnya sesuai (nomor lama "E17-xxxx-1234" tidak membuat error).
-- Fase 2 langkah 4: hanya dipanggil server (admin_issue_certificate), tidak untuk browser.
CREATE OR REPLACE FUNCTION public.generate_certificate_number(p_program_code character varying, p_batch_number integer)
RETURNS character varying
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_months varchar[] := ARRAY['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
  v_code varchar;
  v_batch integer;
  v_sequence integer;
BEGIN
  -- Fase 2 langkah 4: kode disaring, urutan dari nomor berformat sah saja.
  v_code := left(upper(regexp_replace(coalesce(p_program_code, ''), '[^A-Za-z0-9]', '', 'g')), 10);
  IF v_code = '' THEN v_code := 'LMS'; END IF;
  v_batch := least(greatest(coalesce(p_batch_number, 1), 0), 9999);

  SELECT coalesce(max((regexp_match(c.certificate_number,
           '^E17/[^/]+/BATCH-[0-9]+/[IVX]+/[0-9]{4}/([0-9]{1,9})$'))[1]::integer), 0) + 1
    INTO v_sequence
  FROM public.certificates c;

  RETURN 'E17/' || v_code || '/BATCH-' || lpad(v_batch::text, 2, '0') || '/'
         || v_months[extract(month FROM now())::integer] || '/' || extract(year FROM now())::integer::text
         || '/' || lpad(v_sequence::text, 4, '0');
END $fn$;

-- 6. RPC admin ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_batch_grade_report(p_batch_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE s record; v_batch record; v_rows jsonb;
BEGIN
  IF NOT public.app_is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang dapat melihat rekap nilai' USING ERRCODE = '42501';
  END IF;
  SELECT b.id, b.name, b.quiz_weight, b.task_weight, p.name AS program_name
    INTO v_batch
  FROM public.batches b LEFT JOIN public.programs p ON p.id = b.program_id
  WHERE b.id = p_batch_id;
  IF v_batch.id IS NULL THEN
    RAISE EXCEPTION 'Batch tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.app_recalc_final_grades(p_batch_id, NULL);
  SELECT * INTO s FROM public.app_grade_settings();

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'enrollment_id', e.id,
           'user_id', e.user_id,
           'full_name', u.full_name,
           'email', u.email,
           'avatar_url', u.avatar_url,
           'status', e.status::text,
           'tier', e.tier,
           'quiz_score', g.quiz_score,
           'task_score', g.task_score,
           'project_score', g.project_score,
           'task_quiz_score', g.task_quiz_score,
           'attendance_percentage', round(e.attendance_percentage, 2),
           'final_grade', coalesce(e.final_grade, g.final_grade),
           'eligible', (g.final_grade IS NOT NULL AND g.final_grade >= s.passing_grade
                        AND e.attendance_percentage IS NOT NULL AND e.attendance_percentage >= s.min_attendance),
           'certificate_number', c.certificate_number,
           'certificate_status', c.status
         ) ORDER BY u.full_name), '[]'::jsonb)
    INTO v_rows
  FROM public.enrollments e
  JOIN public.users u ON u.id = e.user_id
  CROSS JOIN LATERAL public.app_compute_enrollment_grade(e.batch_id, e.user_id, e.attendance_percentage) g
  LEFT JOIN public.certificates c ON c.enrollment_id = e.id
  WHERE e.batch_id = p_batch_id;

  RETURN jsonb_build_object(
    'batch', jsonb_build_object('id', v_batch.id, 'name', v_batch.name, 'program_name', v_batch.program_name,
                                'quiz_weight', coalesce(v_batch.quiz_weight, 50), 'task_weight', coalesce(v_batch.task_weight, 50)),
    'settings', jsonb_build_object('passing_grade', s.passing_grade, 'min_attendance', s.min_attendance,
                                   'weight_attendance', s.weight_attendance, 'weight_task_quiz', s.weight_task_quiz,
                                   'weight_project', s.weight_project),
    'rows', v_rows);
END $fn$;

-- Tetapkan kelulusan batch: peserta aktif/tidak_lulus yang memenuhi syarat -> lulus;
-- peserta aktif yang belum memenuhi -> tidak_lulus (bila p_mark_failed). Status lain tidak disentuh.
CREATE OR REPLACE FUNCTION public.admin_finalize_batch_graduation(p_batch_id uuid, p_mark_failed boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  s record; r record;
  v_passed integer := 0; v_failed integer := 0; v_unchanged integer := 0;
  v_ok boolean;
BEGIN
  IF NOT public.app_is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang dapat menetapkan kelulusan' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.batches WHERE id = p_batch_id) THEN
    RAISE EXCEPTION 'Batch tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.app_recalc_final_grades(p_batch_id, NULL);
  SELECT * INTO s FROM public.app_grade_settings();

  FOR r IN
    SELECT e.id, e.status::text AS status, e.attendance_percentage AS att, g.final_grade AS fg
    FROM public.enrollments e
    CROSS JOIN LATERAL public.app_compute_enrollment_grade(e.batch_id, e.user_id, e.attendance_percentage) g
    WHERE e.batch_id = p_batch_id AND e.status::text IN ('aktif', 'tidak_lulus')
    ORDER BY e.id
    FOR UPDATE OF e
  LOOP
    v_ok := r.fg IS NOT NULL AND r.fg >= s.passing_grade AND r.att IS NOT NULL AND r.att >= s.min_attendance;
    IF v_ok THEN
      UPDATE public.enrollments SET status = 'lulus',
        status_reason = format('Lulus otomatis: nilai akhir %s, presensi %s%%', r.fg, round(r.att, 2))
      WHERE id = r.id;
      v_passed := v_passed + 1;
    ELSIF p_mark_failed AND r.status = 'aktif' THEN
      UPDATE public.enrollments SET status = 'tidak_lulus',
        status_reason = format('Belum memenuhi syarat: nilai akhir %s (min %s), presensi %s (min %s%%)',
          coalesce(r.fg::text, 'belum ada'), s.passing_grade,
          coalesce(round(r.att, 2)::text || '%', 'belum ada'), s.min_attendance)
      WHERE id = r.id;
      v_failed := v_failed + 1;
    ELSE
      v_unchanged := v_unchanged + 1;
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
  VALUES (auth.uid(), 'graduation_finalize', 'batch', p_batch_id, NULL,
          jsonb_build_object('lulus', v_passed, 'tidak_lulus', v_failed, 'tidak_berubah', v_unchanged,
                             'passing_grade', s.passing_grade, 'min_attendance', s.min_attendance,
                             'mark_failed', p_mark_failed));

  RETURN jsonb_build_object('passed', v_passed, 'failed', v_failed, 'unchanged', v_unchanged);
END $fn$;

-- Terbitkan satu sertifikat. Idempoten per enrollment: bila sudah ada, kembalikan data yang ada (created=false).
-- PDF dibuat server sesudahnya dan disimpan di path pdf_path pada bucket privat certificates.
CREATE OR REPLACE FUNCTION public.admin_issue_certificate(p_enrollment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_e record; v_c public.certificates%ROWTYPE;
  v_code text; v_num integer; v_digits text;
  v_id uuid := gen_random_uuid();
BEGIN
  IF NOT public.app_is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang dapat menerbitkan sertifikat' USING ERRCODE = '42501';
  END IF;
  -- Satu penerbit dalam satu waktu supaya nomor urut tidak bentrok.
  PERFORM pg_advisory_xact_lock(hashtext('e17_certificate_number'));

  SELECT e.id, e.user_id, e.batch_id, e.status::text AS status, u.full_name,
         b.name AS batch_name, b.program_id, b.created_at AS batch_created_at, p.name AS program_name
    INTO v_e
  FROM public.enrollments e
  JOIN public.users u ON u.id = e.user_id
  JOIN public.batches b ON b.id = e.batch_id
  LEFT JOIN public.programs p ON p.id = b.program_id
  WHERE e.id = p_enrollment_id
  FOR UPDATE OF e;
  IF v_e.id IS NULL THEN
    RAISE EXCEPTION 'Peserta tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_c FROM public.certificates WHERE enrollment_id = p_enrollment_id;
  IF v_c.id IS NOT NULL THEN
    RETURN jsonb_build_object('created', false, 'certificate_id', v_c.id, 'certificate_number', v_c.certificate_number,
      'verification_code', v_c.verification_code, 'pdf_path', v_c.pdf_url, 'status', v_c.status,
      'student_name', v_e.full_name, 'program_name', v_e.program_name, 'batch_name', v_e.batch_name,
      'batch_id', v_e.batch_id, 'issued_at', v_c.issued_at);
  END IF;

  IF v_e.status <> 'lulus' THEN
    RAISE EXCEPTION 'Sertifikat hanya untuk peserta berstatus lulus (status sekarang: %)', v_e.status USING ERRCODE = '23514';
  END IF;

  SELECT mp.short_name INTO v_code FROM public.marketing_programs mp
  WHERE mp.lms_program_id = v_e.program_id
  ORDER BY mp.is_active DESC, mp.sort_order, mp.created_at LIMIT 1;
  v_code := upper(regexp_replace(coalesce(v_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF v_code = '' THEN
    SELECT upper(string_agg(left(w, 1), '')) INTO v_code
    FROM regexp_split_to_table(coalesce(v_e.program_name, ''), '[^A-Za-z0-9]+') AS w WHERE w <> '';
  END IF;
  v_code := left(coalesce(nullif(v_code, ''), 'LMS'), 10);

  -- Nomor batch: angka sesudah kata "batch" ("Batch 2", "BATCH-02"), lalu angka terakhir di nama,
  -- lalu urutan batch di program menurut tanggal dibuat.
  v_digits := coalesce(substring(lower(coalesce(v_e.batch_name, '')) FROM 'batch[^0-9]{0,3}([0-9]{1,4})'),
                       substring(coalesce(v_e.batch_name, '') FROM '([0-9]{1,4})[^0-9]*$'));
  IF v_digits IS NOT NULL THEN
    v_num := v_digits::integer;
  ELSE
    SELECT count(*) INTO v_num FROM public.batches b2
    WHERE b2.program_id IS NOT DISTINCT FROM v_e.program_id
      AND (b2.created_at, b2.id) <= (v_e.batch_created_at, v_e.batch_id);
  END IF;

  INSERT INTO public.certificates (id, enrollment_id, certificate_number, verification_code, pdf_url, issued_at, status)
  VALUES (v_id, p_enrollment_id, public.generate_certificate_number(v_code, v_num), gen_random_uuid()::text,
          v_e.batch_id::text || '/' || v_id::text || '.pdf', now(), 'valid')
  RETURNING * INTO v_c;

  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
  VALUES (auth.uid(), 'certificate_issue', 'certificate', v_c.id, NULL,
          jsonb_build_object('enrollment_id', p_enrollment_id, 'certificate_number', v_c.certificate_number,
                             'student_name', v_e.full_name, 'batch_id', v_e.batch_id));

  RETURN jsonb_build_object('created', true, 'certificate_id', v_c.id, 'certificate_number', v_c.certificate_number,
    'verification_code', v_c.verification_code, 'pdf_path', v_c.pdf_url, 'status', v_c.status,
    'student_name', v_e.full_name, 'program_name', v_e.program_name, 'batch_name', v_e.batch_name,
    'batch_id', v_e.batch_id, 'issued_at', v_c.issued_at);
END $fn$;

CREATE OR REPLACE FUNCTION public.admin_revoke_certificate(p_certificate_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_c public.certificates%ROWTYPE; v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF NOT public.app_is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang dapat mencabut sertifikat' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Alasan pencabutan wajib diisi (3-500 karakter)' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_c FROM public.certificates WHERE id = p_certificate_id FOR UPDATE;
  IF v_c.id IS NULL THEN
    RAISE EXCEPTION 'Sertifikat tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  IF v_c.status <> 'valid' THEN
    RAISE EXCEPTION 'Sertifikat sudah berstatus %', v_c.status USING ERRCODE = '23514';
  END IF;

  UPDATE public.certificates
     SET status = 'revoked', revoked_reason = v_reason, revoked_by = auth.uid(), revoked_at = now()
   WHERE id = p_certificate_id;

  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
  VALUES (auth.uid(), 'certificate_revoke', 'certificate', p_certificate_id,
          jsonb_build_object('status', v_c.status, 'certificate_number', v_c.certificate_number),
          jsonb_build_object('status', 'revoked', 'revoked_reason', v_reason));

  RETURN jsonb_build_object('certificate_id', p_certificate_id, 'status', 'revoked',
                            'certificate_number', v_c.certificate_number);
END $fn$;

-- 7. Hak akses -----------------------------------------------------------------------
-- Fungsi internal: hanya dipanggil trigger/RPC. RPC admin: authenticated (cek app_is_admin di dalam).
REVOKE ALL ON FUNCTION public.app_grade_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_compute_enrollment_grade(uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_recalc_final_grades(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_app_final_grade_recalc() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_enrollments_pass_rule() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_certificate_number(character varying, integer) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_batch_grade_report(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_finalize_batch_graduation(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_issue_certificate(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_revoke_certificate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_batch_grade_report(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_finalize_batch_graduation(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_issue_certificate(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_certificate(uuid, text) TO authenticated;

DO $grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.app_grade_settings() TO service_role;
    GRANT EXECUTE ON FUNCTION public.app_compute_enrollment_grade(uuid, uuid, numeric) TO service_role;
    GRANT EXECUTE ON FUNCTION public.app_recalc_final_grades(uuid, uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.generate_certificate_number(character varying, integer) TO service_role;
  END IF;
END $grants$;

-- Tabel certificates: browser hanya boleh membaca (policy certificates_select tetap).
-- Tulis hanya lewat admin_issue_certificate / admin_revoke_certificate atau service role.
DROP POLICY IF EXISTS certificates_admin_write ON public.certificates;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.certificates FROM anon, authenticated;

-- Isi awal nilai akhir untuk data yang sudah ada (hanya baris yang bisa dihitung dan berubah).
DO $bf$
DECLARE b record;
BEGIN
  FOR b IN SELECT id FROM public.batches LOOP
    PERFORM public.app_recalc_final_grades(b.id, NULL);
  END LOOP;
END $bf$;

-- 8. Pemeriksaan akhir --------------------------------------------------------------
DO $post$
BEGIN
  IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN (
        'trg_quiz_attempts_recalc_final_grade', 'trg_manual_grades_recalc_final_grade',
        'trg_enrollments_recalc_final_grade', 'trg_quizzes_recalc_final_grade', 'trg_tasks_recalc_final_grade',
        'trg_batches_recalc_final_grade', 'trg_global_settings_recalc_final_grade', 'trg_enrollments_pass_rule')) <> 8 THEN
    RAISE EXCEPTION 'trigger nilai akhir/kelulusan tidak lengkap';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates' AND cmd <> 'SELECT') THEN
    RAISE EXCEPTION 'certificates masih punya policy tulis';
  END IF;
  IF has_table_privilege('authenticated', 'public.certificates', 'INSERT')
     OR has_table_privilege('authenticated', 'public.certificates', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.certificates', 'DELETE')
     OR has_table_privilege('anon', 'public.certificates', 'INSERT') THEN
    RAISE EXCEPTION 'certificates masih bisa ditulis langsung oleh anon/authenticated';
  END IF;
  IF has_function_privilege('authenticated', 'public.generate_certificate_number(character varying,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.generate_certificate_number(character varying,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_recalc_final_grades(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'fungsi internal nilai/sertifikat tidak boleh dipanggil langsung oleh user';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.admin_issue_certificate(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'admin_issue_certificate belum bisa dipanggil';
  END IF;
END $post$;
