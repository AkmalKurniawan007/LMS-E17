-- =============================================================================
-- 20261126100000_lms_security_hardening.sql
-- Satu migrasi bersih untuk menutup celah RLS/Storage LMS terhadap skema PRODUKSI
-- saat ini (dicek 26 Nov 2026). Menggantikan draf 20261126100000_regular_quiz_server_grading.sql.
--
-- Kenapa bukan paket 20261019000004..000012: paket itu dikunci ke snapshot Oktober
-- (PRECHECK menolak bila kolom enrollments.tier sudah ada, jumlah kolom berbeda, dsb.),
-- sehingga pasti gagal di produksi sekarang. Isi pentingnya (RPC chat, consent portofolio,
-- set_enrollment_tier, helper mentor) dipindahkan ke sini dalam bentuk idempoten.
--
-- Prinsip:
--   * admin  : akses penuh lewat app_is_admin().
--   * mentor : hanya batch yang ditugaskan (batch_mentors + users.role = 'mentor').
--   * siswa  : hanya baris miliknya dan batch tempat ia terdaftar.
--   * Penulisan nilai/kunci jawaban/audit dilakukan server (service role), bukan browser.
-- Belum diterapkan ke database mana pun. Jalankan di staging dulu.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Skema BNSP (dipakai bnsp-actions.ts & bnsp.server.ts, belum ada di produksi)
-- -----------------------------------------------------------------------------
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS is_bnsp boolean NOT NULL DEFAULT false;
ALTER TABLE public.tasks   ADD COLUMN IF NOT EXISTS is_bnsp boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.bnsp_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id) ON DELETE CASCADE,
  theory_status text NOT NULL DEFAULT 'not_started'
    CHECK (theory_status IN ('not_started', 'in_progress', 'passed', 'failed')),
  theory_score numeric(5,2),
  theory_passed_at timestamptz,
  portfolio_status text NOT NULL DEFAULT 'not_started'
    CHECK (portfolio_status IN ('not_started', 'uploaded', 'under_review', 'revision_needed', 'accepted')),
  portfolio_uploaded_at timestamptz,
  assessor_status text NOT NULL DEFAULT 'pending'
    CHECK (assessor_status IN ('pending', 'kompeten', 'belum_kompeten')),
  assessor_notes text,
  assessed_at timestamptz,
  assessed_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bnsp_progress_enrollment_unique UNIQUE (enrollment_id)
);
ALTER TABLE public.bnsp_progress ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.bnsp_progress_set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_update_bnsp_progress_updated_at ON public.bnsp_progress;
CREATE TRIGGER trg_update_bnsp_progress_updated_at
  BEFORE UPDATE ON public.bnsp_progress
  FOR EACH ROW EXECUTE FUNCTION public.bnsp_progress_set_updated_at();

-- -----------------------------------------------------------------------------
-- 1. Helper otorisasi (SECURITY DEFINER agar policy tidak rekursif lewat RLS)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.batch_mentors bm
    JOIN public.users u ON u.id = bm.mentor_id
    WHERE bm.batch_id = p_batch_id AND bm.mentor_id = auth.uid() AND u.role = 'mentor'
  );
$$;

-- Siswa aktif pada batch (dipakai untuk aksi tulis: kumpul tugas, presensi, progres).
CREATE OR REPLACE FUNCTION public.app_is_active_student(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'aktif'
  );
$$;

