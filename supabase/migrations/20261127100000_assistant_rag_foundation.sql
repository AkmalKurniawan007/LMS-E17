-- =============================================================================
-- Fase 3 Langkah 5 — Fondasi RAG Asisten Pembelajaran & Asisten Administrasi
-- Rancangan: Lampiran F.5 dan F.6 proposal skripsi (Tabel F.50–F.61).
--
-- Isi:
--   0. Ekstensi pgvector (skema extensions) + kolom materials.revision
--   1. 12 tabel: assistant_product_aliases, assistant_guide_documents,
--      assistant_guide_permissions, assistant_guide_chunks, assistant_report_runs,
--      assistant_report_evidence, assistant_material_chunks, assistant_generation_runs,
--      assistant_run_sources, assistant_quiz_drafts, assistant_announcement_drafts,
--      quiz_question_sources
--   2. Trigger integritas (pasangan assistant/purpose, ruang kelas sumber, izin panduan,
--      revisi & persetujuan draf, publikasi tunggal)
--   3. RLS: anon & siswa tanpa akses; mentor hanya batch yang ditugaskan (batch_mentors)
--      dan panduan berizin mentor+learning; admin baca semua. Semua penulisan lewat
--      server (service_role) — tidak ada hak INSERT/UPDATE/DELETE untuk browser.
--   4. assistant_hybrid_search(): pencarian leksikal (tsvector, ts_rank_cd) + vektor
--      (pgvector, cosine) digabung Reciprocal Rank Fusion. Izin peran, tujuan asisten
--      dan ruang lingkup batch/sesi disaring di SQL SEBELUM peringkat dihitung.
--
-- Embedding: kolom vector(768). Dimensi ini mengikuti konfigurasi kode
-- (src/lib/assistant/config.server.ts, ASSISTANT_EMBEDDING_DIMENSIONS=768 untuk
-- gemini-embedding-001 dengan outputDimensionality 768). Nama model disimpan per baris
-- di embedding_model, dan pencarian hanya membandingkan vektor dari model yang sama.
--
-- Idempoten: aman dijalankan ulang. Prasyarat: migrasi 20261126100000 (helper
-- app_is_admin, app_is_assigned_mentor, app_can_manage_batch, app_session_batch_id).
-- =============================================================================

DO $prasyarat$
BEGIN
  IF to_regprocedure('public.app_is_admin()') IS NULL
     OR to_regprocedure('public.app_is_assigned_mentor(uuid)') IS NULL
     OR to_regprocedure('public.app_can_manage_batch(uuid)') IS NULL
     OR to_regprocedure('public.app_session_batch_id(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Prasyarat belum ada: jalankan migrasi 20261126100000_lms_security_hardening lebih dulu.';
  END IF;
END
$prasyarat$;

-- -----------------------------------------------------------------------------
-- 0. Ekstensi & revisi materi
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- Revisi materi: dinaikkan otomatis saat isi materi berubah. Chunk lama (revisi lain)
-- tidak lagi dikembalikan oleh pencarian.
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'materials_revision_positive'
                 AND conrelid = 'public.materials'::regclass) THEN
    ALTER TABLE public.materials ADD CONSTRAINT materials_revision_positive CHECK (revision > 0);
  END IF;
END
$c$;

CREATE OR REPLACE FUNCTION public.app_materials_bump_revision()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.content_url IS DISTINCT FROM OLD.content_url
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.session_id IS DISTINCT FROM OLD.session_id THEN
    NEW.revision := OLD.revision + 1;
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_materials_bump_revision ON public.materials;
CREATE TRIGGER trg_materials_bump_revision
  BEFORE UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.app_materials_bump_revision();

-- -----------------------------------------------------------------------------
-- 1. Tabel (F.5 metadata & panduan, F.5 pelaporan, F.6 materi & draf)
-- -----------------------------------------------------------------------------

-- F.50 assistant_product_aliases
CREATE TABLE IF NOT EXISTS public.assistant_product_aliases (
  alias_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_alias text NOT NULL,
  program_ref uuid NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
  tier_code text NULL,
  revision integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_product_aliases_normalized_chk
    CHECK (normalized_alias <> '' AND normalized_alias = lower(btrim(regexp_replace(normalized_alias, '\s+', ' ', 'g')))),
  CONSTRAINT assistant_product_aliases_tier_chk
    CHECK (tier_code IS NULL OR tier_code IN ('junior', 'expert', 'complete', 'bootcamp')),
  CONSTRAINT assistant_product_aliases_revision_chk CHECK (revision > 0)
);
-- Alias aktif unik; alias nonaktif boleh tersimpan sebagai riwayat.
CREATE UNIQUE INDEX IF NOT EXISTS assistant_product_aliases_active_uq
  ON public.assistant_product_aliases (normalized_alias) WHERE is_active;
CREATE INDEX IF NOT EXISTS assistant_product_aliases_program_idx
  ON public.assistant_product_aliases (program_ref);

-- F.51 assistant_guide_documents
CREATE TABLE IF NOT EXISTS public.assistant_guide_documents (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  logical_key text NOT NULL,
  version text NOT NULL,
  title text NOT NULL,
  source_uri text NOT NULL,
  content_hash char(64) NOT NULL,
  review_status text NOT NULL DEFAULT 'draft',
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_guide_documents_key_version_uq UNIQUE (logical_key, version),
  CONSTRAINT assistant_guide_documents_key_chk CHECK (btrim(logical_key) <> '' AND btrim(version) <> ''),
  CONSTRAINT assistant_guide_documents_hash_chk CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT assistant_guide_documents_review_status_chk
    CHECK (review_status IN ('draft', 'reviewed', 'retired')),
  CONSTRAINT assistant_guide_documents_reviewed_at_chk
    CHECK (review_status <> 'reviewed' OR reviewed_at IS NOT NULL),
  -- Sumber terkurasi (jalur repositori/penyimpanan internal), bukan URL bebas dari model.
  CONSTRAINT assistant_guide_documents_source_chk
    CHECK (source_uri ~ '^(guide|storage|repo)://[A-Za-z0-9._/-]+$')
);

