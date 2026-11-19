#!/usr/bin/env python3
"""
scripts/prepare_staging_baseline.py
Staging Baseline Import Artifacts Generator for LMS E17 Course

Generates:
  1. docs/staging/01_public_schema_baseline.sql
  2. docs/staging/02_auth_storage_baseline.sql
  3. docs/staging/03_verify_baseline.sql
  4. docs/staging/README.md
  5. docs/staging/manifest.json

Requirements:
- Pure offline generator, zero DB connection, zero secrets, stdlib only.
- Strict CLI arguments: requires --dump, --preflight, and --policies (or explicit env vars).
- Fails closed on missing, malformed, or unexpected inputs; never writes partial outputs.
- Validates schema-only dump (rejects top-level COPY or INSERT into tables).
- Eliminates psql metacommands (\\restrict, \\unrestrict).
- Converts session-wide SET to SET LOCAL and set_config is_local=true.
- Preserves exact 14 function bodies, 46 tables, 9 enums, 155 policies, 5 triggers, 1 view.
- Removes managed role privileges (supabase_admin) while preserving postgres grants.
- Validates preflight auth.users triggers (exactly 2 enabled triggers).
- Validates storage.objects policies (exactly 28 policies).
- Incorporates fail-closed precheck guards before any DDL.
"""

import os
import sys
import re
import json
import csv
import hashlib
import argparse

def compute_sha256(filepath):
  h = hashlib.sha256()
  with open(filepath, 'rb') as f:
    while chunk := f.read(65536):
      h.update(chunk)
  return h.hexdigest()

def split_sql_statements(sql_text):
  """
  Splits SQL text into top-level statements without splitting on semicolons
  inside function bodies or dollar-quoted strings ($$ or $tag$).
  """
  statements = []
  n = len(sql_text)
  stmt_start = 0

  in_single_quote = False
  dollar_tag = None
  in_line_comment = False
  in_block_comment = False

  i = 0
  while i < n:
    c = sql_text[i]

    if in_line_comment:
      if c == "\n":
        in_line_comment = False
      i += 1
      continue

    if in_block_comment:
      if c == "*" and i + 1 < n and sql_text[i + 1] == "/":
        in_block_comment = False
        i += 2
        continue
      i += 1
      continue

    if in_single_quote:
      if c == "'":
        if i + 1 < n and sql_text[i + 1] == "'":
          i += 2
          continue
        else:
          in_single_quote = False
      i += 1
      continue

    if dollar_tag is not None:
      if c == "$" and sql_text.startswith(dollar_tag, i):
        i += len(dollar_tag)
        dollar_tag = None
        continue
      i += 1
      continue

    if c == "-" and i + 1 < n and sql_text[i + 1] == "-":
      in_line_comment = True
      i += 2
      continue

    if c == "/" and i + 1 < n and sql_text[i + 1] == "*":
      in_block_comment = True
      i += 2
      continue

    if c == "'":
      in_single_quote = True
      i += 1
      continue

    if c == "$":
      m = re.match(r"^\$[A-Za-z0-9_]*\$", sql_text[i:])
      if m:
        dollar_tag = m.group(0)
        i += len(dollar_tag)
        continue

    if c == ";":
      stmt = sql_text[stmt_start : i + 1].strip()
      if stmt:
        statements.append(stmt)
      stmt_start = i + 1
      i += 1
      continue

    i += 1

  rem = sql_text[stmt_start:].strip()
  if rem:
    statements.append(rem)
  return statements

