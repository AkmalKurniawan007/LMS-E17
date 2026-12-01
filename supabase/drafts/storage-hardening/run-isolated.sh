#!/usr/bin/env bash
# C7b: fresh PG17 via stdin only (no network, no host mount, no password, no DB URL).
# Pre-state = Production-shaped fixture + the already-applied LMS RLS batch-scope migration.
# Modes: red (current policy), green (apply, test, rollback, fingerprint), precheck-drift (apply must refuse).
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
lms="$here/../lms-rls-hardening"
placement="$here/../mentoring-auto-placement"
mode=${1:-green}
[[ $# -le 1 && $mode =~ ^(green|red|drift|unfixed)$ ]] || { printf 'Usage: bash %s [red|green|drift|unfixed]\n' "$0" >&2; exit 2; }
{
  for file in "$placement/local-fixture.sql" "$here/../mentoring-admin-foundation/01_apply.sql" \
    "$placement/prod-baseline/"{midtrans_placement_valid_v2,guard_enrollments_canonical_order,admin_place_checkout_bundle_v2,midtrans_enrollment_authority_v2}.sql \
    "$placement/local-trigger.sql" "$placement/01_apply.sql" "$placement/local-builders.sql"; do
    cat -- "$file"; printf '\n'
  done
  python3 -B "$lms/gen-fixture.py" || exit
  cat "$lms/01_apply.sql"      # Production already has this migration (20261129071010)
  printf '\n'
  cat "$here/local-fixture.sql"
  case "$mode" in
    green) cat "$here/01_apply.sql" ;;
    drift) printf "\nCREATE POLICY stray ON storage.objects FOR SELECT TO authenticated USING (true);\n"; cat "$here/01_apply.sql" ;;
    red) ;;
  esac
  if [[ $mode == red || $mode == green || $mode == unfixed ]]; then
    printf '\\set expected %s\n' "${mode/unfixed/green}"
    cat "$here/local-cases.sql"
    if [[ $mode == green ]]; then
      cat "$here/02_rollback.sql"
      printf "\nDO \$\$ BEGIN IF pg_temp.storage_fp() IS DISTINCT FROM (SELECT h FROM st_before) THEN RAISE EXCEPTION 'FAIL: rollback did not restore storage policies/buckets'; END IF; RAISE NOTICE 'PASS: rollback restores storage policy + bucket fingerprint'; END \$\$;\n"
    fi
  fi
} | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/c7b.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres mentoring_auto_synthetic
    export PGSOCK="$dir"
    psql -h "$dir" -U postgres -d mentoring_auto_synthetic -X -qAt -w -v ON_ERROR_STOP=1
  '