-- Admin atau mentor yang ditugaskan pada batch.
CREATE OR REPLACE FUNCTION public.app_can_manage_batch(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_batch_id IS NOT NULL AND (public.app_is_admin() OR public.app_is_assigned_mentor(p_batch_id));
$$;

-- Boleh melihat isi batch: pengelola, atau siswa berstatus aktif/lulus di batch itu.
CREATE OR REPLACE FUNCTION public.app_can_view_batch(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_batch_id IS NOT NULL AND (
    public.app_can_manage_batch(p_batch_id)
    OR EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status IN ('aktif', 'lulus')
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.app_session_batch_id(p_session_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.sessions s WHERE s.id = p_session_id;
$$;
CREATE OR REPLACE FUNCTION public.app_task_batch_id(p_task_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.tasks t JOIN public.sessions s ON s.id = t.session_id WHERE t.id = p_task_id;
$$;
CREATE OR REPLACE FUNCTION public.app_quiz_batch_id(p_quiz_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.quizzes q JOIN public.sessions s ON s.id = q.session_id WHERE q.id = p_quiz_id;
$$;
CREATE OR REPLACE FUNCTION public.app_material_batch_id(p_material_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.materials m JOIN public.sessions s ON s.id = m.session_id WHERE m.id = p_material_id;
$$;
CREATE OR REPLACE FUNCTION public.app_enrollment_batch_id(p_enrollment_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.batch_id FROM public.enrollments e WHERE e.id = p_enrollment_id;
$$;
CREATE OR REPLACE FUNCTION public.app_owns_enrollment(p_enrollment_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.enrollments e WHERE e.id = p_enrollment_id AND e.user_id = auth.uid()
  );
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'app_is_assigned_mentor(uuid)', 'app_is_active_student(uuid)', 'app_can_manage_batch(uuid)',
    'app_can_view_batch(uuid)', 'app_session_batch_id(uuid)', 'app_task_batch_id(uuid)',
    'app_quiz_batch_id(uuid)', 'app_material_batch_id(uuid)', 'app_enrollment_batch_id(uuid)',
    'app_owns_enrollment(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Bersihkan SEMUA policy lama pada tabel akademik (termasuk "Allow ... app_is_lms_member()")
-- -----------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN (
      'enrollments', 'certificates', 'attendances', 'attendance_tokens', 'manual_grades',
      'task_submissions', 'material_progress', 'sessions', 'materials', 'tasks', 'quizzes',
      'quiz_questions', 'quiz_attempts', 'session_unlocks', 'batches', 'batch_mentors',
      'batch_weight_requests', 'bulk_import_jobs', 'portfolios', 'audit_logs', 'bnsp_progress',
      'programs', 'program_sessions', 'program_materials', 'program_tasks', 'program_quizzes',
      'program_quiz_questions'
    )
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Policy baru per tabel
-- -----------------------------------------------------------------------------
-- batches: lihat bila boleh melihat batch; ubah hanya admin.
CREATE POLICY batches_select ON public.batches FOR SELECT TO authenticated
  USING (public.app_can_view_batch(id));
CREATE POLICY batches_admin_write ON public.batches FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

-- batch_mentors: mentor tidak bisa menugaskan dirinya sendiri.
CREATE POLICY batch_mentors_select ON public.batch_mentors FOR SELECT TO authenticated
  USING (mentor_id = auth.uid() OR public.app_can_view_batch(batch_id));
CREATE POLICY batch_mentors_admin_write ON public.batch_mentors FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

-- enrollments: siswa hanya miliknya; mentor batchnya; mutasi hanya admin.
CREATE POLICY enrollments_select ON public.enrollments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_can_manage_batch(batch_id));
CREATE POLICY enrollments_admin_insert ON public.enrollments FOR INSERT TO authenticated
  WITH CHECK (public.app_is_admin());
CREATE POLICY enrollments_admin_update ON public.enrollments FOR UPDATE TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY enrollments_admin_delete ON public.enrollments FOR DELETE TO authenticated
  USING (public.app_is_admin());

-- sessions / materials / tasks / quizzes: lihat sesuai batch; ubah oleh admin/mentor batch.
CREATE POLICY sessions_select ON public.sessions FOR SELECT TO authenticated
  USING (public.app_can_view_batch(batch_id));
CREATE POLICY sessions_manage ON public.sessions FOR ALL TO authenticated
  USING (public.app_can_manage_batch(batch_id)) WITH CHECK (public.app_can_manage_batch(batch_id));

CREATE POLICY materials_select ON public.materials FOR SELECT TO authenticated
  USING (public.app_can_view_batch(public.app_session_batch_id(session_id)));
CREATE POLICY materials_manage ON public.materials FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY tasks_select ON public.tasks FOR SELECT TO authenticated
  USING (public.app_can_view_batch(public.app_session_batch_id(session_id)));
CREATE POLICY tasks_manage ON public.tasks FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY quizzes_select ON public.quizzes FOR SELECT TO authenticated
  USING (public.app_can_view_batch(public.app_session_batch_id(session_id)));
CREATE POLICY quizzes_manage ON public.quizzes FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

-- quiz_questions: memuat correct_answer -> siswa TIDAK punya policy SELECT sama sekali.
-- Siswa memuat soal lewat server action (getRegularQuizQuestions / getBnspQuizQuestions).
CREATE POLICY quiz_questions_manage ON public.quiz_questions FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)));

-- quiz_attempts: siswa baca miliknya; tulis hanya server (service role) atau admin.
CREATE POLICY quiz_attempts_select ON public.quiz_attempts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)));
CREATE POLICY quiz_attempts_admin_write ON public.quiz_attempts FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
-- Dua submit bersamaan tidak boleh memakai nomor percobaan yang sama (menjaga max_retries).
CREATE UNIQUE INDEX IF NOT EXISTS quiz_attempts_quiz_user_attempt_key
  ON public.quiz_attempts (quiz_id, user_id, attempt_number);

-- attendances: siswa aktif hanya boleh presensi daring untuk dirinya sendiri.
CREATE POLICY attendances_select ON public.attendances FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_can_manage_batch(public.app_session_batch_id(session_id)));
CREATE POLICY attendances_self_checkin ON public.attendances FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid() AND source = 'roll_call_online'
    AND public.app_is_active_student(public.app_session_batch_id(session_id))
  );
