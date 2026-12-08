#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
echo 'Starting isolated PostgreSQL'
container=$(timeout -k 2s 20s podman run --rm --detach --network none --pull never -e POSTGRES_HOST_AUTH_METHOD=trust docker.io/library/postgres:17 -c listen_addresses='' -c statement_timeout=12000 </dev/null)
trap 'timeout -k 2s 10s podman stop --time 2 "$container" </dev/null >/dev/null' EXIT
sql() {
  if (($#)); then
    timeout -k 2s 15s podman exec "$container" psql -X -q -U postgres --set=ON_ERROR_STOP=1 "$@" </dev/null
  else
    timeout -k 2s 15s podman exec -i "$container" psql -X -q -U postgres --set=ON_ERROR_STOP=1
  fi
}
# PID 1 must be the final postmaster, not the init script's temporary server.
timeout -k 2s 20s podman exec "$container" sh -ec 'until [ "$(cat /proc/1/comm)" = postgres ] && pg_isready -q; do sleep .2; done' </dev/null
sql -Atc 'show server_version'
sql < local-fixture.sql
sql < ../mentoring-auto-placement/prod-baseline/app_is_admin.sql
sql -c 'revoke execute on function public.app_is_admin() from public, anon; grant execute on function public.app_is_admin() to authenticated, service_role'
if [[ ${1:-} == --red ]]; then
  sql < local-cases.sql
  exit
fi
# Model grants inherited via a group without changing any pre-existing production grants.
for kind in table function; do
  if [[ $kind == table ]]; then
    grant='grant truncate on tables'; revoke='revoke truncate on tables'
  else
    grant='grant execute on functions'; revoke='revoke execute on functions'
  fi
  sql -c "alter default privileges in schema public $grant to fixture_api_group"
  if drift_output=$(sql < 01_apply.sql 2>&1); then
    echo "FAIL: apply accepted inherited default $kind grant" >&2; exit 1
  fi
  [[ $drift_output == *"registration_${kind}_acl_drift"* ]] || { printf '%s\n' "$drift_output" >&2; exit 1; }
  [[ $(sql -Atc "select to_regclass('public.registration_forms') is null and not exists (select 1 from storage.buckets where id='registration-files')") == t ]]
  sql -c "alter default privileges in schema public $revoke from fixture_api_group"
  echo "PASS: inherited default $kind grant aborts apply"
done
if [[ ${1:-} == --acl-only ]]; then exit; fi
sql < 00_preflight.sql
sql < 01_apply.sql
sql < 02_rollback.sql
sql < 00_preflight.sql
sql < 01_apply.sql
sql < local-cases.sql
if rollback_output=$(sql < 02_rollback.sql 2>&1); then
  echo 'Rollback unexpectedly succeeded with submitted data' >&2; exit 1
fi
[[ $rollback_output == *'rollback_has_registration_data'* ]]
[[ $(sql -Atc "select count(*) from registration_response_files") == 1 ]]
[[ $(sql -Atc "select count(*) from storage.objects where bucket_id='registration-files'") == 1 ]]
echo 'PASS: empty rollback/reapply and blocked rollback preserves submission + file'

# Run concurrent psql sessions in one isolated container exec instead of parallel Podman exec calls.
timeout -k 2s 30s podman exec -i "$container" bash -s <<'CONCURRENT'
set -euo pipefail
sql() { psql -X -q -U postgres --set=ON_ERROR_STOP=1 "$@" </dev/null; }
# Wait until the first transaction really holds a lock before launching the competing one.
wait_lock() {
  local application=$1 lock=$2
  for ((i=0; i<40; i++)); do
    if [[ $(sql -Atc "select count(*) from pg_stat_activity where application_name='$application' and wait_event='$lock'") == 1 ]]; then return; fi
    sleep .1
  done
  echo "Session $application did not reach $lock" >&2; return 1
}
# Edit+close owns the form lock first. Stale submit must wake after close and fail.
sql -c "set application_name='reg_close'; begin; set role service_role;
 select save_registration_form_v1('00000000-0000-0000-0000-000000000001',(select id from registration_forms where slug='race-form'),2,
 get_public_registration_form_v1('race-form') || '{\"title\":\"Edit dan Tutup\",\"is_open\":false}'); select pg_sleep(5); commit" >/dev/null &
first=$!
wait_lock reg_close PgSleep
(stale=$(sql -c "set application_name='reg_stale'; set role service_role; select submit_registration_v1('race-form',2,repeat('a',64),repeat('9',64),fixture_answers('race-form','close-race@example.invalid'),'{}')" 2>&1) && exit 1; [[ $stale == *'inactive_form'* ]]) &
second=$!
wait_lock reg_stale transactionid
wait "$first"
wait "$second"
[[ $(sql -Atc "select count(*) from registration_responses r join registration_forms f on f.id=r.form_id where f.slug='race-form'") == 0 ]]
[[ $(sql -Atc "select count(*) from registration_forms where slug='race-form' and title='Edit dan Tutup' and not is_open and definition_version=3") == 1 ]]
echo 'PASS: editor save+close serializes against submit'

# Hold the grant transaction open while two different calls compete for the final quota slot.
sql -c "set application_name='reg_quota'; begin; set role service_role; select start_registration_draft_v1('quota-form',2,repeat('b',64),repeat('8',64)); select pg_sleep(5); commit" >/dev/null &
first=$!
wait_lock reg_quota PgSleep
quota=$(sql -Atc "set role service_role; select start_registration_draft_v1('quota-form',2,repeat('c',64),repeat('8',64))->>'status'")
wait "$first"
[[ $quota == rate_limited ]]; echo 'PASS: concurrent persisted source quota'

# Both submit calls use the same draft. Only the lock winner may link its grant.
sql -c 'select fixture_restore_race_file()'
submit="set role service_role; select public.fixture_submit_race()"
sql -c "set application_name='reg_submit'; begin; $submit; select pg_sleep(5); commit" >/dev/null &
first=$!
wait_lock reg_submit PgSleep
(replay=$(sql -c "set application_name='reg_replay'; $submit" 2>&1) && exit 1; [[ $replay == *'inactive_draft'* ]]) &
second=$!
wait_lock reg_replay transactionid
wait "$first"
wait "$second"
[[ $(sql -Atc "select count(*) from registration_response_files rf join registration_responses r on rf.response_id=r.id where r.email_normalized='race@example.invalid'") == 1 ]]
echo 'PASS: concurrent replay attaches exactly once'
CONCURRENT
