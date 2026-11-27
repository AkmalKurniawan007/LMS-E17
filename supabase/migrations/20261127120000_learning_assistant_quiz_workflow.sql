-- =============================================================================
-- Fase 3 Langkah 6 — Alur draf kuis Asisten Pembelajaran (human-in-the-loop)
-- Prasyarat: 20261127100000_assistant_rag_foundation (tabel draf, run, sumber, trigger).
--
-- Isi:
--   1. app_assistant_quiz_payload_problem(): validasi isi draf kuis (judul, opsi A–D,
--      kunci, pembahasan, rujukan sumber yang HARUS milik run draf itu). Internal.
--   2. app_assistant_lock_quiz_draft(): peran pemanggil dari auth.uid() (admin, atau
--      mentor yang ditugaskan di batch sesi draf) + kunci baris draf FOR UPDATE. Internal.
--   3. RPC yang dipanggil server dengan sesi pengguna (bukan service role):
--        assistant_update_quiz_draft  — sunting isi; trigger menaikkan revisi dan
--                                       mengosongkan persetujuan (kembali needs_review)
--        assistant_review_quiz_draft  — setujui / tolak revisi tertentu
--        assistant_publish_quiz_draft — terbit atomik & idempoten ke quizzes,
--                                       quiz_questions, quiz_question_sources
--      Semuanya memakai kunci optimistis p_expected_revision dan mencatat audit_logs.
--
-- Kode galat (dipetakan di src/lib/assistant/learning-assistant.server.ts):
--   42501 ditolak · P0002 draf tidak ada · P0409 revisi sudah berubah
--   22023 isi draf tidak valid · 23514 status/sumber tidak memenuhi syarat
--
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