CREATE POLICY attendances_manage ON public.attendances FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY attendance_tokens_manage ON public.attendance_tokens FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY session_unlocks_select ON public.session_unlocks FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.app_can_manage_batch(public.app_session_batch_id(session_id)));
CREATE POLICY session_unlocks_manage ON public.session_unlocks FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

-- task_submissions: siswa aktif mengumpulkan untuk dirinya; nilai/feedback oleh admin/mentor batch.
CREATE POLICY task_submissions_select ON public.task_submissions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_can_manage_batch(public.app_task_batch_id(task_id)));
CREATE POLICY task_submissions_insert_own ON public.task_submissions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.app_is_active_student(public.app_task_batch_id(task_id)));
CREATE POLICY task_submissions_manage ON public.task_submissions FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_task_batch_id(task_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_task_batch_id(task_id)));

-- manual_grades: siswa baca nilai miliknya; tulis oleh admin/mentor batch.
CREATE POLICY manual_grades_select ON public.manual_grades FOR SELECT TO authenticated
  USING (public.app_owns_enrollment(enrollment_id)
         OR public.app_can_manage_batch(public.app_enrollment_batch_id(enrollment_id))
         OR public.app_can_manage_batch(public.app_task_batch_id(
              (SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id))));
CREATE POLICY manual_grades_manage ON public.manual_grades FOR ALL TO authenticated
  USING (public.app_can_manage_batch(COALESCE(
           public.app_enrollment_batch_id(enrollment_id),
           public.app_task_batch_id((SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id)))))
  WITH CHECK (public.app_can_manage_batch(COALESCE(
           public.app_enrollment_batch_id(enrollment_id),
           public.app_task_batch_id((SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id)))));

-- material_progress: siswa aktif mencatat progresnya sendiri.
CREATE POLICY material_progress_select ON public.material_progress FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_can_manage_batch(public.app_material_batch_id(material_id)));
CREATE POLICY material_progress_insert_own ON public.material_progress FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.app_is_active_student(public.app_material_batch_id(material_id)));
CREATE POLICY material_progress_update_own ON public.material_progress FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND public.app_is_active_student(public.app_material_batch_id(material_id)));
CREATE POLICY material_progress_admin_delete ON public.material_progress FOR DELETE TO authenticated
  USING (public.app_is_admin());

-- certificates: pemilik & pengelola batch boleh baca; mutasi hanya admin.
CREATE POLICY certificates_select ON public.certificates FOR SELECT TO authenticated
  USING (public.app_owns_enrollment(enrollment_id)
         OR public.app_can_manage_batch(public.app_enrollment_batch_id(enrollment_id)));
CREATE POLICY certificates_admin_write ON public.certificates FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

