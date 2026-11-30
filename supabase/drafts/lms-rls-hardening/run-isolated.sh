#!/usr/bin/env bash
# Fresh PG17 via stdin only: no network, host mount, password or supplied DB URL.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
placement="$here/../mentoring-auto-placement"
mode=${1:-green}
[[ $# -le 1 && $mode =~ ^(green|red|drift|helper-drift)$ ]] || {
  printf 'Usage: bash %s [red|green|drift|helper-drift]\n' "$0" >&2
  exit 2
}
{
  for file in "$placement/local-fixture.sql" "$here/../mentoring-admin-foundation/01_apply.sql" \
    "$placement/prod-baseline/"{midtrans_placement_valid_v2,guard_enrollments_canonical_order,admin_place_checkout_bundle_v2,midtrans_enrollment_authority_v2}.sql \
    "$placement/local-trigger.sql" "$placement/01_apply.sql" "$placement/local-builders.sql"; do
    cat -- "$file"; printf '\n'
  done
  python3 -B "$here/gen-fixture.py" || exit
  cat "$here/local-fingerprint.sql"
  case "$mode" in
    green) cat "$here/01_apply.sql" ;;
    drift) printf '\nALTER POLICY "Allow select for authenticated users" ON public.sessions USING (true);\n'; cat "$here/01_apply.sql" ;;
    helper-drift)
      printf '\nCREATE OR REPLACE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = %s AS %s;\n' "''" "'SELECT false'"
      cat "$here/01_apply.sql" ;;
    red) ;;
  esac
  if [[ $mode == red || $mode == green ]]; then
    printf '\\set expected %s\n' "$mode"
    cat "$here/local-cases.sql"
    if [[ $mode == green ]]; then
      cat "$placement/local-cases.sql" "$here/02_rollback.sql"
      printf "\nSELECT pg_temp.ok(pg_temp.lms_fingerprint() = hash, 'rollback restores policy, ACL, helper and guard fingerprint: ' || hash) FROM lms_before;\n"
    fi
  fi
} | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/lms-rls.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres mentoring_auto_synthetic
    export PGSOCK="$dir"
    psql -h "$dir" -U postgres -d mentoring_auto_synthetic -X -qAt -w -v ON_ERROR_STOP=1
  '
