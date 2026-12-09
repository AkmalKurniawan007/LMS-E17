#!/usr/bin/env bash
# Prove platform-delegated policy DDL on the actual Supabase Postgres image, without touching any shared DB.
set -euo pipefail
source "$(dirname -- "$0")/run-isolated.sh"
db=e17-bootcamp-docs-storage-role-$$
trap 'bounded podman stop --time 2 "$db" </dev/null >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
both='{"postgres":["storage.buckets","storage.objects"]}'
bounded podman run --rm --detach --network none --pull never --name "$db" --user postgres --entrypoint sh \
  -e PGDATA=/tmp/e17-policy-db -e PGHOST=/tmp/e17-policy-db docker.io/supabase/postgres:17.12.0.006 -ec '
  initdb -U bootstrap -A trust >/dev/null
  printf "supautils.policy_grants = '\''%s'\''\n" "$1" > "$PGDATA/delegate.conf"
  printf "%s\n" "include = '\''delegate.conf'\''" >> "$PGDATA/postgresql.conf"
  exec postgres -k "$PGHOST" -c listen_addresses= -c shared_preload_libraries=supautils -c statement_timeout=10000
' sh "$both" </dev/null >/dev/null
# initdb has no temporary server here; the Nix-wrapped server is not named postgres in /proc/1/comm.
bounded podman exec "$db" sh -ec 'until pg_isready -U bootstrap -q; do sleep .2; done' </dev/null
sql_role=bootstrap sql <<'SQL'
CREATE ROLE postgres LOGIN SUPERUSER BYPASSRLS;
GRANT CREATE ON SCHEMA public TO postgres;
SQL
capture=../../../.superpowers/sdd/2026-12-08-impor-bootcamp/prod-capture
awk -v capture="$capture" '
  /^-- LOAD CAPTURED FUNCTIONS HERE$/ {
    n=split("app_is_admin app_my_role guard_users_role guard_enrollments_canonical_order",names)
    for (i=1;i<=n;i++) {
      file=capture "/" names[i] ".sql"
      while ((status=getline line < file) > 0) print line
      if (status < 0) exit 1
      close(file)
    }
    next
  }
  {print}
' "$import_dir/local-fixture.sql" | sql
sql < "$import_dir/00_preflight.sql"
sql < "$import_dir/01_apply.sql"
sql < local-fixture.sql
sql_role=bootstrap sql <<'SQL'
ALTER ROLE fixture_storage_owner RENAME TO supabase_storage_admin;
GRANT USAGE ON SCHEMA storage TO postgres;
GRANT SELECT,UPDATE ON storage.objects TO postgres;
GRANT SELECT,INSERT,DELETE ON storage.buckets TO postgres;
ALTER ROLE postgres NOSUPERUSER;
SQL

# Check the same read-only caller used for preflight can see the registered, non-session-settable GUC.
verified=$(sql_role=fixture_preflight sql <<'SQL'
\pset tuples_only on
\pset format unaligned
SELECT context='sighup' AND setting::jsonb->'postgres' = '["storage.buckets","storage.objects"]'::jsonb
  AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname='postgres' AND rolsuper)
  AND NOT pg_has_role('postgres','supabase_storage_admin','USAGE')
  AND NOT pg_has_role('postgres','supabase_storage_admin','SET')
  AND (SELECT count(*) FROM pg_class WHERE oid IN ('storage.buckets'::regclass,'storage.objects'::regclass)
    AND relowner='supabase_storage_admin'::regrole)=2
FROM pg_settings WHERE name='supautils.policy_grants';
SQL
)
[[ $verified == t ]]
echo 'PASS real SIGHUP supautils GUC is visible without owner, superuser or SET ROLE'

reject() {
  local expected=$1; shift
  local out
  if out=$("$@" 2>&1) || [[ $out != *"$expected"* ]]; then
    printf 'FAIL expected %s\n%s\n' "$expected" "$out" >&2; return 1
  fi
  printf 'PASS rejected: %s\n' "$expected"
}
reject 'cannot be changed now' sql -c "set supautils.policy_grants='{}'"
for rel in buckets objects; do
  sql -c "create policy fixture_direct on storage.$rel using (false); drop policy fixture_direct on storage.$rel"
  sql_role=bootstrap sql <<< "create policy fixture_drop_probe on storage.$rel using (false)"
  echo "PASS postgres can CREATE and DROP POLICY on storage.$rel under actual delegation"
done

config() {
  local json=$1
  bounded podman exec "$db" sh -ec 'printf "supautils.policy_grants = '\''%s'\''\n" "$1" > "$PGDATA/delegate.conf"' sh "$json" </dev/null
  sql_role=bootstrap sql <<< 'SELECT pg_reload_conf()' >/dev/null
  for ((i=0;i<10;i++)); do
    [[ $(sql -Atc 'show supautils.policy_grants') == "$json" ]] && return
    sleep .2
  done
  echo 'FAIL PostgreSQL did not load the requested local delegation' >&2; return 1
}
preflight() { sql_role=fixture_preflight sql < 00_preflight.sql; }
deny_policy() {
  local rel=$1
  reject "must be owner of table $rel" sql -c "create policy fixture_denied on storage.$rel using (false)"
  reject "must be owner of relation $rel" sql -c "drop policy fixture_drop_probe on storage.$rel"
}
config '{}'
for rel in buckets objects; do deny_policy "$rel"; done
reject preflight_postgres_storage_owner_or_rls_drift preflight
config '{"supabase_storage_admin":["storage.buckets","storage.objects"]}'
for rel in buckets objects; do deny_policy "$rel"; done
reject preflight_postgres_storage_owner_or_rls_drift preflight
config '{"postgres":["storage.buckets"]}'
sql -c 'create policy fixture_direct on storage.buckets using (false); drop policy fixture_direct on storage.buckets'
deny_policy objects
reject preflight_postgres_storage_owner_or_rls_drift preflight
config "$both"
sql_role=bootstrap sql <<< 'ALTER ROLE postgres NOBYPASSRLS'
[[ $(sql -Atc "select row_security_active('storage.buckets') and row_security_active('storage.objects')") == t ]]
echo 'PASS RLS applies to delegated postgres with NOBYPASSRLS even on non-FORCE tables'
reject preflight_postgres_storage_owner_or_rls_drift preflight
sql_role=bootstrap sql <<< 'ALTER ROLE postgres BYPASSRLS'
preflight
echo 'PASS Stage 2 preflight accepts complete actual delegation with BYPASSRLS'

# Unchanged DDL, logged into the non-owner postgres role, not executed as bootstrap.
sql < 01_apply.sql
[[ $(sql -Atc "select count(*) from pg_policies where schemaname='storage' and policyname='e17_participant_documents_boundary' and permissive='RESTRICTIVE'") == 2 ]]
sql < 02_rollback.sql
[[ $(sql -Atc "select not exists (select from pg_policies where schemaname='storage' and policyname='e17_participant_documents_boundary') and not exists (select from storage.buckets where id='participant-documents') and to_regclass('public.participant_documents') is null") == t ]]
preflight >/dev/null
echo 'PASS unchanged Stage 2 apply and empty rollback as delegated non-owner postgres'