CREATE POLICY batch_weight_requests_select ON public.batch_weight_requests FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(batch_id));
CREATE POLICY batch_weight_requests_insert ON public.batch_weight_requests FOR INSERT TO authenticated
  WITH CHECK (requested_by = auth.uid() AND public.app_can_manage_batch(batch_id));
CREATE POLICY batch_weight_requests_admin_write ON public.batch_weight_requests FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

CREATE POLICY bulk_import_jobs_admin ON public.bulk_import_jobs FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

CREATE POLICY portfolios_select ON public.portfolios FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR is_public IS TRUE OR public.app_my_role() IN ('admin', 'mentor'));
CREATE POLICY portfolios_owner_write ON public.portfolios FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.app_is_admin())
  WITH CHECK (user_id = auth.uid() OR public.app_is_admin());

CREATE POLICY bnsp_progress_select ON public.bnsp_progress FOR SELECT TO authenticated
  USING (public.app_owns_enrollment(enrollment_id)
         OR public.app_can_manage_batch(public.app_enrollment_batch_id(enrollment_id)));
CREATE POLICY bnsp_progress_admin_write ON public.bnsp_progress FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

-- Kurikulum master: dibaca anggota LMS, diubah admin. Bank soal master memuat kunci -> staf saja.
CREATE POLICY programs_select ON public.programs FOR SELECT TO authenticated USING (public.app_is_lms_member());
CREATE POLICY programs_admin_write ON public.programs FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY program_sessions_select ON public.program_sessions FOR SELECT TO authenticated USING (public.app_is_lms_member());
CREATE POLICY program_sessions_admin_write ON public.program_sessions FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY program_materials_select ON public.program_materials FOR SELECT TO authenticated USING (public.app_is_lms_member());
CREATE POLICY program_materials_admin_write ON public.program_materials FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY program_tasks_select ON public.program_tasks FOR SELECT TO authenticated USING (public.app_is_lms_member());
CREATE POLICY program_tasks_admin_write ON public.program_tasks FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY program_quizzes_select ON public.program_quizzes FOR SELECT TO authenticated USING (public.app_is_lms_member());
CREATE POLICY program_quizzes_admin_write ON public.program_quizzes FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY program_quiz_questions_staff_select ON public.program_quiz_questions FOR SELECT TO authenticated
  USING (public.app_my_role() IN ('admin', 'mentor'));
CREATE POLICY program_quiz_questions_admin_write ON public.program_quiz_questions FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

-- -----------------------------------------------------------------------------
-- 4. audit_logs: ditulis server (service role) atau fungsi SECURITY DEFINER; dibaca admin.
-- -----------------------------------------------------------------------------
ALTER TABLE public.audit_logs ALTER COLUMN entity_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON public.audit_logs (created_at DESC);
CREATE POLICY audit_logs_admin_select ON public.audit_logs FOR SELECT TO authenticated
  USING (public.app_is_admin());
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. checkout_orders: pembeli hanya membaca pesanannya. Semua penulisan pembeli
--    (buat pesanan, unggah bukti, batal) sudah lewat server action dengan service role,
--    jadi browser tidak bisa lagi mengubah amount/program_id/tier_type, termasuk saat pending.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS orders_user_insert ON public.checkout_orders;
DROP POLICY IF EXISTS orders_user_update_pending ON public.checkout_orders;

-- -----------------------------------------------------------------------------
-- 6. Tabel cadangan yang tidak dipakai kode mana pun
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS public._bak_users_policies_20260930;