def validate_schema_only(sql_text, statements):
  """
  Ensures no COPY or top-level INSERT exists outside function bodies.
  """
  for stmt in statements:
    clean = re.sub(r"--.*", "", stmt).strip()
    if clean.upper().startswith("COPY "):
      raise ValueError(f"Security validation failed: COPY statement found: {clean[:80]}")
    if clean.upper().startswith("INSERT INTO ") and not re.search(r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION", clean, re.IGNORECASE):
      raise ValueError(f"Security validation failed: Top-level INSERT found: {clean[:80]}")

def transform_01_public_schema(raw_sql):
  """
  Transforms the pg_dump export into a SQL-editor-compatible transaction script.
  """
  lines = raw_sql.splitlines()
  filtered_lines = []

  # Known pg_dump session configuration variables to convert to SET LOCAL
  SESSION_CONFIG_VARS = {
    'statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout',
    'transaction_timeout', 'client_encoding', 'standard_conforming_strings',
    'check_function_bodies', 'xmloption', 'client_min_messages',
    'row_security', 'default_tablespace', 'default_table_access_method'
  }

  for line in lines:
    stripped = line.strip()
    # Remove psql metacommands
    if stripped.startswith("\\restrict") or stripped.startswith("\\unrestrict"):
      continue

    # Remove managed role DEFAULT PRIVILEGES (FOR ROLE supabase_admin)
    if "ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin" in stripped:
      continue

    # Skip comment on schema public (fails in Supabase SQL editor due to pg_database_owner ownership)
    if stripped.startswith("COMMENT ON SCHEMA public IS"):
      filtered_lines.append("-- [TRANSFORMATION: OMITTED] COMMENT ON SCHEMA public omitted to avoid ownership error on managed database.")
      continue

    # Convert session SET to SET LOCAL for configuration variables only
    m = re.match(r"^SET\s+([a-zA-Z_]+)\s*=", stripped)
    if m and m.group(1).lower() in SESSION_CONFIG_VARS:
      filtered_lines.append(f"SET LOCAL {stripped[4:]}")
      continue

    # Convert set_config search_path is_local to true
    if "SELECT pg_catalog.set_config('search_path', '', false);" in stripped:
      filtered_lines.append("SELECT pg_catalog.set_config('search_path', '', true);")
      continue

    # Convert CREATE SCHEMA public to CREATE SCHEMA IF NOT EXISTS
    if stripped == "CREATE SCHEMA public;":
      filtered_lines.append("CREATE SCHEMA IF NOT EXISTS public;")
      continue

    filtered_lines.append(line)

  body_sql = "\n".join(filtered_lines)

  header = """-- ====================================================================
-- STAGING BASELINE IMPORT: 01_public_schema_baseline.sql
-- TARGET: Fresh Supabase Project 'e17course-staging' ONLY
--
-- PERINGATAN KEAMANAN & INTEGRITAS:
-- 1. Skrip ini HANYA untuk proyek staging baru yang KOSONG ('e17course-staging').
-- 2. DILARANG MENJALANKAN DI DATABASE YANG SUDAH BERISI ATAU DATABASE PRODUKSI!
-- 3. Guard kekosongan skema di bawah TIDAK memverifikasi identitas proyek;
--    pengguna WAJIB memastikan telah memilih project target yang benar di dashboard.
-- 4. Skrip ini mereproduksi skema produksi apa adanya (baseline murni), termasuk
--    kerentanan yang teridentifikasi (RPC publik, view CRM invoker=false, dsb.)
--    untuk tujuan reproduksi dan verifikasi pengujian di lingkungan terisolasi.
-- 5. TIDAK ADA data pengguna, transaksi, atau kredensial rahasia yang diimpor.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 0. SETELAN LOKAL TRANSAKSI (Mencegah kebocoran setelan ke koneksi pool)
-- --------------------------------------------------------------------
SET LOCAL statement_timeout = 0;
SET LOCAL lock_timeout = 0;
SET LOCAL idle_in_transaction_session_timeout = 0;
SET LOCAL transaction_timeout = 0;
SET LOCAL client_encoding = 'UTF8';
SET LOCAL standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', true);
SET LOCAL check_function_bodies = false;
SET LOCAL xmloption = content;
SET LOCAL client_min_messages = warning;
SET LOCAL row_security = off;

-- --------------------------------------------------------------------
-- 1. PRECHECK FAIL-CLOSED: Pastikan skema public benar-benar KOSONG
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_rel_count int;
  v_type_count int;
  v_func_count int;
BEGIN
  -- 1.1 Pastikan tidak ada tabel, view, sequence, atau foreign table buatan di public
  -- (Mengecualikan relasi yang dimiliki/dibuat oleh ekstensi PostgreSQL melalui pg_depend)
  SELECT count(*) INTO v_rel_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_depend d ON d.classid = 'pg_class'::regclass
    AND d.objid = c.oid AND d.deptype = 'e'
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'v', 'm', 'S', 'f', 'p')
    AND d.objid IS NULL;

  IF v_rel_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Skema public sudah memuat % relasi/tabel/view. Migrasi baseline ini HANYA boleh dijalankan pada proyek staging baru yang kosong (fresh e17course-staging)! DILARANG MENJALANKAN DI DATABASE YANG SUDAH BERISI ATAU PRODUCTION!', v_rel_count
      USING ERRCODE = '55000'; -- object_not_in_prerequisite_state
  END IF;

  -- 1.2 Pastikan tipe enum aplikasi belum ada
  SELECT count(*) INTO v_type_count
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public'
    AND t.typname IN (
      'attendance_source', 'certificate_status', 'chat_room_type',
      'enrollment_status', 'material_type', 'question_type',
      'session_format', 'user_role', 'weight_request_status'
    );

  IF v_type_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % tipe enum custom pada skema public. Database target tidak dalam kondisi bersih.', v_type_count
      USING ERRCODE = '55000';
  END IF;

  -- 1.3 Pastikan seluruh fungsi aplikasi (14 fungsi) belum ada di skema public
  SELECT count(*) INTO v_func_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'app_is_admin',
      'app_is_lms_member',
      'app_my_role',
      'confirm_checkout_order',
      'ensure_marketing_profile',
      'generate_certificate_number',
      'get_user_role',
      'guard_users_role',
      'handle_marketing_signup',
      'handle_new_user',
      'sync_curriculum_lms_and_marketing',
      'sync_program_session_to_marketing',
      'update_marketing_leads_updated_at',
      'update_updated_at_column'
    );

  IF v_func_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % fungsi aplikasi pada skema public. Database target tidak bersih.', v_func_count
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 2. EKSTENSI: Pastikan uuid-ossp tersedia di skema extensions
-- --------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

DO $$
BEGIN
  IF to_regprocedure('extensions.uuid_generate_v4()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ekstensi uuid-ossp tidak menyediakan extensions.uuid_generate_v4().'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 3. DDL DEFINISI SKEMA PUBLIK DARI BASELINE PRODUKSI
-- --------------------------------------------------------------------
"""

  # 3. Derive target-default normalization for functions revoked from PUBLIC with no explicit anon GRANT
  revoke_public_matches = re.findall(r"REVOKE\s+ALL\s+ON\s+FUNCTION\s+(public\.[a-zA-Z0-9_]+\s*\([^)]*\))\s+FROM\s+PUBLIC\s*;", raw_sql)
  anon_revokes = []
  for fn_sig in revoke_public_matches:
    escaped_sig = re.escape(fn_sig)
    has_anon_grant = re.search(r"GRANT\s+ALL\s+ON\s+FUNCTION\s+" + escaped_sig + r"\s+TO\s+anon\s*;", raw_sql)
    if not has_anon_grant:
      anon_revokes.append(f"REVOKE ALL ON FUNCTION {fn_sig} FROM anon;")

  anon_revoke_block = ""
  if anon_revokes:
    anon_revoke_block = (
      "\n-- --------------------------------------------------------------------\n"
      "-- NORMALISASI HAK AKSES DEFAULT TARGET (TARGET-DEFAULT NORMALIZATION):\n"
      "-- Pada instance Supabase baru, default privileges sering memberikan hak\n"
      "-- EXECUTE ke peran 'anon' untuk setiap fungsi baru di skema public.\n"
      "-- Dump produksi mencatat bahwa 4 fungsi terbatas berikut HANYA memiliki\n"
      "-- izin untuk postgres, authenticated, dan service_role (tanpa peran anon).\n"
      "-- Mencabut hak dari PUBLIC tidak mencabut hak warisan default anon di Supabase.\n"
      "-- Oleh karena itu, hak eksekusi anon secara eksplisit dicabut untuk 4 fungsi ini\n"
      "-- agar mereproduksi ACL produksi yang sebenarnya.\n"
      "-- --------------------------------------------------------------------\n"
      + "\n".join(anon_revokes) + "\n"
    )

  footer = """

-- --------------------------------------------------------------------
-- CATATAN TRANSFORMASI HAK AKSES DEFAULT (DEFAULT PRIVILEGES):
-- Perintah default privileges untuk peran internal terkelola (supabase_admin)
-- dihapus karena peran tersebut tidak dapat diubah oleh pengguna 'postgres'
-- di SQL Editor Supabase.
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres dipertahankan penuh di atas.
-- --------------------------------------------------------------------
""" + anon_revoke_block + """
COMMIT;
"""

  start_idx = body_sql.find("CREATE TYPE public.attendance_source")
  if start_idx == -1:
    raise ValueError("Could not find start marker 'CREATE TYPE public.attendance_source' in dump.")

  transformed = header + body_sql[start_idx:] + footer
  return transformed

def extract_and_validate_auth_triggers(preflight_csv_path):
  """
  Extracts and strictly validates the 2 auth.users triggers from preflight CSV.
  Fails closed if unexpected extra, missing, or disabled auth triggers exist.
  """
  auth_triggers = []
  with open(preflight_csv_path, 'r', encoding='utf-8-sig') as f:
    for row in csv.DictReader(f):
      if row.get('category') == 'trigger_definition':
        d = json.loads(row['detail'])
        if d.get('table_schema') == 'auth' and d.get('table_name') == 'users':
          auth_triggers.append(d)

  trigger_names = {t.get('trigger_name') for t in auth_triggers}
  expected_names = {'on_auth_user_created', 'on_marketing_signup'}

  if len(auth_triggers) != 2 or trigger_names != expected_names:
    raise ValueError(f"Preflight auth trigger validation failed: expected {expected_names}, found {trigger_names}")

  for t in auth_triggers:
    t_name = t.get('trigger_name')
    if t.get('tgenabled') != 'O':
      raise ValueError(f"Trigger {t_name} on auth.users is not enabled (tgenabled='{t.get('tgenabled')}').")
    if t.get('timing_type') != 5:
      raise ValueError(f"Trigger {t_name} must be AFTER INSERT FOR EACH ROW (tgtype=5).")
    if t.get('function_schema') != 'public':
      raise ValueError(f"Trigger {t_name} function is not in public schema: {t.get('function_schema')}")
    if t_name == 'on_auth_user_created' and t.get('function_name') != 'handle_new_user':
      raise ValueError(f"Unexpected function for on_auth_user_created: {t.get('function_name')}")
    if t_name == 'on_marketing_signup' and t.get('function_name') != 'handle_marketing_signup':
      raise ValueError(f"Unexpected function for on_marketing_signup: {t.get('function_name')}")

  return sorted(auth_triggers, key=lambda x: x['trigger_name'])

def extract_and_validate_storage_policies(policies_csv_path):
  """
  Extracts and strictly validates the 28 storage.objects policies from policies CSV.
  Fails closed if policy count != 28 or invalid commands/permissive flags.
  """
  storage_policies = []
  with open(policies_csv_path, 'r', encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
      if r.get('category') == 'policy' and r.get('object_name', '').startswith('storage.objects'):
        name = r['object_name'].replace('storage.objects.', '')
        d = json.loads(r['detail'])
        cmd = d.get('cmd')
        permissive = d.get('permissive')
        if permissive != 'PERMISSIVE':
          raise ValueError(f"Storage policy {name} has unexpected permissive mode: {permissive}")
        if cmd not in ('SELECT', 'INSERT', 'UPDATE', 'DELETE'):
          raise ValueError(f"Storage policy {name} has invalid command: {cmd}")

        roles = d.get('roles')
        if not isinstance(roles, list) or not roles or any(not isinstance(r, str) or not r or '\x00' in r for r in roles):
          raise ValueError(f"Storage policy {name} must specify nonempty valid roles.")

        storage_policies.append({
          'name': name,
          'cmd': cmd,
          'roles': roles,
          'qual': d.get('qual'),
          'with_check': d.get('with_check'),
        })

  if len(storage_policies) != 28:
    raise ValueError(f"Storage policy validation failed: expected exactly 28 policies, found {len(storage_policies)}")

  storage_policies.sort(key=lambda p: (p['name'], p['cmd']))
  return storage_policies

def generate_02_auth_storage(auth_triggers, storage_policies):
  """
  Generates 02_auth_storage_baseline.sql with verified triggers and storage policies.
  """
  sql_parts = ["""-- ====================================================================
-- STAGING BASELINE IMPORT: 02_auth_storage_baseline.sql
-- TARGET: Fresh Supabase Project 'e17course-staging' ONLY
--
-- KONTEN METADATA TAMBAHAN:
-- 1. Pemicu Kustom auth.users (on_auth_user_created & on_marketing_signup).
-- 2. Bucket Storage Uji Staging 'payment-proofs' (Private, 5MB limit).
-- 3. Kebijakan Row Level Security (RLS) storage.objects dari baseline (28 policies).
--
-- PERINGATAN:
-- - Jalankan HANYA SETELAH 01_public_schema_baseline.sql berhasil di-commit.
-- - Mengharuskan tabel public.users ada dan tabel auth.users serta public.users KOSONG.
-- - DILARANG MENJALANKAN DI DATABASE YANG SUDAH MEMILIKI AKUN PENGGUNA ATAU PRODUKSI!
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 1. PRECHECK FAIL-CLOSED: Validasi Kondisi Fresh Staging
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_auth_count int;
  v_public_user_count int;
  v_existing_storage_policies int;
  v_existing_storage_objects int;
BEGIN
  -- 1.1 Pastikan 01_public_schema_baseline.sql sudah dijalankan
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel public.users belum ada. Pastikan 01_public_schema_baseline.sql telah berhasil dijalankan terlebih dahulu!'
      USING ERRCODE = '55000';
  END IF;

  -- 1.2 Pastikan fungsi trigger auth sudah tersedia di skema public
  IF to_regprocedure('public.handle_new_user()') IS NULL OR to_regprocedure('public.handle_marketing_signup()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi trigger public.handle_new_user() atau public.handle_marketing_signup() tidak ditemukan.'
      USING ERRCODE = '55000';
  END IF;

  -- 1.3 Pastikan auth.users KOSONG (tanpa akun pengguna apa pun)
  SELECT count(*) INTO v_auth_count FROM auth.users;
  IF v_auth_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan akun pengguna di auth.users (% akun). Skrip ini hanya untuk lingkungan staging baru yang bersih!', v_auth_count
      USING ERRCODE = '55000';
  END IF;

  -- 1.4 Pastikan public.users KOSONG
  SELECT count(*) INTO v_public_user_count FROM public.users;
  IF v_public_user_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan data pengguna di public.users (% baris). Database target tidak bersih!', v_public_user_count
      USING ERRCODE = '55000';
  END IF;

  -- 1.5 Pastikan pemicu kustom pada auth.users belum ada
  IF EXISTS (
    SELECT 1 FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
      AND tg.tgname IN ('on_auth_user_created', 'on_marketing_signup')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger kustom pada auth.users sudah ada.'
      USING ERRCODE = '55000';
  END IF;

  -- 1.6 Pastikan bucket storage payment-proofs belum ada
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'payment-proofs') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Bucket storage payment-proofs sudah ada.'
      USING ERRCODE = '55000';
  END IF;

  -- 1.7 Pastikan TIDAK ADA kebijakan RLS pada storage.objects yang sudah ada
  SELECT count(*) INTO v_existing_storage_policies
  FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects';
  IF v_existing_storage_policies > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % kebijakan RLS pada storage.objects yang sudah ada. Skrip ini hanya boleh dijalankan jika storage.objects belum memiliki kebijakan buatan.', v_existing_storage_policies
      USING ERRCODE = '55000';
  END IF;

  -- 1.8 Pastikan tabel storage.objects KOSONG
  SELECT count(*) INTO v_existing_storage_objects
  FROM storage.objects;
  IF v_existing_storage_objects > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % objek berkas pada storage.objects. Database staging target tidak bersih!', v_existing_storage_objects
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 2. PEMICU KUSTOM PADA auth.users (DIVERIFIKASI DARI PREFLIGHT PRODUKSI)
-- --------------------------------------------------------------------"""]

  for t in auth_triggers:
    t_name = t['trigger_name']
    fn_name = t['function_name']
    sql_parts.append(f"""CREATE TRIGGER {t_name}
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.{fn_name}();""")

  sql_parts.append("""-- --------------------------------------------------------------------
-- 3. BUCKET STORAGE UJI STAGING: payment-proofs
--
-- CATATAN METADATA:
-- Konfigurasi bucket ini adalah TEST CONFIG untuk lingkungan staging:
-- Private (public = false), batas ukuran berkas 5MB (5242880 bytes),
-- MIME types: image/png, image/jpeg, application/pdf.
-- File atau objek storage produksi TIDAK DISALIN ke staging.
-- Bucket lain yang direferensikan dalam policy (avatars, bulk-imports, dll.)
-- didokumentasikan sebagai baseline eksternal parsial (belum diprovisi).
-- --------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'application/pdf']
);

-- --------------------------------------------------------------------
-- 4. KEBIJAKAN ROW LEVEL SECURITY (RLS) storage.objects (28 KEBIJAKAN)
-- --------------------------------------------------------------------""")

  for p in storage_policies:
    safe_name = p['name'].replace('"', '""')
    cmd = p['cmd'].upper()
    roles = p['roles']
    role_parts = []
    for r in roles:
      if r.lower() == 'public':
        role_parts.append('public')
      else:
        role_parts.append('"' + r.replace('"', '""') + '"')
    role_str = ", ".join(role_parts) if role_parts else "public"

    qual = p['qual']
    with_check = p['with_check']

    stmt = f'CREATE POLICY "{safe_name}"\n  ON storage.objects FOR {cmd}\n  TO {role_str}'
    if qual:
      stmt += f'\n  USING ({qual})'
    if with_check:
      stmt += f'\n  WITH CHECK ({with_check})'
    stmt += ';'
    sql_parts.append(stmt)

  sql_parts.append("""
COMMIT;
""")

  return "\n\n".join(sql_parts)

def generate_03_verify():
  """
  Generates 03_verify_baseline.sql:
  Single result-set read-only verification query for the staging baseline.
  Contains 16 PASS/FAIL verification checks and 2 informational INFO rows.
  """
  return """-- ====================================================================
-- STAGING BASELINE VERIFIKASI: 03_verify_baseline.sql
-- TARGET: Supabase Project 'e17course-staging'
--
-- SIFAT: 100% READ-ONLY (Tepat satu kueri SELECT murni, zero mutations)
-- HASIL: TEPAT SATU RESULT SET dengan kolom:
--        category, metric_name, expected_value, actual_value, match_status, detail
--
-- KRITERIA KELULUSAN STAGING BASELINE:
-- - 0 baris dengan match_status = 'FAIL'.
-- - 16 metrik bertanda status 'PASS'.
-- - 2 metrik sistem bertanda status 'INFO' (informational: version & extensions).
-- ====================================================================

WITH metrics AS (
  -- 1. Enum Types (Expected: 9)
  SELECT
    'schema_objects'::text AS category,
    'enums_count'::text AS metric_name,
    '9'::text AS expected_value,
    (SELECT count(*)::text FROM pg_type t
     JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public'
       AND t.typname IN (
         'attendance_source', 'certificate_status', 'chat_room_type',
         'enrollment_status', 'material_type', 'question_type',
         'session_format', 'user_role', 'weight_request_status'
       )) AS actual_value,
    'Enum types di skema public'::text AS description

  UNION ALL

  -- 2. Tables in public (Expected: 46)
  SELECT
    'schema_objects',
    'public_tables_count',
    '46',
    (SELECT count(*)::text FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'),
    'Tabel fisik pada skema public'

  UNION ALL

  -- 3. Views in public (Expected: 1 - marketing_leads_crm)
  SELECT
    'schema_objects',
    'public_views_count',
    '1',
    (SELECT count(*)::text FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'v'),
    'SQL view marketing_leads_crm'

  UNION ALL

  -- 4. Functions in public (Expected: 14)
  SELECT
    'schema_objects',
    'public_functions_count',
    '14',
    (SELECT count(*)::text FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'),
    'Fungsi database pada skema public'

  UNION ALL

  -- 5. RLS Policies on public tables (Expected: 155)
  SELECT
    'security_policies',
    'public_policies_count',
    '155',
    (SELECT count(*)::text FROM pg_policies WHERE schemaname = 'public'),
    'Row Level Security policies pada tabel public'

  UNION ALL

  -- 6. Triggers on public tables (Expected: 5 non-internal)
  SELECT
    'triggers',
    'public_triggers_count',
    '5',
    (SELECT count(*)::text FROM pg_trigger tg
     JOIN pg_class c ON c.oid = tg.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND NOT tg.tgisinternal),
    'Pemicu non-internal pada tabel public'

  UNION ALL

  -- 7. Triggers on auth.users (Expected: 2)
  SELECT
    'triggers',
    'auth_triggers_count',
    '2',
    (SELECT count(*)::text FROM pg_trigger tg
     JOIN pg_class c ON c.oid = tg.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'auth' AND c.relname = 'users'
       AND tg.tgname IN ('on_auth_user_created', 'on_marketing_signup')),
    'Pemicu kustom pada tabel auth.users'

  UNION ALL

  -- 8. Storage RLS Policies (Expected: 28 on storage.objects)
  SELECT
    'security_policies',
    'storage_policies_count',
    '28',
    (SELECT count(*)::text FROM pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects'),
    'Kebijakan RLS pada tabel storage.objects'

  UNION ALL

  -- 9. Storage Bucket Test (Expected: 1 bucket 'payment-proofs')
  SELECT
    'storage',
    'payment_proofs_bucket_exists',
    '1',
    (SELECT count(*)::text FROM storage.buckets WHERE id = 'payment-proofs'),
    'Bucket storage uji staging payment-proofs'

  UNION ALL

  -- 10. Storage Objects Count (Expected: 0 on fresh staging)
  SELECT
    'storage',
    'storage_objects_rows',
    '0',
    (SELECT count(*)::text FROM storage.objects),
    'Jumlah berkas pada storage.objects (wajib 0 pada baseline awal)'

  UNION ALL

  -- 11. Auth Users Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'auth_users_rows',
    '0',
    (SELECT count(*)::text FROM auth.users),
    'Jumlah akun pada auth.users (wajib 0 pada baseline awal)'

  UNION ALL

  -- 12. Public Users Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'public_users_rows',
    '0',
    (SELECT count(*)::text FROM public.users),
    'Jumlah baris data pada public.users (wajib 0 pada baseline awal)'

  UNION ALL

  -- 13. Checkout Orders Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'checkout_orders_rows',
    '0',
    (SELECT count(*)::text FROM public.checkout_orders),
    'Jumlah baris data pada public.checkout_orders'

  UNION ALL

  -- 14. Marketing Leads Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'marketing_leads_rows',
    '0',
    (SELECT count(*)::text FROM public.marketing_leads),
    'Jumlah baris data pada public.marketing_leads'

  UNION ALL

  -- 15. Enrollments Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'enrollments_rows',
    '0',
    (SELECT count(*)::text FROM public.enrollments),
    'Jumlah baris data pada public.enrollments'

  UNION ALL

  -- 16. Video Access Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'video_access_rows',
    '0',
    (SELECT count(*)::text FROM public.video_access),
    'Jumlah baris data pada public.video_access'

  UNION ALL

  -- 17. Database Server Version (Informational)
  SELECT
    'system_info',
    'postgresql_version',
    'INFO',
    split_part(version(), ' ', 2),
    version()

  UNION ALL

  -- 18. Installed Extensions (Informational)
  SELECT
    'system_info',
    'extensions_installed',
    'INFO',
    (SELECT count(*)::text FROM pg_extension),
    (SELECT string_agg(extname, ', ' ORDER BY extname) FROM pg_extension)
)
SELECT
  category,
  metric_name,
  expected_value,
  actual_value,
  CASE
    WHEN expected_value = 'INFO' THEN 'INFO'
    WHEN expected_value = actual_value THEN 'PASS'
    ELSE 'FAIL'
  END AS match_status,
  jsonb_build_object(
    'description', description,
    'expected', expected_value,
    'actual', actual_value
  ) AS detail
FROM metrics
ORDER BY
  CASE category
    WHEN 'schema_objects' THEN 1
    WHEN 'security_policies' THEN 2
    WHEN 'triggers' THEN 3
    WHEN 'storage' THEN 4
    WHEN 'data_cleanliness' THEN 5
    ELSE 6
  END,
  metric_name;
"""

def generate_readme():
  """
  Generates docs/staging/README.md.
  """
  return """# PANDUAN IMPOR BASELINE STAGING: E17 COURSE

**Dokumen**: Panduan Langkah demi Langkah Eksekusi Baseline Staging  
**Sasaran Lingkungan**: Proyek Supabase **`e17course-staging`** BARU & BERSIH (FRESH STAGING ONLY)  
**Tujuan**: Mereproduksi skema baseline produksi secara persis di lingkungan staging terisolasi agar pengujian perbaikan keamanan (Fase 1 dan Fase 2) dapat dilakukan tanpa risiko merusak database produksi.

---

## 1. PERINGATAN PENTING & BATASAN KEAMANAN

1. **DILARANG MENJALANKAN DI PRODUKSI**:
   Skrip di dalam direktori `docs/staging/` dirancang khusus untuk proyek staging yang baru dibuat. Guard kekosongan di dalam skrip akan menggagalkan eksekusi jika database target sudah memiliki tabel aplikasi, namun **pengguna tetap wajib memeriksa secara manual bahwa proyek yang aktif di dashboard Supabase adalah `e17course-staging`**, bukan proyek produksi.
2. **BASELINE MEMUAT KERENTANAN ASLI PRODUKSI SECARA SENGAJA**:
   Baseline ini mereproduksi kondisi awal produksi apa adanya, termasuk:
   - RPC `public.sync_curriculum_lms_and_marketing` yang masih dapat dieksekusi publik tanpa guard peran admin.
   - Pemicu signup yang belum menangani sinkronisasi peran CRM secara tuntas.
   - Kebijakan RLS `payment_accounts` yang mengizinkan ALL bagi pengguna login.
   - Kebijakan `storage.objects` yang masih terbuka untuk seluruh akun login.
   **Dilarang memasukkan akun atau data pengguna riil ke lingkungan staging ini sebelum seluruh migrasi perbaikan diaplikasikan!**
3. **TIDAK ADA DATA PENGGUNA ATAU KREDENSIAL YANG DIIMPOR**:
   Skrip baseline hanya memuat skema (tabel, enum, view, fungsi, indeks, trigger, RLS policy). Tidak ada baris tabel pengguna (`public.users`, `auth.users`), pesanan, slip pembayaran, atau token rahasia yang disalin dari produksi.
4. **BATASAN SQL EDITOR & PERILAKU TRANSAKSI ATOMIK**:
   Berkas `01_public_schema_baseline.sql` berukuran ~149 KB (terdiri atas 46 tabel dan 155 kebijakan RLS). Kemampuan Supabase SQL Editor mengeksekusi berkas besar bervariasi bergantung pada latensi jaringan dan batas editor browser:
   - Coba jalankan seluruh skrip sekaligus dalam satu tab.
   - Jika terjadi batas memori editor browser atau timeout, laporkan error kepada koordinator dan **JANGAN mencoba menjalankan potongan parsial secara mandiri**.
   - Seluruh perintah diapit `BEGIN; ... COMMIT;`. Jika terjadi error sintaks atau precheck gagal, transaksi PostgreSQL menjadi *aborted* dan perubahan tidak dapat di-commit. `ROLLBACK;` membatalkan transaksi tersebut; ini bukan perintah menyimpan perubahan. Jangan menganggap server pool otomatis melakukan pembersihan tanpa verifikasi.
5. **STATUS LINGKUNGAN BUKAN REPLIKA PENUH SISTEM**:
   Keberhasilan eksekusi baseline skema dan storage policy **TIDAK serta-merta berarti lingkungan produksi terklon 100%**. Objek berkas fisik dan konfigurasi bucket eksternal lain (`avatars`, `bulk-imports`, `certificates`, dsb.) tidak diprovisi dalam fase ini kecuali bucket uji `payment-proofs`.

---

## 2. URUTAN LANGKAH EKSEKUSI DI SUPABASE SQL EDITOR

Pastikan Anda telah masuk ke dashboard Supabase pada proyek **`e17course-staging`**.

### Langkah 1: Eksekusi `01_public_schema_baseline.sql`
1. Buka menu **SQL Editor** pada proyek `e17course-staging`.
2. Buat tab kueri baru dan salin seluruh isi berkas:
   `docs/staging/01_public_schema_baseline.sql`
3. Klik tombol **Run**.
4. **Verifikasi Hasil**:
   - Pastikan muncul pesan sukses: `Success. No rows returned` (atau hasil commit transaksi).
   - Jika muncul error `PRECHECK GAGAL`, pastikan skema `public` belum memuat tabel apa pun.

### Langkah 2: Eksekusi `02_auth_storage_baseline.sql`
1. Setelah Langkah 1 berhasil di-commit, buat tab kueri baru.
2. Salin seluruh isi berkas:
   `docs/staging/02_auth_storage_baseline.sql`
3. Klik tombol **Run**.
4. **Verifikasi Hasil**:
   - Skrip akan memverifikasi bahwa `public.users` sudah ada, `auth.users` dan `public.users` masih berstatus 0 baris, lalu memasang 2 trigger pada `auth.users`, membuat bucket uji `payment-proofs`, dan memulihkan 28 kebijakan RLS pada `storage.objects`.

### Langkah 3: Eksekusi Verifikasi Read-Only `03_verify_baseline.sql`
1. Buka tab kueri baru.
2. Salin seluruh isi berkas:
   `docs/staging/03_verify_baseline.sql`
3. Klik tombol **Run**.
4. **Kriteria Kelulusan Verifikasi**:
   Periksa kolom `match_status` pada hasil kueri:
   - **0 baris FAIL** (tidak boleh ada satupun baris bertanda `FAIL`).
   - 16 metrik bertanda status **`PASS`**:
     - `enums_count`: 9
     - `public_tables_count`: 46
     - `public_views_count`: 1 (`marketing_leads_crm`)
     - `public_functions_count`: 14
     - `public_policies_count`: 155
     - `public_triggers_count`: 5
     - `auth_triggers_count`: 2
     - `storage_policies_count`: 28
     - `payment_proofs_bucket_exists`: 1
     - `storage_objects_rows`: 0
     - Seluruh baris tabel bisnis (`auth_users`, `public_users`, `checkout_orders`, `marketing_leads`, `enrollments`, `video_access`): **0**.
   - 2 metrik sistem bertanda status **`INFO`** (`postgresql_version`, `extensions_installed`).

---

## 3. HASIL VERIFIKASI OFFLINE & BATASAN PENGUJIAN

Pengujian integritas terhadap berkas-berkas baseline ini dijalankan secara offline menggunakan modul uji Python:
- Perintah eksekusi uji paritas eksternal:
  ```bash
  STAGING_DUMP_PATH="/path/to/dump.sql" \\
  STAGING_PREFLIGHT_PATH="/path/to/preflight.csv" \\
  STAGING_POLICIES_PATH="/path/to/policies.csv" \\
  python3 tests/test_staging_baseline.py
  ```
- **Batasan Evaluasi**: Pengujian offline memvalidasi struktur teks, integritas leksikal, regex, tokenisasi pernyataan SQL, dan paritas karakter demi karakter dari 14 badan fungsi. **Pengujian ini tidak mengeksekusi pernyataan DDL ke mesin PostgreSQL live**, sehingga evaluasi runtime aktual akan terjadi pada Langkah 1-3 di atas di Supabase SQL Editor staging.
"""

def main():
  parser = argparse.ArgumentParser(description="Generate staging baseline import artifacts.")
  parser.add_argument("--dump", help="Path to production schema dump SQL file")
  parser.add_argument("--preflight", help="Path to preflight CSV file")
  parser.add_argument("--policies", help="Path to snippet/policies CSV file")
  parser.add_argument("--output-dir", default="docs/staging", help="Output directory for generated artifacts")
  args = parser.parse_args()

  dump_path = args.dump or os.environ.get("STAGING_DUMP_PATH")
  preflight_path = args.preflight or os.environ.get("STAGING_PREFLIGHT_PATH")
  policies_path = args.policies or os.environ.get("STAGING_POLICIES_PATH")
  output_dir = args.output_dir

  # Enforce strict input validation: FAIL CLOSED if any input path is missing
  missing = []
  if not dump_path:
    missing.append("--dump (or STAGING_DUMP_PATH)")
  if not preflight_path:
    missing.append("--preflight (or STAGING_PREFLIGHT_PATH)")
  if not policies_path:
    missing.append("--policies (or STAGING_POLICIES_PATH)")

  if missing:
    sys.stderr.write(f"Error: Missing required input paths: {', '.join(missing)}.\nProvide CLI arguments or explicit environment variables.\n")
    sys.exit(1)

  for p, label in [(dump_path, "Dump"), (preflight_path, "Preflight"), (policies_path, "Policies")]:
    if not os.path.isfile(p):
      sys.stderr.write(f"Error: {label} file not found or not accessible: {p}\n")
      sys.exit(1)

  # 1. Validate dump input BEFORE writing anything
  print(f"[1/5] Validating production dump: {os.path.basename(dump_path)}")
  with open(dump_path, 'r', encoding='utf-8') as f:
    raw_dump = f.read()

  stmts = split_sql_statements(raw_dump)
  validate_schema_only(raw_dump, stmts)

  types = [s for s in stmts if re.search(r"CREATE\s+TYPE\s+public\.", s, re.IGNORECASE)]
  tables = [s for s in stmts if re.search(r"CREATE\s+TABLE\s+public\.", s, re.IGNORECASE)]
  views = [s for s in stmts if re.search(r"CREATE\s+VIEW\s+public\.", s, re.IGNORECASE)]
  funcs = [s for s in stmts if re.search(r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.", s, re.IGNORECASE)]
  policies = [s for s in stmts if re.search(r"CREATE\s+POLICY\s+", s, re.IGNORECASE)]
  triggers = [s for s in stmts if re.search(r"CREATE\s+TRIGGER\s+", s, re.IGNORECASE)]

  if len(types) != 9 or len(tables) != 46 or len(views) != 1 or len(funcs) != 14 or len(policies) != 155 or len(triggers) != 5:
    sys.stderr.write(f"Error: Dump counts validation failed. Found: {len(types)} enums, {len(tables)} tables, {len(views)} views, {len(funcs)} functions, {len(policies)} policies, {len(triggers)} triggers.\n")
    sys.exit(1)

  # 2. Validate preflight auth triggers BEFORE writing anything
  print(f"[2/5] Validating preflight auth triggers: {os.path.basename(preflight_path)}")
  auth_triggers = extract_and_validate_auth_triggers(preflight_path)

  # 3. Validate storage policies BEFORE writing anything
  print(f"[3/5] Validating storage policies: {os.path.basename(policies_path)}")
  storage_policies = extract_and_validate_storage_policies(policies_path)

  # All validations passed! Now create output directory and generate artifacts
  os.makedirs(output_dir, exist_ok=True)

  print(f"[4/5] Generating SQL scripts in: {output_dir}")
  transformed_01 = transform_01_public_schema(raw_dump)
  path_01 = os.path.join(output_dir, "01_public_schema_baseline.sql")
  with open(path_01, 'w', encoding='utf-8') as f:
    f.write(transformed_01)

  transformed_02 = generate_02_auth_storage(auth_triggers, storage_policies)
  path_02 = os.path.join(output_dir, "02_auth_storage_baseline.sql")
  with open(path_02, 'w', encoding='utf-8') as f:
    f.write(transformed_02)

  transformed_03 = generate_03_verify()
  path_03 = os.path.join(output_dir, "03_verify_baseline.sql")
  with open(path_03, 'w', encoding='utf-8') as f:
    f.write(transformed_03)

  readme_content = generate_readme()
  path_readme = os.path.join(output_dir, "README.md")
  with open(path_readme, 'w', encoding='utf-8') as f:
    f.write(readme_content)

  print(f"[5/5] Generating manifest.json")
  manifest = {
    "source_inputs": {
      "dump": {
        "filename": os.path.basename(dump_path),
        "sha256": compute_sha256(dump_path),
        "size_bytes": os.path.getsize(dump_path),
        "counts": {
          "enums": len(types),
          "tables": len(tables),
          "views": len(views),
          "functions": len(funcs),
          "policies": len(policies),
          "triggers": len(triggers),
        }
      },
      "preflight": {
        "filename": os.path.basename(preflight_path),
        "sha256": compute_sha256(preflight_path),
        "auth_triggers_count": len(auth_triggers),
      },
      "snippet_policies": {
        "filename": os.path.basename(policies_path),
        "sha256": compute_sha256(policies_path),
        "storage_policies_count": len(storage_policies),
      }
    },
    "generated_artifacts": {
      "01_public_schema_baseline.sql": {
        "sha256": compute_sha256(path_01),
        "size_bytes": os.path.getsize(path_01),
        "target": "fresh e17course-staging",
        "precheck": "fail-closed if public relations > 0 or 14 app functions present",
      },
      "02_auth_storage_baseline.sql": {
        "sha256": compute_sha256(path_02),
        "size_bytes": os.path.getsize(path_02),
        "target": "fresh e17course-staging",
        "precheck": "fail-closed if public.users missing, auth.users > 0, public.users > 0, or any storage.objects policies exist",
      },
      "03_verify_baseline.sql": {
        "sha256": compute_sha256(path_03),
        "size_bytes": os.path.getsize(path_03),
        "type": "read-only single result-set verification",
      },
      "README.md": {
        "sha256": compute_sha256(path_readme),
        "size_bytes": os.path.getsize(path_readme),
      }
    }
  }

  path_manifest = os.path.join(output_dir, "manifest.json")
  with open(path_manifest, 'w', encoding='utf-8') as f:
    json.dump(manifest, f, indent=2)

  print("Done! All staging baseline import artifacts generated successfully.")

if __name__ == '__main__':
  main()