DO $prasyarat$
BEGIN
  IF to_regclass('public.assistant_quiz_drafts') IS NULL
     OR to_regclass('public.quiz_question_sources') IS NULL
     OR to_regclass('public.audit_logs') IS NULL
     OR to_regprocedure('public.app_assistant_actor_role(uuid)') IS NULL
     OR to_regprocedure('public.app_session_batch_id(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Prasyarat belum ada: jalankan migrasi 20261127100000_assistant_rag_foundation lebih dulu.';
  END IF;
END
$prasyarat$;

-- -----------------------------------------------------------------------------
-- 1. Validasi isi draf kuis. NULL = valid; selain itu pesan galat untuk pengguna.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_assistant_quiz_payload_problem(p_payload jsonb, p_run_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q jsonb;
  o jsonb;
  sid jsonb;
  i integer := 0;
  n integer;
  v_ids text[];
  v_texts text[];
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN 'Isi draf harus berupa objek.';
  END IF;
  IF jsonb_typeof(p_payload -> 'title') IS DISTINCT FROM 'string' THEN
    RETURN 'Judul kuis wajib diisi.';
  END IF;
  IF btrim(p_payload ->> 'title') = '' OR char_length(p_payload ->> 'title') > 200 THEN
    RETURN 'Judul kuis wajib diisi (maksimal 200 karakter).';
  END IF;
  IF p_payload ? 'passing_grade' THEN
    IF jsonb_typeof(p_payload -> 'passing_grade') IS DISTINCT FROM 'number' THEN
      RETURN 'Nilai lulus harus angka 0–100.';
    END IF;
    IF (p_payload ->> 'passing_grade')::numeric NOT BETWEEN 0 AND 100 THEN
      RETURN 'Nilai lulus harus angka 0–100.';
    END IF;
  END IF;
  IF jsonb_typeof(p_payload -> 'questions') IS DISTINCT FROM 'array' THEN
    RETURN 'Daftar soal tidak ditemukan.';
  END IF;
  n := jsonb_array_length(p_payload -> 'questions');
  IF n < 1 OR n > 30 THEN
    RETURN 'Jumlah soal harus 1 sampai 30.';
  END IF;

  FOR q IN SELECT e FROM jsonb_array_elements(p_payload -> 'questions') AS t(e) LOOP
    i := i + 1;
    IF jsonb_typeof(q) IS DISTINCT FROM 'object' THEN
      RETURN format('Soal %s tidak valid.', i);
    END IF;
    IF jsonb_typeof(q -> 'question_text') IS DISTINCT FROM 'string' THEN
      RETURN format('Teks soal %s wajib diisi.', i);
    END IF;
    IF btrim(q ->> 'question_text') = '' OR char_length(q ->> 'question_text') > 2000 THEN
      RETURN format('Teks soal %s wajib diisi (maksimal 2000 karakter).', i);
    END IF;

    IF jsonb_typeof(q -> 'options') IS DISTINCT FROM 'array' THEN
      RETURN format('Soal %s wajib punya opsi A–D.', i);
    END IF;
    IF jsonb_array_length(q -> 'options') <> 4 THEN
      RETURN format('Soal %s wajib punya tepat 4 opsi (A–D).', i);
    END IF;
    FOR o IN SELECT e FROM jsonb_array_elements(q -> 'options') AS t(e) LOOP
      IF jsonb_typeof(o -> 'id') IS DISTINCT FROM 'string' OR jsonb_typeof(o -> 'text') IS DISTINCT FROM 'string' THEN
        RETURN format('Opsi soal %s tidak valid.', i);
      END IF;
      IF btrim(o ->> 'text') = '' OR char_length(o ->> 'text') > 500 THEN
        RETURN format('Teks opsi soal %s wajib diisi (maksimal 500 karakter).', i);
      END IF;
    END LOOP;
    SELECT array_agg(e ->> 'id' ORDER BY ord), array_agg(DISTINCT lower(btrim(e ->> 'text')))
      INTO v_ids, v_texts
    FROM jsonb_array_elements(q -> 'options') WITH ORDINALITY AS t(e, ord);
    IF v_ids IS DISTINCT FROM ARRAY['A', 'B', 'C', 'D'] THEN
      RETURN format('Opsi soal %s harus berlabel A, B, C, D berurutan.', i);
    END IF;
    IF cardinality(v_texts) <> 4 THEN
      RETURN format('Opsi soal %s tidak boleh kembar.', i);
    END IF;

    IF jsonb_typeof(q -> 'correct_answer') IS DISTINCT FROM 'string'
       OR (q ->> 'correct_answer') NOT IN ('A', 'B', 'C', 'D') THEN
      RETURN format('Kunci jawaban soal %s harus A, B, C, atau D.', i);
    END IF;
    IF jsonb_typeof(q -> 'explanation') IS DISTINCT FROM 'string' THEN
      RETURN format('Pembahasan soal %s wajib diisi.', i);
    END IF;
    IF btrim(q ->> 'explanation') = '' OR char_length(q ->> 'explanation') > 2000 THEN
      RETURN format('Pembahasan soal %s wajib diisi (maksimal 2000 karakter).', i);
    END IF;
    IF q ? 'difficulty' AND NOT coalesce((q ->> 'difficulty') IN ('easy', 'medium', 'hard'), false) THEN
      RETURN format('Tingkat kesulitan soal %s tidak dikenal.', i);
    END IF;

    IF jsonb_typeof(q -> 'source_ids') IS DISTINCT FROM 'array' THEN
      RETURN format('Soal %s wajib merujuk sumber materi.', i);
    END IF;
    IF jsonb_array_length(q -> 'source_ids') NOT BETWEEN 1 AND 5 THEN
      RETURN format('Soal %s wajib merujuk 1 sampai 5 sumber.', i);
    END IF;
    FOR sid IN SELECT e FROM jsonb_array_elements(q -> 'source_ids') AS t(e) LOOP
      IF jsonb_typeof(sid) IS DISTINCT FROM 'string'
         OR (sid #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN format('Rujukan sumber soal %s tidak valid.', i);
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.assistant_run_sources s
        WHERE s.run_id = p_run_id AND s.source_id = (sid #>> '{}')::uuid
      ) THEN
        RETURN format('Sumber soal %s bukan bagian dari run draf ini.', i);
      END IF;
    END LOOP;
  END LOOP;

  IF (SELECT count(DISTINCT lower(btrim(e ->> 'question_text')))
      FROM jsonb_array_elements(p_payload -> 'questions') AS t(e)) <> n THEN
    RETURN 'Ada soal yang kembar.';
  END IF;
  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Izin + kunci baris draf. Peran diturunkan dari auth.uid(), bukan parameter.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_assistant_lock_quiz_draft(
  p_draft_id uuid,
  OUT out_actor uuid,
  OUT out_role text,
  OUT out_session uuid
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_batch uuid;
BEGIN
  out_actor := auth.uid();
  out_role := public.app_assistant_actor_role(out_actor);
  IF out_actor IS NULL OR out_role IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: Asisten Pembelajaran hanya untuk admin atau mentor.' USING ERRCODE = '42501';
  END IF;
  IF p_draft_id IS NULL THEN
    RAISE EXCEPTION 'Draf kuis tidak valid.' USING ERRCODE = '22023';
  END IF;

  SELECT r.session_id INTO out_session
  FROM public.assistant_quiz_drafts d
  JOIN public.assistant_generation_runs r ON r.run_id = d.run_id
  WHERE d.draft_id = p_draft_id AND r.assistant_code = 'learning' AND r.purpose = 'quiz'
  FOR UPDATE OF d;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Draf kuis tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  v_batch := public.app_session_batch_id(out_session);
  IF v_batch IS NULL OR (out_role = 'mentor' AND NOT EXISTS (
       SELECT 1 FROM public.batch_mentors bm WHERE bm.batch_id = v_batch AND bm.mentor_id = out_actor)) THEN
    RAISE EXCEPTION 'Akses ditolak: draf ini bukan dari batch yang Anda kelola.' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3a. Sunting draf. Trigger draf menaikkan revisi dan mengosongkan persetujuan.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assistant_update_quiz_draft(
  p_draft_id uuid,
  p_expected_revision integer,
  p_payload jsonb
)
RETURNS TABLE (draft_id uuid, revision integer, status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  a record;
  d public.assistant_quiz_drafts%ROWTYPE;
  v_problem text;
  v_old_revision integer;
BEGIN
  SELECT * INTO a FROM public.app_assistant_lock_quiz_draft(p_draft_id);
  SELECT * INTO d FROM public.assistant_quiz_drafts x WHERE x.draft_id = p_draft_id;

  IF d.status = 'published' THEN
    RAISE EXCEPTION 'Draf yang sudah terbit tidak dapat disunting.' USING ERRCODE = '23514';
  END IF;
  IF p_expected_revision IS DISTINCT FROM d.revision THEN
    RAISE EXCEPTION 'Revisi draf sudah berubah (sekarang revisi %). Muat ulang sebelum menyunting.', d.revision
      USING ERRCODE = 'P0409';
  END IF;
  v_problem := public.app_assistant_quiz_payload_problem(p_payload, d.run_id);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problem USING ERRCODE = '22023';
  END IF;

  IF p_payload IS DISTINCT FROM d.payload_json THEN
    v_old_revision := d.revision;
    UPDATE public.assistant_quiz_drafts x SET payload_json = p_payload
    WHERE x.draft_id = p_draft_id
    RETURNING x.* INTO d;
    INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
    VALUES (a.out_actor, 'assistant_quiz_draft_edited', 'assistant_quiz_draft', p_draft_id,
            jsonb_build_object('revision', v_old_revision),
            jsonb_build_object('revision', d.revision, 'status', d.status, 'role', a.out_role));
  END IF;

  RETURN QUERY SELECT d.draft_id, d.revision, d.status;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3b. Setujui / tolak revisi tertentu.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assistant_review_quiz_draft(
  p_draft_id uuid,
  p_expected_revision integer,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS TABLE (draft_id uuid, revision integer, status text, approved_revision integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  a record;
  d public.assistant_quiz_drafts%ROWTYPE;
  v_problem text;
  v_old_status text;
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Keputusan peninjauan harus approve atau reject.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM public.app_assistant_lock_quiz_draft(p_draft_id);
  SELECT * INTO d FROM public.assistant_quiz_drafts x WHERE x.draft_id = p_draft_id;

  IF d.status = 'published' THEN
    RAISE EXCEPTION 'Draf sudah terbit; peninjauan sudah ditutup.' USING ERRCODE = '23514';
  END IF;
  IF p_expected_revision IS DISTINCT FROM d.revision THEN
    RAISE EXCEPTION 'Revisi draf sudah berubah (sekarang revisi %). Tinjau ulang revisi terbaru.', d.revision
      USING ERRCODE = 'P0409';
  END IF;

  v_old_status := d.status;
  IF p_decision = 'approve' THEN
    IF d.status <> 'approved' THEN
      v_problem := public.app_assistant_quiz_payload_problem(d.payload_json, d.run_id);
      IF v_problem IS NOT NULL THEN
        RAISE EXCEPTION 'Draf belum bisa disetujui: %', v_problem USING ERRCODE = '22023';
      END IF;
      UPDATE public.assistant_quiz_drafts x
      SET status = 'approved', approved_by = a.out_actor, approved_at = now()
      WHERE x.draft_id = p_draft_id
      RETURNING x.* INTO d;
    END IF;
  ELSIF d.status <> 'rejected' THEN
    UPDATE public.assistant_quiz_drafts x SET status = 'rejected'
    WHERE x.draft_id = p_draft_id
    RETURNING x.* INTO d;
  END IF;

  IF d.status IS DISTINCT FROM v_old_status THEN
    INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
    VALUES (a.out_actor,
            CASE WHEN p_decision = 'approve' THEN 'assistant_quiz_draft_approved' ELSE 'assistant_quiz_draft_rejected' END,
            'assistant_quiz_draft', p_draft_id,
            jsonb_build_object('status', v_old_status, 'revision', d.revision),
            jsonb_build_object('status', d.status, 'revision', d.revision, 'role', a.out_role,
                               'note', nullif(left(btrim(coalesce(p_note, '')), 500), '')));
  END IF;

  RETURN QUERY SELECT d.draft_id, d.revision, d.status, d.approved_revision;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3c. Terbit atomik & idempoten. Satu transaksi: kuis + butir + sumber butir + status
--     draf + audit. Panggilan ulang untuk draf yang sudah terbit mengembalikan kuis
--     yang sama tanpa menulis apa pun. Baris draf dikunci sehingga dua klik bersamaan
--     berurutan: klik kedua melihat status published dan menerima kuis yang sama.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assistant_publish_quiz_draft(
  p_draft_id uuid,
  p_expected_revision integer DEFAULT NULL
)
RETURNS TABLE (quiz_id uuid, draft_revision integer, already_published boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  a record;
  d public.assistant_quiz_drafts%ROWTYPE;
  r public.assistant_generation_runs%ROWTYPE;
  v_problem text;
  v_stale integer;
  v_pass numeric := 70;
  v_order integer;
  v_quiz uuid;
  v_question uuid;
  q jsonb;
  qi bigint;
  v_count integer := 0;
BEGIN
  SELECT * INTO a FROM public.app_assistant_lock_quiz_draft(p_draft_id);
  SELECT * INTO d FROM public.assistant_quiz_drafts x WHERE x.draft_id = p_draft_id;
  SELECT * INTO r FROM public.assistant_generation_runs x WHERE x.run_id = d.run_id;

  IF d.status = 'published' THEN
    RETURN QUERY SELECT d.published_quiz_id, d.revision, true;
    RETURN;
  END IF;
  IF p_expected_revision IS NOT NULL AND p_expected_revision IS DISTINCT FROM d.revision THEN
    RAISE EXCEPTION 'Revisi draf sudah berubah (sekarang revisi %). Tinjau ulang sebelum menerbitkan.', d.revision
      USING ERRCODE = 'P0409';
  END IF;
  IF d.status <> 'approved' OR d.approved_revision IS DISTINCT FROM d.revision THEN
    RAISE EXCEPTION 'Hanya revisi yang sudah disetujui yang dapat diterbitkan.' USING ERRCODE = '23514';
  END IF;
  v_problem := public.app_assistant_quiz_payload_problem(d.payload_json, d.run_id);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'Draf tidak dapat diterbitkan: %', v_problem USING ERRCODE = '22023';
  END IF;

  -- Konflik sumber: materi rujukan sudah berubah revisi / pindah batch, atau panduan
  -- rujukan tidak lagi berstatus reviewed. Kuis tidak boleh terbit dari bukti usang.
  SELECT count(*) INTO v_stale
  FROM public.assistant_run_sources s
  LEFT JOIN public.assistant_material_chunks mc ON mc.chunk_id = s.material_chunk_id
  LEFT JOIN public.materials m ON m.id = mc.material_id
  LEFT JOIN public.assistant_guide_chunks gc ON gc.chunk_id = s.guide_chunk_id
  LEFT JOIN public.assistant_guide_documents gd ON gd.document_id = gc.document_id
  WHERE s.run_id = d.run_id
    AND s.source_id IN (
      SELECT (e #>> '{}')::uuid
      FROM jsonb_array_elements(d.payload_json -> 'questions') AS qq(x),
           jsonb_array_elements(qq.x -> 'source_ids') AS ss(e))
    AND (
      (s.material_chunk_id IS NOT NULL AND (
         m.id IS NULL
         OR m.revision IS DISTINCT FROM mc.material_revision
         OR public.app_session_batch_id(m.session_id) IS DISTINCT FROM public.app_session_batch_id(r.session_id)))
      OR (s.guide_chunk_id IS NOT NULL AND gd.review_status IS DISTINCT FROM 'reviewed')
    );
  IF v_stale > 0 THEN
    RAISE EXCEPTION 'Sumber draf sudah berubah sejak draf dibuat (% sumber usang). Buat draf baru dari materi terkini.', v_stale
      USING ERRCODE = '23514';
  END IF;

  IF d.payload_json ? 'passing_grade' THEN
    v_pass := (d.payload_json ->> 'passing_grade')::numeric;
  END IF;
  SELECT coalesce(max(z.order_number), 0) + 1 INTO v_order FROM public.quizzes z WHERE z.session_id = r.session_id;

  INSERT INTO public.quizzes (session_id, title, passing_grade, order_number)
  VALUES (r.session_id, btrim(d.payload_json ->> 'title'), v_pass, v_order)
  RETURNING id INTO v_quiz;

  FOR q, qi IN
    SELECT e, ord FROM jsonb_array_elements(d.payload_json -> 'questions') WITH ORDINALITY AS t(e, ord)
  LOOP
    INSERT INTO public.quiz_questions (quiz_id, question_text, type, options, correct_answer, order_number)
    VALUES (
      v_quiz,
      btrim(q ->> 'question_text'),
      'multiple_choice',
      (SELECT jsonb_agg(jsonb_build_object('id', o ->> 'id', 'text', btrim(o ->> 'text')) ORDER BY oo)
       FROM jsonb_array_elements(q -> 'options') WITH ORDINALITY AS u(o, oo)),
      q ->> 'correct_answer',
      qi::integer
    )
    RETURNING id INTO v_question;

    INSERT INTO public.quiz_question_sources (question_id, source_id)
    SELECT DISTINCT v_question, (e #>> '{}')::uuid FROM jsonb_array_elements(q -> 'source_ids') AS s(e);
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.assistant_quiz_drafts x
  SET status = 'published', published_quiz_id = v_quiz
  WHERE x.draft_id = p_draft_id;

  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
  VALUES (a.out_actor, 'assistant_quiz_published', 'assistant_quiz_draft', p_draft_id,
          jsonb_build_object('status', 'approved', 'revision', d.revision),
          jsonb_build_object('status', 'published', 'quiz_id', v_quiz, 'revision', d.revision,
                             'question_count', v_count, 'session_id', r.session_id, 'run_id', d.run_id,
                             'role', a.out_role));

  RETURN QUERY SELECT v_quiz, d.revision, false;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Hak eksekusi. RPC hanya untuk authenticated (izin tetap dicek di dalam);
--    helper internal hanya dipanggil dari fungsi SECURITY DEFINER di atas.
-- -----------------------------------------------------------------------------
DO $grants$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.assistant_update_quiz_draft(uuid, integer, jsonb)',
    'public.assistant_review_quiz_draft(uuid, integer, text, text)',
    'public.assistant_publish_quiz_draft(uuid, integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.app_assistant_quiz_payload_problem(jsonb, uuid)',
    'public.app_assistant_lock_quiz_draft(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$grants$;
