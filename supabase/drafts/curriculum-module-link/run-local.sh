#!/usr/bin/env bash
# Private Unix socket in a fresh, networkless disposable PostgreSQL 17 container.
set -euo pipefail
if [[ $# != 1 || ! "$1" =~ ^--(baseline|red|local-dummy-only|shared-red|shared-baseline)$ ]]; then
  echo 'Usage: bash run-local.sh --baseline|--red|--local-dummy-only|--shared-red|--shared-baseline' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")"
{
  printf '\\echo synthetic legacy prerequisites\n'
  cat local-fixture.sql
  printf '\\echo phase3 foundation\n'
  cat ../marketing-checkout-phase3/04_foundation.sql
  printf '\\echo installed admin module authoring migration\n'
  cat ../../migrations/20261113150102_admin_module_authoring_security_v1.sql
  printf '\\echo installed blueprint trigger and guarded curriculum sync body\n'
  cat ../../migrations/20261015000005_fix_curriculum_triplication.sql
  cat ../../migrations/20261019000002_marketing_rpc_security.sql
  printf '\\echo baseline authoring regression\n'
  cat ../admin-module-authoring-security/local-regression.sql
  SHARED=../../../.superpowers/sdd/2026-11-28-kurikulum-modul-paket-1/shared-rollout
  if [[ "$1" == --shared-red || "$1" == --shared-baseline ]]; then
    printf '\\echo captured shared sync definition\n'
    cat "$SHARED/before-sync_definition.sql"
  fi
  if [[ "$1" == --shared-red ]]; then
    printf '\\echo 01 draft against captured sync body (expected to fail)\n'
    cat 01_apply.sql
  fi
  if [[ "$1" == --shared-baseline ]]; then
    cat <<'SQL'
CREATE SCHEMA zz_snap;
CREATE TABLE zz_snap.fn AS SELECT p.oid::regprocedure::text AS sig, p.prosrc, p.proacl::text AS acl, p.proowner::regrole::text AS owner,
  p.prosecdef, p.proconfig, pg_get_functiondef(p.oid) AS def FROM pg_proc p WHERE p.oid IN (
  'public.sync_curriculum_lms_and_marketing(uuid,text)'::regprocedure,'public.admin_list_course_modules_v1(uuid)'::regprocedure,
  'public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean)'::regprocedure);
SQL
    printf '\\echo 02 shared apply\n'
    cat 02_shared_apply.sql
    printf '\\echo 03 shared rollback\n'
    cat 03_shared_rollback.sql
    cat <<'SQL'
\echo post-rollback baseline equality (bodies, ACL, owner, attributes, definitions)
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(s.sig,', ') INTO bad FROM zz_snap.fn s LEFT JOIN pg_proc p ON p.oid=s.sig::regprocedure
    WHERE p.oid IS NULL OR p.prosrc IS DISTINCT FROM s.prosrc OR p.proacl::text IS DISTINCT FROM s.acl
      OR p.proowner::regrole::text IS DISTINCT FROM s.owner OR p.prosecdef IS DISTINCT FROM s.prosecdef
      OR p.proconfig IS DISTINCT FROM s.proconfig OR pg_get_functiondef(p.oid) IS DISTINCT FROM s.def;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Rollback did not restore captured baseline: %', bad; END IF;
  IF (SELECT count(*) FROM zz_snap.fn)<>3 THEN RAISE EXCEPTION 'snapshot incomplete'; END IF;
  IF (SELECT prosrc FROM zz_snap.fn WHERE sig LIKE '%sync_curriculum%') NOT LIKE '%'||chr(13)||chr(10)||'%' THEN RAISE EXCEPTION 'captured sync lost CRLF'; END IF;
  IF to_regclass('public.curriculum_module_push_permits') IS NOT NULL
    OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.course_module_lessons'::regclass AND attname='curriculum_source_id' AND NOT attisdropped)
    OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('valid_curriculum_module_video_v1',
      'guard_curriculum_module_source_v1','push_linked_curriculum_module_source_v1','guard_curriculum_module_unpublish_v1',
      'admin_set_curriculum_module_v1','admin_save_linked_curriculum_module_lesson_v1'))
    OR EXISTS (SELECT 1 FROM pg_constraint WHERE conname IN ('curriculum_id_program_unique','curriculum_lesson_source_unique',
      'fk_module_lesson_curriculum_source','curriculum_lesson_no_separate_url'))
    OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('trg_guard_curriculum_module_source','trg_guard_curriculum_module_unpublish')) THEN
    RAISE EXCEPTION 'Rollback left feature objects behind';
  END IF;
END $$;
SELECT 'SHARED_ROLLBACK_BASELINE_OK';
SQL
    printf '\\echo 02 re-apply after rollback\n'
    cat 02_shared_apply.sql
    printf '\\echo curriculum-module regression on 02\n'
    cat local-regression.sql
    printf '\\echo 03 must abort while linked placements exist\n'
    cat <<'SQL'
\set ON_ERROR_STOP off
SQL
    cat 03_shared_rollback.sql
    cat <<'SQL'
ROLLBACK;
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.course_module_lessons WHERE curriculum_source_id IS NOT NULL)
    OR to_regclass('public.curriculum_module_push_permits') IS NULL THEN
    RAISE EXCEPTION '03 did not abort with linked placements present';
  END IF;
END $$;
SELECT 'SHARED_03_ABORT_WITH_LINKS_OK';
SQL
  fi
  if [[ "$1" == --local-dummy-only ]]; then
    printf '\\echo curriculum-module draft\n'
    cat 01_apply.sql
  fi
  if [[ "$1" == --red ]] || [[ "$1" == --local-dummy-only ]]; then
    printf '\\echo curriculum-module regression\n'
    cat local-regression.sql
  fi
} | env -i PATH=/usr/bin:/bin HOME="$HOME" podman run --rm -i --pull=never --network=none \
    --tmpfs /fixture:rw,mode=1777 --tmpfs /var/lib/postgresql/data:rw,mode=1777 \
    --entrypoint bash 140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4 -ec '
      gosu postgres initdb -D /fixture/data --no-instructions -A trust >/dev/null
      gosu postgres pg_ctl -D /fixture/data -o "-c listen_addresses= -k /fixture" -l /fixture/log -w start >/dev/null
      export PGHOST=/fixture PGUSER=postgres PGDATABASE=postgres
      createdb e17_module_authoring
      psql -X -q -d e17_module_authoring -v ON_ERROR_STOP=1
    '