-- -----------------------------------------------------------------------------
-- 7. set_enrollment_tier (dipanggil admin/batches/tier-actions.ts)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_old_tier text;
  v_batch_id uuid;
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya admin yang boleh menetapkan tier enrollment' USING ERRCODE = '42501';
  END IF;
  IF p_tier IS NULL OR p_tier NOT IN ('expert', 'complete', 'bootcamp') THEN
    RAISE EXCEPTION 'Tier enrollment tidak valid' USING ERRCODE = '22023';
  END IF;
  SELECT tier, batch_id INTO v_old_tier, v_batch_id
  FROM public.enrollments WHERE id = p_enrollment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  IF v_old_tier IS NOT DISTINCT FROM p_tier THEN
    RETURN jsonb_build_object('enrollment_id', p_enrollment_id, 'batch_id', v_batch_id,
      'old_tier', v_old_tier, 'new_tier', p_tier, 'changed', false);
  END IF;
  UPDATE public.enrollments SET tier = p_tier WHERE id = p_enrollment_id;
  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
  VALUES (v_actor, 'tier_change', 'enrollment', p_enrollment_id,
    jsonb_build_object('tier', v_old_tier), jsonb_build_object('tier', p_tier, 'role', 'admin'));
  RETURN jsonb_build_object('enrollment_id', p_enrollment_id, 'batch_id', v_batch_id,
    'old_tier', v_old_tier, 'new_tier', p_tier, 'changed', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_enrollment_tier(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_enrollment_tier(uuid, text) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8. Chat kelas & DM (dari 000009/000010): ruang hanya dibuat lewat RPC,
--    akses baca/tulis dicek app_can_access_chat_room.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_type public.chat_room_type;
  v_batch uuid;
  v_count integer;
  v_other uuid;
  v_status_ok text[];
BEGIN
  IF v_caller IS NULL OR p_room_id IS NULL OR p_for_write IS NULL THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.chat_participants WHERE room_id = p_room_id AND user_id = v_caller) THEN
    RETURN false;
  END IF;
  SELECT type, batch_id INTO v_type, v_batch FROM public.chat_rooms WHERE id = p_room_id;
  IF v_type IS NULL THEN
    RETURN false;
  END IF;
  -- Tulis butuh enrollment aktif; baca boleh riwayat (status apa pun) selama tier kelas sah.
  v_status_ok := CASE WHEN p_for_write THEN ARRAY['aktif'] ELSE NULL END;

  IF v_type = 'direct' THEN
    SELECT count(DISTINCT user_id) INTO v_count FROM public.chat_participants WHERE room_id = p_room_id;
    IF v_count <> 2 THEN RETURN false; END IF;
    SELECT user_id INTO v_other FROM public.chat_participants
    WHERE room_id = p_room_id AND user_id <> v_caller LIMIT 1;
    IF v_other IS NULL THEN RETURN false; END IF;

    RETURN EXISTS (  -- sesama siswa di batch yang sama
      SELECT 1 FROM public.enrollments e1
      JOIN public.enrollments e2 ON e2.batch_id = e1.batch_id
      WHERE e1.user_id = v_caller AND e2.user_id = v_other
        AND e1.tier IN ('expert', 'complete', 'bootcamp') AND e2.tier IN ('expert', 'complete', 'bootcamp')
        AND (v_status_ok IS NULL OR (e1.status::text = ANY (v_status_ok) AND e2.status::text = ANY (v_status_ok)))
    ) OR EXISTS (  -- siswa -> mentor batchnya
      SELECT 1 FROM public.enrollments e
      JOIN public.batch_mentors bm ON bm.batch_id = e.batch_id
      JOIN public.users mu ON mu.id = bm.mentor_id
      WHERE e.user_id = v_caller AND bm.mentor_id = v_other AND mu.role = 'mentor'
        AND e.tier IN ('expert', 'complete', 'bootcamp')
        AND (v_status_ok IS NULL OR e.status::text = ANY (v_status_ok))
    ) OR EXISTS (  -- mentor -> siswa batchnya
      SELECT 1 FROM public.batch_mentors bm
      JOIN public.users mu ON mu.id = bm.mentor_id
      JOIN public.enrollments e ON e.batch_id = bm.batch_id
      WHERE bm.mentor_id = v_caller AND mu.role = 'mentor' AND e.user_id = v_other
        AND e.tier IN ('expert', 'complete', 'bootcamp')
        AND (v_status_ok IS NULL OR e.status::text = ANY (v_status_ok))
    );
  ELSIF v_type = 'group' THEN
    IF v_batch IS NULL THEN RETURN false; END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.enrollments
      WHERE user_id = v_caller AND batch_id = v_batch AND tier IN ('expert', 'complete', 'bootcamp')
        AND (v_status_ok IS NULL OR status::text = ANY (v_status_ok))
    ) OR EXISTS (
      SELECT 1 FROM public.batch_mentors bm JOIN public.users mu ON mu.id = bm.mentor_id
      WHERE bm.batch_id = v_batch AND bm.mentor_id = v_caller AND mu.role = 'mentor'
    );
  END IF;
  RETURN false;
