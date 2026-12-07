#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"

container=$(podman run --detach --rm --network none --pull never \
  --env POSTGRES_HOST_AUTH_METHOD=trust docker.io/library/postgres:17 -c listen_addresses='')
trap 'podman stop "$container" >/dev/null' EXIT
sql() { podman exec -i "$container" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
run() { sql -f "/tmp/attendance/$1.sql"; }
reject() {
  local label=$1 needle=$2 out rc=0
  shift 2
  out=$("$@" 2>&1) || rc=$?
  printf '%s: exit=%s\n%s\n' "$label" "$rc" "$out"
  [[ $rc == 3 && $out == *"$needle"* ]]
}

# Wait for the final server, not initdb's temporary server.
for i in {1..30}; do
  if podman exec "$container" bash -c '[[ $(< /proc/1/comm) == postgres ]]' && sql -Atc 'SELECT 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
sql -Atc 'SHOW server_version; SHOW listen_addresses;'
podman cp . "$container:/tmp/attendance"
run local-fixture
reject RED 'catalog contract: ongoing gate=f; aggregate exists=f' run local-cases
run 00_preflight_read_only
printf 'preflight on baseline: exit=0\n'

sql -c 'CREATE POLICY fixture_unexpected ON public.attendances AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (false)'
reject 'preflight unknown-write-policy' 'attendance preflight: policy set drift' run 00_preflight_read_only
reject 'apply unknown-write-policy' 'attendance preflight: policy set drift' run 01_apply
sql -c 'DROP POLICY fixture_unexpected ON public.attendances'
sql -c 'ALTER FUNCTION public.app_is_admin() VOLATILE'
reject 'apply changed helper' 'attendance preflight: helper drift: app_is_admin()' run 01_apply
sql -c 'ALTER FUNCTION public.app_is_admin() STABLE'
run 00_preflight_read_only
printf 'rejected applies left baseline intact: exit=0\n'

run 01_apply
run local-cases
printf 'GREEN: exit=0\n'
reject 'double apply' 'attendance preflight: expected postgres and no existing summary function' run 01_apply
sql -c 'ALTER POLICY lms_scope_self_checkin ON public.attendances TO postgres'
reject 'rollback changed policy' 'attendance rollback: self-check-in policy drift' run 02_rollback
sql -c 'ALTER POLICY lms_scope_self_checkin ON public.attendances TO authenticated'
sql -c 'ALTER FUNCTION public.admin_average_attendance_v1() VOLATILE'
reject 'rollback changed function' 'attendance rollback: summary function or ACL drift' run 02_rollback
sql -c 'ALTER FUNCTION public.admin_average_attendance_v1() STABLE'

run 02_rollback
run 00_preflight_read_only
reject 'post-rollback catalog' 'catalog contract: ongoing gate=f; aggregate exists=f' run local-cases
printf 'rollback restored captured baseline: exit=0\n'
run 01_apply
run local-cases
printf 'reapply + GREEN: exit=0\n'
