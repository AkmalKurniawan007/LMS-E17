#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

bounded() { timeout -k 2s 15s "$@"; }
sql() {
  if (($#)); then
    bounded podman exec "$db" psql -Xq -U postgres -v ON_ERROR_STOP=1 "$@" </dev/null
  else
    bounded podman exec -i "$db" psql -Xq -d postgres -U "${sql_role:-postgres}" -v ON_ERROR_STOP=1
  fi
}
fixture() {
  # Wait for the final server, not the entrypoint's temporary init server.
  bounded podman exec "$db" sh -ec 'until [ "$(cat /proc/1/comm)" = postgres ] && pg_isready -q; do sleep .2; done' </dev/null
  local capture=../../../.superpowers/sdd/2026-12-08-impor-bootcamp/prod-capture
  # Keep CRLF in the captured bodies: the preflight checks their original byte hashes.
  awk -v dir="$capture" '
    /^-- LOAD CAPTURED FUNCTIONS HERE$/ {
      n=split("app_is_admin app_my_role guard_users_role guard_enrollments_canonical_order", names)
      for (i=1; i<=n; i++) {
        path=dir "/" names[i] ".sql"
        while ((status=getline line < path) > 0) print line
        if (status < 0) exit 1
        close(path)
      }
      next
    }
    {print}
  ' local-fixture.sql | sql
}

# The smoke runner reuses the local database setup only.
[[ ${BASH_SOURCE[0]} == "$0" ]] || return 0
mode=${1:---green}
[[ $mode == --red || $mode == --green ]] || { echo 'Usage: run-isolated.sh [--red|--green]' >&2; exit 2; }
db=e17-bootcamp-test-$$
trap 'bounded podman stop --time 2 "$db" </dev/null >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
bounded podman run --name "$db" --rm --detach --network none --pull never -e POSTGRES_HOST_AUTH_METHOD=trust \
  docker.io/library/postgres:17 -c listen_addresses='' -c statement_timeout=10000 </dev/null >/dev/null
fixture
sql -Atc 'show server_version'
reject() {
  local file=$1 expected=$2 out sql_role=postgres
  if [[ $file == 00_preflight.sql ]]; then sql_role=fixture_preflight; fi
  if out=$(sql < "$file" 2>&1) || [[ $out != *"$expected"* ]]; then
    printf 'FAIL %s expected %s\n%s\n' "$file" "$expected" "$out" >&2; return 1
  fi
  printf 'PASS %s refused: %s\n' "$file" "$expected"
}
if [[ $mode == --red ]]; then
  # Restore the old row lock only in this disposable database; the race must fail.
  awk '{ sub(/WHERE u.id = p_user_id FOR NO KEY UPDATE;/,"WHERE u.id = p_user_id FOR UPDATE;"); print }' 01_apply.sql | sql
else
  # Model Supabase direct defaults and separate grants that must fail closed.
  sql -c 'alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
          alter default privileges in schema public grant execute on functions to anon, authenticated, service_role'
  sql -c 'grant execute on function public.app_is_admin() to anon'
  reject 00_preflight.sql preflight_function_drift
  sql -c 'revoke execute on function public.app_is_admin() from anon; alter table public.users disable row level security'
  reject 00_preflight.sql preflight_table_rls_drift
  sql -c 'alter table public.users enable row level security; grant truncate on public.bulk_import_jobs to authenticated'
  reject 00_preflight.sql preflight_table_acl_drift
  sql -c 'revoke truncate on public.bulk_import_jobs from authenticated; revoke usage on schema auth from authenticated'
  reject 00_preflight.sql preflight_api_usage_drift
  sql -c 'grant usage on schema auth to authenticated; grant service_role to anon'
  reject 00_preflight.sql preflight_api_role_drift
  sql -c 'revoke service_role from anon; grant authenticated to anon'
  reject 00_preflight.sql preflight_api_role_drift
  reject 01_apply.sql bootcamp_marker_acl_drift
  sql -c 'revoke authenticated from anon; alter default privileges grant truncate on tables to fixture_api_group'
  reject 00_preflight.sql preflight_default_acl_drift
  reject 01_apply.sql bootcamp_marker_acl_drift
  sql -c 'alter default privileges revoke truncate on tables from fixture_api_group;
          alter default privileges in schema public grant execute on functions to fixture_api_group'
  reject 00_preflight.sql preflight_default_acl_drift
  reject 01_apply.sql bootcamp_rpc_acl_drift
  sql -c 'alter default privileges in schema public revoke execute on functions from fixture_api_group;
          grant authenticated to service_role with inherit false, set true'
  reject 00_preflight.sql preflight_api_role_drift
  reject 01_apply.sql bootcamp_marker_acl_drift
  sql -c 'revoke authenticated from service_role; alter table public.users rename constraint users_pkey to fixture_users_pkey'
  reject 00_preflight.sql preflight_users_profile_fk_drift
  sql -c 'alter table public.users rename constraint fixture_users_pkey to users_pkey;
          create type public._bootcamp_participant_profiles as enum ()'
  reject 00_preflight.sql preflight_bootcamp_name_conflict
  sql -c 'drop type public._bootcamp_participant_profiles; create sequence public.bootcamp_participant_profiles_pkey'
  reject 00_preflight.sql preflight_bootcamp_name_conflict
  sql -c 'drop sequence public.bootcamp_participant_profiles_pkey'
  sql_role=fixture_preflight sql < 00_preflight.sql
  sql < 01_apply.sql
  reject 00_preflight.sql preflight_bootcamp_name_conflict
  sql -c "insert into public.bootcamp_document_requirements(enrollment_id,user_id,created_by) values
    ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001')"
  reject 02_rollback.sql rollback_bootcamp_has_markers
  sql -c 'delete from public.bootcamp_document_requirements'
  sql < 02_rollback.sql
  sql_role=fixture_preflight sql < 00_preflight.sql
  sql < 01_apply.sql
  sql < local-cases.sql
fi

# Both psql sessions share one bounded exec to avoid Podman exec/stream stalls.
timeout -k 2s 25s podman exec -i "$db" bash -s -- "$mode" <<'RACE'
set -euo pipefail
sql() { psql -XqAt -U postgres -v ON_ERROR_STOP=1 "$@" </dev/null; }
call="set role service_role; select public.bootcamp_import_participant_v1('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','Paralel','081234567890','Kota',E' \\t','Fresh Graduate')->>'outcome'"
wait_event() {
  for ((i=0;i<35;i++)); do
    [[ $(sql -c "select exists(select from pg_stat_activity where application_name='$1' and wait_event ~ '^($2)$')") == t ]] && return
    sleep .1
  done
  echo "Did not observe $1 waiting at $2" >&2; return 1
}
# Pause the RPC in its BEFORE INSERT trigger after it has locked the participant and checked for duplicates.
# A plain INSERT can then reach the unique index and its FK check before the RPC continues.
sql -c "create function public.fixture_pause_import() returns trigger language plpgsql as
        \$\$ begin if new.enrollment_source='bulk_import' then perform pg_advisory_xact_lock(7177); end if; return new; end \$\$;
        create trigger fixture_pause_import before insert on public.enrollments for each row execute function public.fixture_pause_import()"
participant=00000000-0000-0000-0000-000000000007
batch=10000000-0000-0000-0000-000000000001
legacy_id=20000000-0000-0000-0000-000000000007
sql -c "set application_name='bootcamp_gate'; begin; select pg_advisory_xact_lock(7177); select pg_sleep(9); commit" >/dev/null 2>&1 &
gate=$!
wait_event bootcamp_gate PgSleep
(sql -c "set application_name='bootcamp_import'; set role service_role;
 select public.bootcamp_import_participant_v1('00000000-0000-0000-0000-000000000001','$batch','$participant','Nama Baru','081234567890','Kota',NULL,'Umum') =
 jsonb_build_object('outcome','already_enrolled','existing_tier','expert','existing_status','lulus','enrollment_id','$legacy_id','profile_filled','[]'::jsonb,'profile_conflicts','[]'::jsonb)" | grep -qx t) &
rpc=$!
wait_event bootcamp_import advisory
sql -c "set application_name='bootcamp_legacy'; insert into public.enrollments (id,user_id,batch_id,tier,status,enrollment_source,status_reason)
        values ('$legacy_id','$participant','$batch','expert','lulus','manual_admin','Data Lama')" &
legacy=$!
legacy_reached=false
for ((i=0;i<35;i++)); do
  if [[ $(sql -c "select exists(select from public.enrollments where id='$legacy_id')
                 or exists(select from pg_stat_activity where application_name='bootcamp_legacy' and wait_event='transactionid')") == t ]]; then
    legacy_reached=true; break
  fi
  sleep .1
done
[[ $legacy_reached == true ]]
[[ $(sql -c "select pg_cancel_backend(pid) from pg_stat_activity where application_name='bootcamp_gate' and wait_event='PgSleep'") == t ]]
wait "$gate" || true # canceling the sleep releases the gate transaction
legacy_rc=0 rpc_rc=0
wait "$legacy" || legacy_rc=$?
wait "$rpc" || rpc_rc=$?
if ((legacy_rc || rpc_rc)); then
  echo "Legacy race failed: INSERT exit=$legacy_rc RPC assertion exit=$rpc_rc" >&2; exit 1
fi
if [[ $1 == --red ]]; then echo 'FAIL old FOR UPDATE unexpectedly passed the legacy race' >&2; exit 2; fi
[[ $(sql -c "select id = '$legacy_id' and tier='expert' and status='lulus' and enrollment_source='manual_admin'
              and status_reason='Data Lama' and checkout_order_id is null from public.enrollments where user_id='$participant' and batch_id='$batch'") == t ]]
[[ $(sql -c "select full_name='Profil Lama' and role is null and phone is null and domicile is null and institution is null
              from public.users where id='$participant'") == t ]]
[[ $(sql -c "select count(*) from public.bootcamp_document_requirements where user_id='$participant'") == 0 ]]
[[ $(sql -c "select count(*) from public.bootcamp_participant_profiles where user_id='$participant'") == 0 ]]
sql -c 'drop trigger fixture_pause_import on public.enrollments; drop function public.fixture_pause_import()'
echo 'PASS legacy INSERT commits without deadlock; RPC returns already_enrolled and leaves it unchanged without a marker'

participant=00000000-0000-0000-0000-000000000006
(configured=$(sql -c "set application_name='bootcamp_first'; begin; $call; reset role;
 update public.users set phone='08111111111' where id='$participant'; select pg_sleep(6); commit"); [[ ${configured%%$'\n'*} == enrolled ]]) &
first=$!
wait_event bootcamp_first PgSleep
(replayed=$(sql -c "set application_name='bootcamp_second'; $call"); [[ $replayed == already_enrolled ]]) &
second=$!
wait_event bootcamp_second transactionid
(sql -c "set application_name='bootcamp_next_batch'; set role service_role;
 select public.bootcamp_import_participant_v1('00000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000002','$participant','Paralel','08111111111','Kota Lain','Instansi Baru','Umum') - 'enrollment_id' =
 '{\"outcome\":\"enrolled\",\"profile_filled\":[\"institution\"],\"profile_conflicts\":[{\"field\":\"phone\"},{\"field\":\"domicile\"},{\"field\":\"current_status\"}],\"existing_tier\":null,\"existing_status\":null}'::jsonb" | grep -qx t) &
next_batch=$!
wait_event bootcamp_next_batch 'transactionid|tuple'
wait "$first"
wait "$second"
wait "$next_batch"
[[ $(sql -c "select count(distinct batch_id) from public.enrollments where user_id='$participant'") == 2 ]]
[[ $(sql -c "select count(*) from public.bootcamp_document_requirements where user_id='$participant'") == 2 ]]
[[ $(sql -c "select phone='08111111111' and domicile is null and institution is null from public.users where id='$participant'") == t ]]
[[ $(sql -c "select phone='081234567890' and domicile='Kota' and institution='Instansi Baru' and current_status='Fresh Graduate'
              from public.bootcamp_participant_profiles where user_id='$participant'") == t ]]
echo 'PASS concurrent same-batch and next-batch imports preserve the first private values over legacy values'
RACE

reject 02_rollback.sql rollback_bootcamp_has_markers
[[ $(sql -Atc 'select count(*) from public.bootcamp_document_requirements') == 4 ]]
# Cascading deletion of fixture enrollments leaves profiles intact; either table blocks rollback.
sql -c "delete from public.enrollments where enrollment_source='bulk_import'"
[[ $(sql -Atc 'select count(*) from public.bootcamp_document_requirements') == 0 ]]
reject 02_rollback.sql rollback_bootcamp_has_profiles
[[ $(sql -Atc 'select count(*) from public.bootcamp_participant_profiles') == 3 ]]
echo 'PASS empty rollback/reapply and blocked rollback preserve data'
