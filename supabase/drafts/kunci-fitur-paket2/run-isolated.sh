#!/usr/bin/env bash
# Fresh socket-only PostgreSQL. The only input is synthetic data and repository SQL.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
repo=$(cd -- "$here/../../.." && pwd)
placement="$here/../mentoring-auto-placement"
lms="$here/../lms-rls-hardening"
mode=${1:-green}
[[ $# -le 1 && $mode =~ ^(red|green|drift|catalog)$ ]] || { echo 'usage: run-isolated.sh [red|green|drift|catalog]' >&2; exit 2; }
stream() {
  local file
  for file in "$placement/local-fixture.sql" "$here/../mentoring-admin-foundation/01_apply.sql" \
    "$placement/prod-baseline/"{midtrans_placement_valid_v2,guard_enrollments_canonical_order,admin_place_checkout_bundle_v2,midtrans_enrollment_authority_v2}.sql \
    "$placement/local-trigger.sql" "$placement/01_apply.sql" "$placement/local-builders.sql"; do
    cat -- "$file" || return; printf '\n'
  done
  python3 -B "$lms/gen-fixture.py" || return
  for file in "$lms/01_apply.sql" \
    "$repo/supabase/migrations/"{20261201144138_final_project_paket3_rls_v1,20260914160000_add_portfolios_table,20260914163000_fix_portfolios_rls}.sql \
    "$here/local-fixture.sql"; do
    cat -- "$file" || return; printf '\n'
  done
  if [[ $mode == red ]]; then
    cat "$here/local-red.sql"
  elif [[ $mode == green ]]; then
    cat "$here/01_apply.sql" "$here/local-cases.sql" "$here/02_rollback.sql" || return
    printf "\nSELECT pg_temp.ok(pg_temp.snapshot() = value, 'rollback: exact pg_proc/pg_policies snapshot') FROM baseline;\n"
  elif [[ $mode == catalog ]]; then
    cat "$here/01_apply.sql" "$here/local-cases.sql" || return
    printf '%s\n' 'SELECT jsonb_pretty(pg_temp.snapshot());'
  else
    source "$here/local-drift.sh"
  fi
}
stream | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/kunci-paket2.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres mentoring_auto_synthetic
    export PGSOCK="$dir"
    psql -h "$dir" -U postgres -d mentoring_auto_synthetic -X -qAt -w -v ON_ERROR_STOP=1
  '