-- F.52 assistant_guide_permissions
CREATE TABLE IF NOT EXISTS public.assistant_guide_permissions (
  document_id uuid NOT NULL REFERENCES public.assistant_guide_documents(document_id) ON DELETE CASCADE,
  role_code text NOT NULL,
  assistant_code text NOT NULL,
  CONSTRAINT assistant_guide_permissions_pkey PRIMARY KEY (document_id, role_code, assistant_code),
  CONSTRAINT assistant_guide_permissions_role_chk CHECK (role_code IN ('admin', 'mentor')),
  CONSTRAINT assistant_guide_permissions_assistant_chk CHECK (assistant_code IN ('learning', 'administration')),
  -- Asisten Administrasi hanya untuk admin.
  CONSTRAINT assistant_guide_permissions_pair_chk CHECK (role_code = 'admin' OR assistant_code = 'learning')
);
CREATE INDEX IF NOT EXISTS assistant_guide_permissions_lookup_idx
  ON public.assistant_guide_permissions (role_code, assistant_code, document_id);

-- F.53 assistant_guide_chunks
CREATE TABLE IF NOT EXISTS public.assistant_guide_chunks (
  chunk_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.assistant_guide_documents(document_id) ON DELETE CASCADE,
  ordinal integer NOT NULL,
  content text NOT NULL,
  locator text NOT NULL,
  content_hash char(64) NOT NULL,
  tsv tsvector GENERATED ALWAYS AS (
    to_tsvector('simple'::regconfig, coalesce(locator, '') || ' ' || coalesce(content, ''))
  ) STORED,
  embedding extensions.vector(768) NULL,
  embedding_model text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_guide_chunks_ordinal_uq UNIQUE (document_id, ordinal),
  CONSTRAINT assistant_guide_chunks_ordinal_chk CHECK (ordinal >= 0),
  CONSTRAINT assistant_guide_chunks_content_chk CHECK (btrim(content) <> '' AND btrim(locator) <> ''),
  CONSTRAINT assistant_guide_chunks_hash_chk
    CHECK (content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex')),
  CONSTRAINT assistant_guide_chunks_embedding_chk
    CHECK ((embedding IS NULL) = (embedding_model IS NULL))
);
CREATE INDEX IF NOT EXISTS assistant_guide_chunks_tsv_idx
  ON public.assistant_guide_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS assistant_guide_chunks_embedding_idx
  ON public.assistant_guide_chunks USING hnsw (embedding extensions.vector_cosine_ops);

-- F.54 assistant_report_runs
CREATE TABLE IF NOT EXISTS public.assistant_report_runs (
  run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_ref uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  function_code text NOT NULL,
  metric_code text NOT NULL,
  parameters_json jsonb NOT NULL,
  definition_version text NOT NULL,
  snapshot_ref text NOT NULL,
  queried_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL,
  aggregate_json jsonb NULL,
  CONSTRAINT assistant_report_runs_function_chk
    CHECK (function_code IN ('payment_total', 'paid_transaction_count')),
  CONSTRAINT assistant_report_runs_status_chk
    CHECK (status IN ('success', 'empty', 'needs_review', 'unavailable')),
  CONSTRAINT assistant_report_runs_params_chk CHECK (jsonb_typeof(parameters_json) = 'object'),
  CONSTRAINT assistant_report_runs_aggregate_chk CHECK (
    (status = 'unavailable' AND aggregate_json IS NULL)
    OR (status = 'success' AND aggregate_json IS NOT NULL AND jsonb_typeof(aggregate_json) = 'object')
    OR (status IN ('empty', 'needs_review') AND (aggregate_json IS NULL OR jsonb_typeof(aggregate_json) = 'object'))
  )
);
CREATE INDEX IF NOT EXISTS assistant_report_runs_requester_idx
  ON public.assistant_report_runs (requester_ref, queried_at DESC);

-- F.55 assistant_report_evidence
CREATE TABLE IF NOT EXISTS public.assistant_report_evidence (
  run_id uuid NOT NULL REFERENCES public.assistant_report_runs(run_id) ON DELETE CASCADE,
  source_kind text NOT NULL,
  transaction_ref text NOT NULL,
  CONSTRAINT assistant_report_evidence_pkey PRIMARY KEY (run_id, source_kind, transaction_ref),
  CONSTRAINT assistant_report_evidence_kind_chk CHECK (source_kind ~ '^[a-z][a-z0-9_]{1,62}$'),
  CONSTRAINT assistant_report_evidence_ref_chk CHECK (btrim(transaction_ref) <> '')
);

-- F.56 assistant_material_chunks
CREATE TABLE IF NOT EXISTS public.assistant_material_chunks (
  chunk_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL REFERENCES public.materials(id) ON DELETE CASCADE,
  material_revision integer NOT NULL,
  ordinal integer NOT NULL,
  content text NOT NULL,
  locator text NOT NULL,
  content_hash char(64) NOT NULL,
  tsv tsvector GENERATED ALWAYS AS (
    to_tsvector('simple'::regconfig, coalesce(locator, '') || ' ' || coalesce(content, ''))
  ) STORED,
  embedding extensions.vector(768) NULL,
  embedding_model text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_material_chunks_ordinal_uq UNIQUE (material_id, material_revision, ordinal),
  CONSTRAINT assistant_material_chunks_revision_chk CHECK (material_revision > 0),
  CONSTRAINT assistant_material_chunks_ordinal_chk CHECK (ordinal >= 0),
  CONSTRAINT assistant_material_chunks_content_chk CHECK (btrim(content) <> '' AND btrim(locator) <> ''),
  CONSTRAINT assistant_material_chunks_hash_chk
    CHECK (content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex')),
  CONSTRAINT assistant_material_chunks_embedding_chk
    CHECK ((embedding IS NULL) = (embedding_model IS NULL))
);
CREATE INDEX IF NOT EXISTS assistant_material_chunks_material_idx
  ON public.assistant_material_chunks (material_id, material_revision);
CREATE INDEX IF NOT EXISTS assistant_material_chunks_tsv_idx
  ON public.assistant_material_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS assistant_material_chunks_embedding_idx
  ON public.assistant_material_chunks USING hnsw (embedding extensions.vector_cosine_ops);

-- F.57 assistant_generation_runs
CREATE TABLE IF NOT EXISTS public.assistant_generation_runs (
  run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  assistant_code text NOT NULL,
  purpose text NOT NULL,
  session_id uuid NULL REFERENCES public.sessions(id) ON DELETE RESTRICT,
  batch_id uuid NULL REFERENCES public.batches(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  request_json jsonb NOT NULL,
  model_version text NOT NULL,
  prompt_version text NOT NULL,
  retrieval_version text NOT NULL,
  status text NOT NULL DEFAULT 'processing',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_generation_runs_idem_uq UNIQUE (requested_by, assistant_code, idempotency_key),
  CONSTRAINT assistant_generation_runs_assistant_chk CHECK (assistant_code IN ('learning', 'administration')),
  CONSTRAINT assistant_generation_runs_purpose_chk CHECK (purpose IN ('quiz', 'announcement')),
  CONSTRAINT assistant_generation_runs_status_chk
    CHECK (status IN ('processing', 'needs_review', 'failed', 'cancelled')),
  -- learning → quiz + session_id; administration → announcement + batch_id.
  CONSTRAINT assistant_generation_runs_scope_chk CHECK (
    (assistant_code = 'learning' AND purpose = 'quiz' AND session_id IS NOT NULL AND batch_id IS NULL)
    OR (assistant_code = 'administration' AND purpose = 'announcement' AND batch_id IS NOT NULL AND session_id IS NULL)
  ),
  CONSTRAINT assistant_generation_runs_idem_chk CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  CONSTRAINT assistant_generation_runs_request_chk CHECK (jsonb_typeof(request_json) = 'object'),
  CONSTRAINT assistant_generation_runs_versions_chk
    CHECK (btrim(model_version) <> '' AND btrim(prompt_version) <> '' AND btrim(retrieval_version) <> '')
);
CREATE INDEX IF NOT EXISTS assistant_generation_runs_session_idx
  ON public.assistant_generation_runs (session_id) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS assistant_generation_runs_batch_idx
  ON public.assistant_generation_runs (batch_id) WHERE batch_id IS NOT NULL;

-- F.58 assistant_run_sources
CREATE TABLE IF NOT EXISTS public.assistant_run_sources (
  source_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.assistant_generation_runs(run_id) ON DELETE CASCADE,
  guide_chunk_id uuid NULL REFERENCES public.assistant_guide_chunks(chunk_id) ON DELETE RESTRICT,
  material_chunk_id uuid NULL REFERENCES public.assistant_material_chunks(chunk_id) ON DELETE RESTRICT,
  source_version text NOT NULL,
  locator text NOT NULL,
  content_hash char(64) NOT NULL,
  content_snapshot text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_run_sources_exactly_one_chk CHECK (num_nonnulls(guide_chunk_id, material_chunk_id) = 1),
  CONSTRAINT assistant_run_sources_hash_chk
    CHECK (content_hash = encode(sha256(convert_to(content_snapshot, 'UTF8')), 'hex')),
  CONSTRAINT assistant_run_sources_guide_uq UNIQUE (run_id, guide_chunk_id),
  CONSTRAINT assistant_run_sources_material_uq UNIQUE (run_id, material_chunk_id)
);
CREATE INDEX IF NOT EXISTS assistant_run_sources_guide_idx
  ON public.assistant_run_sources (guide_chunk_id) WHERE guide_chunk_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS assistant_run_sources_material_idx
  ON public.assistant_run_sources (material_chunk_id) WHERE material_chunk_id IS NOT NULL;

-- F.59 assistant_quiz_drafts
CREATE TABLE IF NOT EXISTS public.assistant_quiz_drafts (
  draft_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL UNIQUE REFERENCES public.assistant_generation_runs(run_id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1,
  payload_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'needs_review',
  approved_revision integer NULL,
  approved_by uuid NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_at timestamptz NULL,
  published_quiz_id uuid NULL UNIQUE REFERENCES public.quizzes(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_quiz_drafts_revision_chk CHECK (revision > 0),
  CONSTRAINT assistant_quiz_drafts_status_chk
    CHECK (status IN ('needs_review', 'approved', 'rejected', 'published')),
  CONSTRAINT assistant_quiz_drafts_payload_chk CHECK (jsonb_typeof(payload_json) = 'object'),
  CONSTRAINT assistant_quiz_drafts_approval_chk CHECK (
    (status IN ('approved', 'published') AND approved_revision = revision
       AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
    OR (status IN ('needs_review', 'rejected') AND approved_revision IS NULL)
  ),
  CONSTRAINT assistant_quiz_drafts_published_chk
    CHECK ((status = 'published') = (published_quiz_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS assistant_quiz_drafts_approved_by_idx
  ON public.assistant_quiz_drafts (approved_by) WHERE approved_by IS NOT NULL;

-- F.60 assistant_announcement_drafts
CREATE TABLE IF NOT EXISTS public.assistant_announcement_drafts (
  draft_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL UNIQUE REFERENCES public.assistant_generation_runs(run_id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'needs_review',
  approved_revision integer NULL,
  approved_by uuid NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_at timestamptz NULL,
  published_announcement_id uuid NULL UNIQUE REFERENCES public.broadcasts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assistant_announcement_drafts_revision_chk CHECK (revision > 0),
  CONSTRAINT assistant_announcement_drafts_status_chk
    CHECK (status IN ('needs_review', 'approved', 'rejected', 'published')),
  CONSTRAINT assistant_announcement_drafts_body_chk CHECK (btrim(body) <> ''),
  CONSTRAINT assistant_announcement_drafts_approval_chk CHECK (
    (status IN ('approved', 'published') AND approved_revision = revision
       AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
    OR (status IN ('needs_review', 'rejected') AND approved_revision IS NULL)
  ),
  CONSTRAINT assistant_announcement_drafts_published_chk
    CHECK ((status = 'published') = (published_announcement_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS assistant_announcement_drafts_approved_by_idx
  ON public.assistant_announcement_drafts (approved_by) WHERE approved_by IS NOT NULL;

-- F.61 quiz_question_sources
CREATE TABLE IF NOT EXISTS public.quiz_question_sources (
  question_id uuid NOT NULL REFERENCES public.quiz_questions(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES public.assistant_run_sources(source_id) ON DELETE RESTRICT,
  CONSTRAINT quiz_question_sources_pkey PRIMARY KEY (question_id, source_id)
);
CREATE INDEX IF NOT EXISTS quiz_question_sources_source_idx ON public.quiz_question_sources (source_id);

-- -----------------------------------------------------------------------------
-- 2. Helper otorisasi (SECURITY DEFINER agar policy tidak rekursif lewat RLS)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_assistant_actor_role(p_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.role::text FROM public.users u
  WHERE u.id = p_user_id AND u.role::text IN ('admin', 'mentor');
$$;

CREATE OR REPLACE FUNCTION public.app_assistant_material_batch_id(p_material_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.materials m JOIN public.sessions s ON s.id = m.session_id
  WHERE m.id = p_material_id;
$$;

-- Panduan yang boleh dibaca peran tertentu untuk tujuan asisten tertentu (hanya versi reviewed).
CREATE OR REPLACE FUNCTION public.app_assistant_guide_allowed(p_document_id uuid, p_role text, p_assistant text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.assistant_guide_documents d
    JOIN public.assistant_guide_permissions p ON p.document_id = d.document_id
    WHERE d.document_id = p_document_id AND d.review_status = 'reviewed'
      AND p.role_code = p_role AND p.assistant_code = p_assistant
  );
$$;

-- Mentor (sesi aktif) boleh membaca panduan ini lewat Asisten Pembelajaran.
CREATE OR REPLACE FUNCTION public.app_assistant_mentor_can_read_guide(p_document_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL
     AND public.app_assistant_actor_role(auth.uid()) = 'mentor'
     AND public.app_assistant_guide_allowed(p_document_id, 'mentor', 'learning');
$$;

-- Run generasi yang boleh dibaca: admin semua; mentor hanya run learning pada batch tugasnya.
CREATE OR REPLACE FUNCTION public.app_assistant_can_read_run(p_run_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.assistant_generation_runs r
    WHERE r.run_id = p_run_id
      AND (public.app_is_admin()
           OR (r.assistant_code = 'learning'
               AND public.app_is_assigned_mentor(public.app_session_batch_id(r.session_id))))
  );
$$;

CREATE OR REPLACE FUNCTION public.app_assistant_can_read_source(p_source_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.assistant_run_sources s
    LEFT JOIN public.assistant_guide_chunks g ON g.chunk_id = s.guide_chunk_id
    WHERE s.source_id = p_source_id
      AND public.app_assistant_can_read_run(s.run_id)
      AND (public.app_is_admin() OR s.guide_chunk_id IS NULL
           OR public.app_assistant_mentor_can_read_guide(g.document_id))
  );
$$;

CREATE OR REPLACE FUNCTION public.app_assistant_question_batch_id(p_question_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.quiz_questions q
  JOIN public.quizzes z ON z.id = q.quiz_id
  JOIN public.sessions s ON s.id = z.session_id
  WHERE q.id = p_question_id;
$$;

-- -----------------------------------------------------------------------------
-- 3. Trigger integritas
-- -----------------------------------------------------------------------------
-- Alias: revisi naik saat isi alias berubah.
CREATE OR REPLACE FUNCTION public.app_assistant_alias_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.revision := 1;
  ELSIF (NEW.normalized_alias, NEW.program_ref, NEW.tier_code, NEW.is_active)
        IS DISTINCT FROM (OLD.normalized_alias, OLD.program_ref, OLD.tier_code, OLD.is_active) THEN
    NEW.revision := OLD.revision + 1;
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_alias_guard ON public.assistant_product_aliases;
CREATE TRIGGER trg_assistant_alias_guard
  BEFORE INSERT OR UPDATE ON public.assistant_product_aliases
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_alias_guard();

-- Dokumen panduan: versi reviewed tidak boleh berubah isi; retired bersifat final.
CREATE OR REPLACE FUNCTION public.app_assistant_guide_document_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.review_status <> 'draft' THEN
      RAISE EXCEPTION 'Dokumen panduan baru wajib berstatus draft.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.review_status = 'retired' THEN
    RAISE EXCEPTION 'Dokumen panduan retired tidak dapat diubah.' USING ERRCODE = '23514';
  END IF;
  IF OLD.review_status = 'reviewed' AND (
       NEW.review_status = 'draft'
       OR (NEW.logical_key, NEW.version, NEW.title, NEW.source_uri, NEW.content_hash, NEW.reviewed_at)
          IS DISTINCT FROM (OLD.logical_key, OLD.version, OLD.title, OLD.source_uri, OLD.content_hash, OLD.reviewed_at)) THEN
    RAISE EXCEPTION 'Dokumen panduan reviewed bersifat tetap; buat versi baru.' USING ERRCODE = '23514';
  END IF;
  IF OLD.review_status = 'draft' AND NEW.review_status = 'reviewed' AND NOT EXISTS (
       SELECT 1 FROM public.assistant_guide_chunks c WHERE c.document_id = NEW.document_id) THEN
    RAISE EXCEPTION 'Dokumen panduan belum punya cuplikan.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_guide_document_guard ON public.assistant_guide_documents;
CREATE TRIGGER trg_assistant_guide_document_guard
  BEFORE INSERT OR UPDATE ON public.assistant_guide_documents
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_guide_document_guard();

-- Cuplikan panduan hanya ditambah/diubah isinya selama dokumen masih draft
-- (embedding boleh diperbarui kapan saja).
CREATE OR REPLACE FUNCTION public.app_assistant_guide_chunk_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_status text;
BEGIN
  SELECT d.review_status INTO v_status FROM public.assistant_guide_documents d
  WHERE d.document_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  IF TG_OP = 'UPDATE'
     AND (NEW.document_id, NEW.ordinal, NEW.content, NEW.locator, NEW.content_hash)
         IS NOT DISTINCT FROM (OLD.document_id, OLD.ordinal, OLD.content, OLD.locator, OLD.content_hash) THEN
    RETURN NEW;
  END IF;
  IF v_status IS DISTINCT FROM 'draft' THEN
    IF TG_OP = 'DELETE' AND v_status IS NULL THEN
      RETURN OLD; -- dokumen sedang dihapus (cascade)
    END IF;
    RAISE EXCEPTION 'Cuplikan panduan hanya dapat diubah selama dokumen berstatus draft.' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_guide_chunk_guard ON public.assistant_guide_chunks;
CREATE TRIGGER trg_assistant_guide_chunk_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.assistant_guide_chunks
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_guide_chunk_guard();

-- Run laporan: pemohon harus admin; jejak laporan tidak dapat diubah.
CREATE OR REPLACE FUNCTION public.app_assistant_report_run_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Jejak laporan asisten tidak dapat diubah.' USING ERRCODE = '23514';
  END IF;
  IF public.app_assistant_actor_role(NEW.requester_ref) IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Laporan Asisten Administrasi hanya untuk admin.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_report_run_guard ON public.assistant_report_runs;
CREATE TRIGGER trg_assistant_report_run_guard
  BEFORE INSERT OR UPDATE ON public.assistant_report_runs
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_report_run_guard();

-- Chunk materi: revisi tidak boleh melebihi revisi materi saat ini.
CREATE OR REPLACE FUNCTION public.app_assistant_material_chunk_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_rev integer;
BEGIN
  SELECT m.revision INTO v_rev FROM public.materials m WHERE m.id = NEW.material_id;
  IF v_rev IS NULL OR NEW.material_revision > v_rev THEN
    RAISE EXCEPTION 'Revisi chunk materi tidak cocok dengan materi.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.material_id, NEW.material_revision) IS DISTINCT FROM (OLD.material_id, OLD.material_revision) THEN
    RAISE EXCEPTION 'Materi dan revisi chunk tidak dapat dipindah.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_material_chunk_guard ON public.assistant_material_chunks;
CREATE TRIGGER trg_assistant_material_chunk_guard
  BEFORE INSERT OR UPDATE ON public.assistant_material_chunks
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_material_chunk_guard();

-- Run generasi: pemohon berwenang atas ruang kelasnya; parameter permintaan tetap.
CREATE OR REPLACE FUNCTION public.app_assistant_generation_run_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_role text := public.app_assistant_actor_role(NEW.requested_by);
  v_batch uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'processing' THEN
      RAISE EXCEPTION 'Run generasi baru wajib berstatus processing.' USING ERRCODE = '23514';
    END IF;
    IF NEW.assistant_code = 'administration' THEN
      IF v_role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'Asisten Administrasi hanya untuk admin.' USING ERRCODE = '42501';
      END IF;
    ELSE
      v_batch := public.app_session_batch_id(NEW.session_id);
      IF v_batch IS NULL THEN
        RAISE EXCEPTION 'Sesi run generasi tidak terhubung ke batch.' USING ERRCODE = '23514';
      END IF;
      IF v_role IS NULL OR (v_role = 'mentor' AND NOT EXISTS (
           SELECT 1 FROM public.batch_mentors bm WHERE bm.batch_id = v_batch AND bm.mentor_id = NEW.requested_by)) THEN
        RAISE EXCEPTION 'Pemohon tidak berwenang atas sesi ini.' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.run_id, NEW.requested_by, NEW.assistant_code, NEW.purpose, NEW.session_id, NEW.batch_id,
      NEW.idempotency_key, NEW.request_json, NEW.prompt_version, NEW.retrieval_version, NEW.created_at)
     IS DISTINCT FROM
     (OLD.run_id, OLD.requested_by, OLD.assistant_code, OLD.purpose, OLD.session_id, OLD.batch_id,
      OLD.idempotency_key, OLD.request_json, OLD.prompt_version, OLD.retrieval_version, OLD.created_at) THEN
    RAISE EXCEPTION 'Parameter run generasi tidak dapat diubah.' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'processing' AND NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'needs_review' AND NEW.status = 'cancelled') THEN
    RAISE EXCEPTION 'Transisi status run generasi tidak valid.' USING ERRCODE = '23514';
  END IF;
  IF NEW.model_version IS DISTINCT FROM OLD.model_version AND OLD.status <> 'processing' THEN
    RAISE EXCEPTION 'model_version hanya dicatat selama run diproses.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_generation_run_guard ON public.assistant_generation_runs;
CREATE TRIGGER trg_assistant_generation_run_guard
  BEFORE INSERT OR UPDATE ON public.assistant_generation_runs
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_generation_run_guard();

-- Sumber run: tepat satu cuplikan; materi harus dari ruang kelas permintaan & revisi
-- terkini; panduan harus berizin untuk peran pemohon + tujuan asisten. Izin tidak
-- diperoleh hanya karena FK valid. Sumber bersifat tetap setelah dicatat.
CREATE OR REPLACE FUNCTION public.app_assistant_run_source_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  r public.assistant_generation_runs%ROWTYPE;
  v_role text;
  v_doc uuid;
  v_version text;
  v_hash text;
  v_locator text;
  v_batch uuid;
  v_session uuid;
  v_rev integer;
  v_cur_rev integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Sumber run bersifat tetap.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO r FROM public.assistant_generation_runs WHERE run_id = NEW.run_id;
  IF NOT FOUND OR r.status <> 'processing' THEN
    RAISE EXCEPTION 'Sumber hanya dapat dicatat saat run diproses.' USING ERRCODE = '23514';
  END IF;
  v_role := public.app_assistant_actor_role(r.requested_by);

  IF NEW.guide_chunk_id IS NOT NULL THEN
    SELECT c.document_id, d.version, c.content_hash, c.locator
      INTO v_doc, v_version, v_hash, v_locator
    FROM public.assistant_guide_chunks c JOIN public.assistant_guide_documents d ON d.document_id = c.document_id
    WHERE c.chunk_id = NEW.guide_chunk_id;
    IF v_doc IS NULL OR NOT public.app_assistant_guide_allowed(v_doc, v_role, r.assistant_code) THEN
      RAISE EXCEPTION 'Cuplikan panduan tidak berizin untuk pemohon dan tujuan asisten ini.' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF r.assistant_code <> 'learning' THEN
      RAISE EXCEPTION 'Asisten Administrasi tidak memakai cuplikan materi.' USING ERRCODE = '42501';
    END IF;
    SELECT s.batch_id, s.id, mc.material_revision, m.revision, mc.content_hash, mc.locator
      INTO v_batch, v_session, v_rev, v_cur_rev, v_hash, v_locator
    FROM public.assistant_material_chunks mc
    JOIN public.materials m ON m.id = mc.material_id
    JOIN public.sessions s ON s.id = m.session_id
    WHERE mc.chunk_id = NEW.material_chunk_id;
    IF v_batch IS NULL OR v_batch IS DISTINCT FROM public.app_session_batch_id(r.session_id) THEN
      RAISE EXCEPTION 'Cuplikan materi berasal dari luar ruang kelas permintaan.' USING ERRCODE = '42501';
    END IF;
    IF v_rev <> v_cur_rev THEN
      RAISE EXCEPTION 'Cuplikan materi sudah usang (revisi materi berubah).' USING ERRCODE = '23514';
    END IF;
    v_version := v_rev::text;
  END IF;

  IF NEW.content_hash IS DISTINCT FROM v_hash::char(64) THEN
    RAISE EXCEPTION 'Hash sumber tidak cocok dengan cuplikan yang dirujuk.' USING ERRCODE = '23514';
  END IF;
  IF NEW.source_version IS DISTINCT FROM v_version OR NEW.locator IS DISTINCT FROM v_locator THEN
    RAISE EXCEPTION 'Versi atau locator sumber tidak cocok dengan cuplikan.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_run_source_guard ON public.assistant_run_sources;
CREATE TRIGGER trg_assistant_run_source_guard
  BEFORE INSERT OR UPDATE ON public.assistant_run_sources
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_run_source_guard();

-- Draf (kuis & pengumuman): suntingan menaikkan revisi dan menghapus persetujuan;
-- terbit hanya dari revisi yang disetujui; draf terbit bersifat final.
CREATE OR REPLACE FUNCTION public.app_assistant_draft_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_kind text := TG_ARGV[0]; -- 'quiz' | 'announcement'
  r public.assistant_generation_runs%ROWTYPE;
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb;
  v_content_key text := CASE WHEN TG_ARGV[0] = 'quiz' THEN 'payload_json' ELSE 'body' END;
  v_pub_key text := CASE WHEN TG_ARGV[0] = 'quiz' THEN 'published_quiz_id' ELSE 'published_announcement_id' END;
  v_role text;
  v_pub uuid;
BEGIN
  SELECT * INTO r FROM public.assistant_generation_runs WHERE run_id = NEW.run_id;
  IF NOT FOUND OR r.purpose <> v_kind THEN
    RAISE EXCEPTION 'Purpose run tidak cocok dengan jenis draf.' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'needs_review' OR NEW.approved_revision IS NOT NULL OR NEW.approved_by IS NOT NULL
       OR NEW.approved_at IS NOT NULL OR v_new ->> v_pub_key IS NOT NULL THEN
      RAISE EXCEPTION 'Draf baru wajib berstatus needs_review tanpa persetujuan.' USING ERRCODE = '23514';
    END IF;
    NEW.revision := 1;
    RETURN NEW;
  END IF;

  v_old := to_jsonb(OLD);
  IF NEW.run_id IS DISTINCT FROM OLD.run_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Run draf tidak dapat dipindah.' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'published' THEN
    RAISE EXCEPTION 'Draf yang sudah terbit tidak dapat diubah.' USING ERRCODE = '23514';
  END IF;

  IF (v_new -> v_content_key) IS DISTINCT FROM (v_old -> v_content_key) THEN
    -- Suntingan isi: revisi naik, persetujuan dikosongkan, wajib ditinjau ulang.
    NEW.revision := OLD.revision + 1;
    NEW.status := 'needs_review';
    NEW.approved_revision := NULL;
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  NEW.revision := OLD.revision;

  IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN
    v_role := public.app_assistant_actor_role(NEW.approved_by);
    IF v_role IS NULL
       OR (v_kind = 'announcement' AND v_role <> 'admin')
       OR (v_kind = 'quiz' AND v_role = 'mentor' AND NOT EXISTS (
             SELECT 1 FROM public.batch_mentors bm
             WHERE bm.batch_id = public.app_session_batch_id(r.session_id) AND bm.mentor_id = NEW.approved_by)) THEN
      RAISE EXCEPTION 'Pemeriksa draf tidak berwenang.' USING ERRCODE = '42501';
    END IF;
    NEW.approved_revision := NEW.revision;
    NEW.approved_at := coalesce(NEW.approved_at, now());
  ELSIF NEW.status = 'published' THEN
    IF OLD.status <> 'approved' OR OLD.approved_revision IS DISTINCT FROM OLD.revision
       OR (NEW.approved_revision, NEW.approved_by, NEW.approved_at)
          IS DISTINCT FROM (OLD.approved_revision, OLD.approved_by, OLD.approved_at) THEN
      RAISE EXCEPTION 'Hanya revisi yang disetujui yang dapat diterbitkan.' USING ERRCODE = '23514';
    END IF;
    v_pub := (v_new ->> v_pub_key)::uuid;
    IF v_kind = 'quiz' AND NOT EXISTS (
         SELECT 1 FROM public.quizzes z WHERE z.id = v_pub AND z.session_id = r.session_id) THEN
      RAISE EXCEPTION 'Kuis terbit harus berada pada sesi permintaan.' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.status IN ('needs_review', 'rejected') THEN
    NEW.approved_revision := NULL;
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_quiz_draft_guard ON public.assistant_quiz_drafts;
CREATE TRIGGER trg_assistant_quiz_draft_guard
  BEFORE INSERT OR UPDATE ON public.assistant_quiz_drafts
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_draft_guard('quiz');
DROP TRIGGER IF EXISTS trg_assistant_announcement_draft_guard ON public.assistant_announcement_drafts;
CREATE TRIGGER trg_assistant_announcement_draft_guard
  BEFORE INSERT OR UPDATE ON public.assistant_announcement_drafts
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_draft_guard('announcement');

-- quiz_question_sources: butir harus berada di kuis hasil draf run yang sama.
CREATE OR REPLACE FUNCTION public.app_assistant_question_source_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_quiz uuid;
  v_quiz_session uuid;
BEGIN
  SELECT q.quiz_id, z.session_id INTO v_quiz, v_quiz_session
  FROM public.quiz_questions q JOIN public.quizzes z ON z.id = q.quiz_id WHERE q.id = NEW.question_id;
  IF NOT EXISTS (
    SELECT 1 FROM public.assistant_run_sources s
    JOIN public.assistant_generation_runs r ON r.run_id = s.run_id
    JOIN public.assistant_quiz_drafts d ON d.run_id = r.run_id
    WHERE s.source_id = NEW.source_id
      AND r.purpose = 'quiz' AND r.session_id = v_quiz_session
      AND d.status IN ('approved', 'published')
      AND (d.published_quiz_id IS NULL OR d.published_quiz_id = v_quiz)
  ) THEN
    RAISE EXCEPTION 'Sumber butir harus berasal dari draf kuis yang disetujui pada sesi yang sama.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_assistant_question_source_guard ON public.quiz_question_sources;
CREATE TRIGGER trg_assistant_question_source_guard
  BEFORE INSERT OR UPDATE ON public.quiz_question_sources
  FOR EACH ROW EXECUTE FUNCTION public.app_assistant_question_source_guard();

-- -----------------------------------------------------------------------------
-- 4. RLS + hak akses. Browser hanya SELECT (dibatasi policy); tulis lewat service_role.
-- -----------------------------------------------------------------------------
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'assistant_product_aliases', 'assistant_guide_documents', 'assistant_guide_permissions',
    'assistant_guide_chunks', 'assistant_report_runs', 'assistant_report_evidence',
    'assistant_material_chunks', 'assistant_generation_runs', 'assistant_run_sources',
    'assistant_quiz_drafts', 'assistant_announcement_drafts', 'quiz_question_sources'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END
$rls$;

DROP POLICY IF EXISTS assistant_product_aliases_admin_read ON public.assistant_product_aliases;
CREATE POLICY assistant_product_aliases_admin_read ON public.assistant_product_aliases
  FOR SELECT TO authenticated USING (public.app_is_admin());

DROP POLICY IF EXISTS assistant_guide_documents_read ON public.assistant_guide_documents;
CREATE POLICY assistant_guide_documents_read ON public.assistant_guide_documents
  FOR SELECT TO authenticated
  USING (public.app_is_admin() OR public.app_assistant_mentor_can_read_guide(document_id));

DROP POLICY IF EXISTS assistant_guide_permissions_read ON public.assistant_guide_permissions;
CREATE POLICY assistant_guide_permissions_read ON public.assistant_guide_permissions
  FOR SELECT TO authenticated
  USING (public.app_is_admin()
         OR (role_code = 'mentor' AND assistant_code = 'learning'
             AND public.app_assistant_mentor_can_read_guide(document_id)));

DROP POLICY IF EXISTS assistant_guide_chunks_read ON public.assistant_guide_chunks;
CREATE POLICY assistant_guide_chunks_read ON public.assistant_guide_chunks
  FOR SELECT TO authenticated
  USING (public.app_is_admin() OR public.app_assistant_mentor_can_read_guide(document_id));

DROP POLICY IF EXISTS assistant_report_runs_admin_read ON public.assistant_report_runs;
CREATE POLICY assistant_report_runs_admin_read ON public.assistant_report_runs
  FOR SELECT TO authenticated USING (public.app_is_admin());

DROP POLICY IF EXISTS assistant_report_evidence_admin_read ON public.assistant_report_evidence;
CREATE POLICY assistant_report_evidence_admin_read ON public.assistant_report_evidence
  FOR SELECT TO authenticated USING (public.app_is_admin());

DROP POLICY IF EXISTS assistant_material_chunks_read ON public.assistant_material_chunks;
CREATE POLICY assistant_material_chunks_read ON public.assistant_material_chunks
  FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(public.app_assistant_material_batch_id(material_id)));

DROP POLICY IF EXISTS assistant_generation_runs_read ON public.assistant_generation_runs;
CREATE POLICY assistant_generation_runs_read ON public.assistant_generation_runs
  FOR SELECT TO authenticated USING (public.app_assistant_can_read_run(run_id));

DROP POLICY IF EXISTS assistant_run_sources_read ON public.assistant_run_sources;
CREATE POLICY assistant_run_sources_read ON public.assistant_run_sources
  FOR SELECT TO authenticated USING (public.app_assistant_can_read_source(source_id));

DROP POLICY IF EXISTS assistant_quiz_drafts_read ON public.assistant_quiz_drafts;
CREATE POLICY assistant_quiz_drafts_read ON public.assistant_quiz_drafts
  FOR SELECT TO authenticated USING (public.app_assistant_can_read_run(run_id));

DROP POLICY IF EXISTS assistant_announcement_drafts_admin_read ON public.assistant_announcement_drafts;
CREATE POLICY assistant_announcement_drafts_admin_read ON public.assistant_announcement_drafts
  FOR SELECT TO authenticated USING (public.app_is_admin());

DROP POLICY IF EXISTS quiz_question_sources_read ON public.quiz_question_sources;
CREATE POLICY quiz_question_sources_read ON public.quiz_question_sources
  FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(public.app_assistant_question_batch_id(question_id))
         AND public.app_assistant_can_read_source(source_id));

-- -----------------------------------------------------------------------------
-- 5. Pencarian hibrida berizin
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.assistant_hybrid_search(text, text, extensions.vector, text, uuid, uuid, integer, boolean, boolean);
CREATE FUNCTION public.assistant_hybrid_search(
  p_assistant_code text,
  p_query_text text,
  p_query_embedding extensions.vector(768) DEFAULT NULL,
  p_embedding_model text DEFAULT NULL,
  p_batch_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_match_count integer DEFAULT 8,
  p_include_guides boolean DEFAULT true,
  p_include_materials boolean DEFAULT true
)
RETURNS TABLE (
  source_kind text,
  chunk_id uuid,
  parent_id uuid,
  title text,
  source_version text,
  locator text,
  content text,
  content_hash text,
  session_id uuid,
  batch_id uuid,
  lexical_rank integer,
  vector_rank integer,
  score double precision
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_batch uuid := p_batch_id;
  v_materials boolean := false;
  v_k integer := least(greatest(coalesce(p_match_count, 8), 1), 20);
  v_pool integer;
  v_tsq tsquery := websearch_to_tsquery('simple'::regconfig, left(coalesce(p_query_text, ''), 2000));
  v_use_lex boolean;
  v_use_vec boolean;
BEGIN
  -- Fail-closed: identitas & peran dibaca dari sesi + public.users, bukan dari parameter.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi tidak valid.' USING ERRCODE = '42501';
  END IF;
  v_role := public.app_assistant_actor_role(v_uid);
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Asisten hanya untuk admin atau mentor.' USING ERRCODE = '42501';
  END IF;
  IF p_assistant_code IS NULL OR p_assistant_code NOT IN ('learning', 'administration') THEN
    RAISE EXCEPTION 'Kode asisten tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_assistant_code = 'administration' AND v_role <> 'admin' THEN
    RAISE EXCEPTION 'Asisten Administrasi hanya untuk admin.' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NOT NULL THEN
    v_batch := public.app_session_batch_id(p_session_id);
    IF v_batch IS NULL OR (p_batch_id IS NOT NULL AND p_batch_id <> v_batch) THEN
      RAISE EXCEPTION 'Sesi tidak berada pada batch yang diminta.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_batch IS NOT NULL THEN
    IF NOT public.app_can_manage_batch(v_batch) THEN
      RAISE EXCEPTION 'Tidak berwenang atas batch ini.' USING ERRCODE = '42501';
    END IF;
    v_materials := coalesce(p_include_materials, true) AND p_assistant_code = 'learning';
  END IF;

  IF p_query_embedding IS NOT NULL AND (p_embedding_model IS NULL OR btrim(p_embedding_model) = '') THEN
    RAISE EXCEPTION 'Model embedding kueri wajib disebutkan.' USING ERRCODE = '22023';
  END IF;
  v_use_lex := numnode(v_tsq) > 0;
  v_use_vec := p_query_embedding IS NOT NULL;
  IF NOT v_use_lex AND NOT v_use_vec THEN
    RETURN;
  END IF;
  v_pool := v_k * 5;

  RETURN QUERY
  WITH candidates AS (
    -- Penyaringan izin & ruang lingkup terjadi DI SINI, sebelum peringkat apa pun.
    SELECT 'guide'::text AS kind, c.chunk_id AS cid, c.document_id AS pid, d.title::text AS ttl,
           d.version AS ver, c.locator AS loc, c.content AS body, c.content_hash::text AS hash,
           NULL::uuid AS sid, NULL::uuid AS bid, c.tsv AS doc_tsv, c.embedding AS emb, c.embedding_model AS emb_model
    FROM public.assistant_guide_chunks c
    JOIN public.assistant_guide_documents d ON d.document_id = c.document_id
    WHERE coalesce(p_include_guides, true)
      AND d.review_status = 'reviewed'
      AND EXISTS (SELECT 1 FROM public.assistant_guide_permissions gp
                  WHERE gp.document_id = d.document_id
                    AND gp.role_code = v_role AND gp.assistant_code = p_assistant_code)
    UNION ALL
    SELECT 'material'::text, mc.chunk_id, mc.material_id, m.title::text,
           mc.material_revision::text, mc.locator, mc.content, mc.content_hash::text,
           s.id, s.batch_id, mc.tsv, mc.embedding, mc.embedding_model
    FROM public.assistant_material_chunks mc
    JOIN public.materials m ON m.id = mc.material_id AND m.revision = mc.material_revision
    JOIN public.sessions s ON s.id = m.session_id
    WHERE v_materials
      AND s.batch_id = v_batch
      AND (p_session_id IS NULL OR s.id = p_session_id)
  ),
  lex AS (
    SELECT x.kind, x.cid, row_number() OVER (ORDER BY ts_rank_cd(x.doc_tsv, v_tsq, 32) DESC, x.cid)::integer AS r
    FROM candidates x
    WHERE v_use_lex AND x.doc_tsv @@ v_tsq
    ORDER BY r LIMIT v_pool
  ),
  vec AS (
    SELECT x.kind, x.cid,
           row_number() OVER (ORDER BY x.emb OPERATOR(extensions.<=>) p_query_embedding, x.cid)::integer AS r
    FROM candidates x
    WHERE v_use_vec AND x.emb IS NOT NULL AND x.emb_model = p_embedding_model
    ORDER BY r LIMIT v_pool
  ),
  fused AS (
    SELECT coalesce(l.kind, v.kind) AS kind, coalesce(l.cid, v.cid) AS cid, l.r AS lr, v.r AS vr,
           coalesce(1.0 / (60 + l.r), 0) + coalesce(1.0 / (60 + v.r), 0) AS sc
    FROM lex l FULL JOIN vec v ON v.kind = l.kind AND v.cid = l.cid
  )
  SELECT c.kind, c.cid, c.pid, c.ttl, c.ver, c.loc, c.body, c.hash, c.sid, c.bid,
         f.lr, f.vr, f.sc::double precision
  FROM fused f JOIN candidates c ON c.kind = f.kind AND c.cid = f.cid
  ORDER BY f.sc DESC, c.cid
  LIMIT v_k;
END;
$$;

COMMENT ON FUNCTION public.assistant_hybrid_search(text, text, extensions.vector, text, uuid, uuid, integer, boolean, boolean) IS
  'Pencarian hibrida berizin (tsvector ts_rank_cd + pgvector cosine, RRF k=60). Peran dari auth.uid(); panduan disaring role_code+assistant_code+reviewed; materi disaring batch/sesi yang dikelola pemanggil dan revisi materi terkini.';

-- Hak eksekusi: helper & pencarian hanya untuk pengguna login; fungsi trigger tidak untuk RPC.
DO $grants$
DECLARE
  f text;
BEGIN
  -- Dipanggil langsung oleh policy RLS / RPC, jadi authenticated butuh EXECUTE.
  FOREACH f IN ARRAY ARRAY[
    'public.app_assistant_material_batch_id(uuid)',
    'public.app_assistant_mentor_can_read_guide(uuid)',
    'public.app_assistant_can_read_run(uuid)',
    'public.app_assistant_can_read_source(uuid)',
    'public.app_assistant_question_batch_id(uuid)',
    'public.assistant_hybrid_search(text, text, extensions.vector, text, uuid, uuid, integer, boolean, boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
  -- Hanya dipakai di dalam fungsi SECURITY DEFINER / trigger: tidak dibuka sebagai RPC.
  FOREACH f IN ARRAY ARRAY[
    'public.app_assistant_actor_role(uuid)',
    'public.app_assistant_guide_allowed(uuid, text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.app_materials_bump_revision()',
    'public.app_assistant_alias_guard()',
    'public.app_assistant_guide_document_guard()',
    'public.app_assistant_guide_chunk_guard()',
    'public.app_assistant_report_run_guard()',
    'public.app_assistant_material_chunk_guard()',
    'public.app_assistant_generation_run_guard()',
    'public.app_assistant_run_source_guard()',
    'public.app_assistant_draft_guard()',
    'public.app_assistant_question_source_guard()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END
$grants$;