END;
$function$;
REVOKE ALL ON FUNCTION public.app_can_access_chat_room(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_can_access_chat_room(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_or_create_direct_chat_room(p_counterpart_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_room uuid;
  v_ok boolean;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: pemanggil tidak terautentikasi' USING ERRCODE = '42501';
  END IF;
  IF p_counterpart_id IS NULL OR p_counterpart_id = v_caller THEN
    RAISE EXCEPTION 'Target chat tidak valid' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_caller)
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_counterpart_id) THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  -- Serialisasi pembuatan ruang untuk pasangan yang sama.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(LEAST(v_caller, p_counterpart_id)::text),
    pg_catalog.hashtext(GREATEST(v_caller, p_counterpart_id)::text));

  SELECT EXISTS (
    SELECT 1 FROM public.enrollments e1 JOIN public.enrollments e2 ON e2.batch_id = e1.batch_id
    WHERE e1.user_id = v_caller AND e1.status = 'aktif' AND e1.tier IN ('expert', 'complete', 'bootcamp')
      AND e2.user_id = p_counterpart_id AND e2.status = 'aktif' AND e2.tier IN ('expert', 'complete', 'bootcamp')
  ) OR EXISTS (
    SELECT 1 FROM public.enrollments e
    JOIN public.batch_mentors bm ON bm.batch_id = e.batch_id JOIN public.users mu ON mu.id = bm.mentor_id
    WHERE e.user_id = v_caller AND e.status = 'aktif' AND e.tier IN ('expert', 'complete', 'bootcamp')
      AND bm.mentor_id = p_counterpart_id AND mu.role = 'mentor'
  ) OR EXISTS (
    SELECT 1 FROM public.batch_mentors bm
    JOIN public.users mu ON mu.id = bm.mentor_id JOIN public.enrollments e ON e.batch_id = bm.batch_id
    WHERE bm.mentor_id = v_caller AND mu.role = 'mentor'
      AND e.user_id = p_counterpart_id AND e.status = 'aktif' AND e.tier IN ('expert', 'complete', 'bootcamp')
  ) INTO v_ok;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'Akses ditolak: pengguna tidak memenuhi syarat kontak kelas' USING ERRCODE = '42501';
  END IF;

  SELECT cp.room_id INTO v_room
  FROM public.chat_participants cp JOIN public.chat_rooms cr ON cr.id = cp.room_id
  WHERE cr.type = 'direct'
  GROUP BY cp.room_id
  HAVING count(*) = 2 AND bool_and(cp.user_id IN (v_caller, p_counterpart_id))
  ORDER BY min(cr.created_at), cp.room_id
  LIMIT 1;
  IF v_room IS NOT NULL THEN
    RETURN v_room;
  END IF;

  v_room := pg_catalog.gen_random_uuid();
  INSERT INTO public.chat_rooms (id, type, name, batch_id, created_at)
  VALUES (v_room, 'direct', NULL, NULL, pg_catalog.now());
  INSERT INTO public.chat_participants (room_id, user_id, joined_at, last_read_at)
  VALUES (v_room, v_caller, pg_catalog.now(), pg_catalog.now()),
         (v_room, p_counterpart_id, pg_catalog.now(), pg_catalog.now());
  RETURN v_room;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_or_create_direct_chat_room(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_chat_room(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.guard_chat_participant_immutable_identity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF NEW.room_id IS DISTINCT FROM OLD.room_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at THEN
    RAISE EXCEPTION 'Kolom identitas chat_participants tidak boleh diubah' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_chat_participant_immutable_identity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_chat_participant_immutable_identity_trg ON public.chat_participants;
CREATE TRIGGER guard_chat_participant_immutable_identity_trg
  BEFORE UPDATE ON public.chat_participants
  FOR EACH ROW EXECUTE FUNCTION public.guard_chat_participant_immutable_identity();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies
           WHERE schemaname = 'public' AND tablename IN ('chat_rooms', 'chat_participants', 'messages')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;
CREATE POLICY chat_rooms_select ON public.chat_rooms FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(id, false));
CREATE POLICY chat_participants_select ON public.chat_participants FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(room_id, false));
CREATE POLICY chat_participants_update_own_last_read ON public.chat_participants FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false))
  WITH CHECK (user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false));
