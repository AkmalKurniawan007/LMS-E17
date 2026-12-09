#!/usr/bin/env bash
set -euo pipefail
draft_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
import_dir=$draft_dir/../bootcamp-import
source "$import_dir/run-isolated.sh"
cd -- "$draft_dir"
setup() {
  (cd -- "$import_dir"; fixture; sql < 00_preflight.sql; sql < 01_apply.sql)
  sql < local-fixture.sql
}
[[ ${BASH_SOURCE[0]} == "$0" ]] || return 0
mode=${1:---green}
[[ $# -le 1 && ($mode == --red || $mode == --green) ]] || { echo 'Usage: run-isolated.sh [--red|--green]' >&2; exit 2; }
db=e17-bootcamp-docs-test-$$
trap 'bounded podman stop --time 2 "$db" </dev/null >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
bounded podman run --name "$db" --rm --detach --network none --pull never -e POSTGRES_HOST_AUTH_METHOD=trust \
  -e POSTGRES_USER=fixture_super -e POSTGRES_DB=postgres \
  docker.io/library/postgres:17 -c listen_addresses='' -c statement_timeout=10000 </dev/null >/dev/null
bounded podman exec "$db" sh -ec 'until [ "$(cat /proc/1/comm)" = postgres ] && pg_isready -q; do sleep .2; done' </dev/null
sql_role=fixture_super sql <<'SQL'
CREATE ROLE postgres LOGIN SUPERUSER;
SQL
setup
if [[ $mode == --red ]]; then
  # Run the same API assertions against Tahap 1 alone; propagate the real failing psql status.
  sql < local-cases.sql
  exit 0
fi

reject() {
  local file=$1 expected=$2 sql_role=${3:-postgres} out
  if out=$(sql < "$file" 2>&1) || [[ $out != *"$expected"* ]]; then
    printf 'FAIL %s expected %s\n%s\n' "$file" "$expected" "$out" >&2; return 1
  fi
  printf 'PASS %s refused: %s\n' "$file" "$expected"
}
preflight() { sql_role=fixture_preflight sql < 00_preflight.sql; }
reject 01_apply.sql documents_apply_requires_postgres fixture_preflight
sql -c 'alter table public.bootcamp_document_requirements disable row level security'
reject 00_preflight.sql preflight_table_rls_drift fixture_preflight
sql -c 'alter table public.bootcamp_document_requirements enable row level security; grant update on public.bootcamp_document_requirements to authenticated'
reject 00_preflight.sql preflight_table_acl_drift fixture_preflight
sql -c 'revoke update on public.bootcamp_document_requirements from authenticated; alter default privileges grant truncate on tables to fixture_api_group'
reject 00_preflight.sql preflight_default_acl_drift fixture_preflight
reject 01_apply.sql documents_table_acl_drift
sql -c 'alter default privileges revoke truncate on tables from fixture_api_group; alter default privileges in schema public grant execute on functions to fixture_api_group'
reject 00_preflight.sql preflight_default_acl_drift fixture_preflight
reject 01_apply.sql documents_rpc_acl_drift
sql -c 'alter default privileges in schema public revoke execute on functions from fixture_api_group; grant service_role to authenticated'
reject 00_preflight.sql preflight_api_role_drift fixture_preflight
reject 01_apply.sql documents_api_role_drift
sql -c 'revoke service_role from authenticated; revoke usage on schema auth from authenticated'
reject 00_preflight.sql preflight_api_usage_drift fixture_preflight
sql -c 'grant usage on schema auth to authenticated; alter table storage.objects disable row level security'
reject 00_preflight.sql preflight_storage_rls_drift fixture_preflight
reject 01_apply.sql documents_storage_rls_drift
sql -c 'alter table storage.objects enable row level security; grant truncate on storage.objects to authenticated'
reject 00_preflight.sql preflight_storage_acl_drift fixture_preflight
sql -c 'revoke truncate on storage.objects from authenticated'
# A privileged preflight caller must not mask a missing UPDATE grant to the RPC owner.
sql -c 'grant create on schema public to postgres; grant usage on schema storage to postgres;
        grant select on storage.objects to postgres; grant select,insert,delete on storage.buckets to postgres;
        alter role postgres nosuperuser'
reject 00_preflight.sql preflight_postgres_privileges_missing fixture_super
sql_role=fixture_super sql <<'SQL'
ALTER ROLE postgres SUPERUSER;
REVOKE SELECT ON storage.objects FROM postgres;
REVOKE SELECT,INSERT,DELETE ON storage.buckets FROM postgres;
REVOKE USAGE ON SCHEMA storage FROM postgres;
REVOKE CREATE ON SCHEMA public FROM postgres;
SQL
sql -c 'create function public.bootcamp_reminder_blocked_users_v1(text) returns text language sql as $$ select $1 $$'
reject 00_preflight.sql preflight_documents_name_conflict fixture_preflight
reject 01_apply.sql documents_rpc_name_conflict
sql -c 'drop function public.bootcamp_reminder_blocked_users_v1(text)'
preflight
sql < 01_apply.sql
reject 00_preflight.sql preflight_documents_name_conflict fixture_preflight
sql < 02_rollback.sql
preflight
sql < 01_apply.sql
sql < local-cases.sql
reject 02_rollback.sql rollback_documents_has_rows
sql -c 'delete from public.participant_documents'
reject 02_rollback.sql rollback_documents_has_objects
[[ $(sql -Atc "select count(*) from storage.objects where bucket_id='participant-documents'") -gt 0 ]]
echo 'PASS rollback preserves objects; empty rollback/reapply passed'