CREATE POLICY messages_select ON public.messages FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(room_id, false));
CREATE POLICY messages_insert ON public.messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid() AND public.app_can_access_chat_room(room_id, true)
              AND char_length(content) BETWEEN 1 AND 10000 AND btrim(content) <> '');

REVOKE ALL ON TABLE public.chat_rooms, public.chat_participants, public.messages FROM anon, authenticated;
GRANT SELECT ON TABLE public.chat_rooms, public.chat_participants, public.messages TO authenticated;
GRANT UPDATE (last_read_at) ON TABLE public.chat_participants TO authenticated;
GRANT INSERT (room_id, sender_id, content) ON TABLE public.messages TO authenticated;
GRANT ALL ON TABLE public.chat_rooms, public.chat_participants, public.messages TO service_role;

-- -----------------------------------------------------------------------------
-- 9. Consent publikasi portofolio (dari 000012)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portfolio_publication_consents (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  owner_opt_in boolean NOT NULL DEFAULT false,
  consented_at timestamptz,
  withdrawn_at timestamptz,
  consent_version text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portfolio_publication_consents_state_check CHECK (COALESCE(
    (owner_opt_in = true AND consented_at IS NOT NULL AND consent_version = 'portfolio-public-v1' AND withdrawn_at IS NULL)
    OR (owner_opt_in = false AND (
         (consented_at IS NULL AND consent_version IS NULL)
         OR (consented_at IS NOT NULL AND consent_version = 'portfolio-public-v1' AND withdrawn_at IS NOT NULL))),
    false))
);
ALTER TABLE public.portfolio_publication_consents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS portfolio_publication_consents_select ON public.portfolio_publication_consents;
CREATE POLICY portfolio_publication_consents_select ON public.portfolio_publication_consents
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.app_is_admin());
REVOKE ALL ON TABLE public.portfolio_publication_consents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.portfolio_publication_consents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.portfolio_publication_consents TO service_role;

-- Status moderasi users.portfolio_status hanya boleh diubah admin/server.
CREATE OR REPLACE FUNCTION public.guard_users_portfolio_moderation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_role text := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
BEGIN
  IF v_role IN ('postgres', 'service_role', 'supabase_admin', 'supabase_auth_admin')
     OR (auth.uid() IS NOT NULL AND COALESCE(public.app_is_admin(), false)) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.portfolio_status IS NOT TRUE THEN
    RAISE EXCEPTION 'Akses ditolak: Status moderasi portofolio hanya boleh diatur oleh admin' USING ERRCODE = '42501';
  ELSIF TG_OP = 'UPDATE' AND NEW.portfolio_status IS DISTINCT FROM OLD.portfolio_status THEN
    RAISE EXCEPTION 'Akses ditolak: Perubahan status moderasi portofolio hanya boleh dilakukan oleh admin' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_users_portfolio_moderation() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_users_portfolio_moderation_trg ON public.users;
CREATE TRIGGER guard_users_portfolio_moderation_trg
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_users_portfolio_moderation();

CREATE OR REPLACE FUNCTION public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_status boolean;
  v_consent record;
  v_now timestamptz := now();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: Autentikasi diperlukan' USING ERRCODE = '42501';
  END IF;
  IF p_owner_opt_in IS NULL THEN
    RAISE EXCEPTION 'Parameter opt-in tidak valid' USING ERRCODE = '22023';
  END IF;
  SELECT portfolio_status INTO v_status FROM public.users WHERE id = v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  -- Opt-in butuh status moderasi aktif; penarikan selalu boleh.
  IF p_owner_opt_in AND v_status IS NOT TRUE THEN
    RAISE EXCEPTION 'Akses ditolak: Portofolio sedang ditangguhkan oleh admin' USING ERRCODE = '42501';
  END IF;
  SELECT owner_opt_in, withdrawn_at, consent_version INTO v_consent
  FROM public.portfolio_publication_consents WHERE user_id = v_actor FOR UPDATE;

  IF NOT FOUND THEN
    IF NOT p_owner_opt_in THEN
      RETURN jsonb_build_object('user_id', v_actor, 'owner_opt_in', false, 'changed', false);
    END IF;
    INSERT INTO public.portfolio_publication_consents (user_id, owner_opt_in, consented_at, withdrawn_at, consent_version, updated_at)
    VALUES (v_actor, true, v_now, NULL, 'portfolio-public-v1', v_now);
    RETURN jsonb_build_object('user_id', v_actor, 'owner_opt_in', true, 'changed', true);
  END IF;

  IF p_owner_opt_in THEN
    IF v_consent.owner_opt_in AND v_consent.withdrawn_at IS NULL AND v_consent.consent_version = 'portfolio-public-v1' THEN
      RETURN jsonb_build_object('user_id', v_actor, 'owner_opt_in', true, 'changed', false);
    END IF;
    UPDATE public.portfolio_publication_consents
    SET owner_opt_in = true, consented_at = v_now, withdrawn_at = NULL,
        consent_version = 'portfolio-public-v1', updated_at = v_now
    WHERE user_id = v_actor;
    RETURN jsonb_build_object('user_id', v_actor, 'owner_opt_in', true, 'changed', true);
  END IF;

  IF NOT v_consent.owner_opt_in THEN
    RETURN jsonb_build_object('user_id', v_actor, 'owner_opt_in', false, 'changed', false);
  END IF;
  UPDATE public.portfolio_publication_consents
  SET owner_opt_in = false, withdrawn_at = v_now, updated_at = v_now
  WHERE user_id = v_actor;
  RETURN jsonb_build_object('user_id', v_actor, 'owner_opt_in', false, 'changed', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_my_portfolio_publication_opt_in(boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_portfolio_publication_opt_in(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_portfolio_publication_suspension(p_user_id uuid, p_suspended boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_old boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya admin yang boleh mengatur penangguhan portofolio' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_suspended IS NULL THEN
    RAISE EXCEPTION 'Parameter tidak valid' USING ERRCODE = '22023';
  END IF;
  SELECT portfolio_status INTO v_old FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  IF v_old IS NOT DISTINCT FROM (NOT p_suspended) THEN
    RETURN jsonb_build_object('user_id', p_user_id, 'suspended', p_suspended, 'changed', false);
  END IF;
  UPDATE public.users SET portfolio_status = NOT p_suspended WHERE id = p_user_id;
  RETURN jsonb_build_object('user_id', p_user_id, 'suspended', p_suspended, 'changed', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_portfolio_publication_suspension(uuid, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_portfolio_publication_suspension(uuid, boolean) TO authenticated;

-- -----------------------------------------------------------------------------
-- 10. Storage privat: task-submissions, certificates, materials
--     Berkas dibuka lewat signed URL yang dibuat server setelah cek hak akses.
-- -----------------------------------------------------------------------------
UPDATE storage.buckets SET public = false WHERE id IN ('task-submissions', 'certificates', 'materials');

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies
           WHERE schemaname = 'storage' AND tablename = 'objects' AND (
             policyname ~ '(task-submissions|materials|certificates)$'
             OR policyname LIKE 'e17_%')
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END $$;

-- task-submissions: siswa unggah ke folder "<auth.uid()>/..."; baca/ubah/hapus foldernya sendiri.
CREATE POLICY e17_task_submissions_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'task-submissions' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY e17_task_submissions_select_own ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'task-submissions' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.app_is_admin()));
CREATE POLICY e17_task_submissions_update_own ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'task-submissions' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.app_is_admin()))
  WITH CHECK (bucket_id = 'task-submissions' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.app_is_admin()));
CREATE POLICY e17_task_submissions_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'task-submissions' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.app_is_admin()));

-- materials: hanya staf (admin/mentor) yang mengelola; siswa lewat signed URL server.
CREATE POLICY e17_materials_staff ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'materials' AND public.app_my_role() IN ('admin', 'mentor'))
  WITH CHECK (bucket_id = 'materials' AND public.app_my_role() IN ('admin', 'mentor'));

-- certificates: hanya admin; pemilik & verifikasi publik lewat signed URL server.
CREATE POLICY e17_certificates_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'certificates' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'certificates' AND public.app_is_admin());

COMMIT;
