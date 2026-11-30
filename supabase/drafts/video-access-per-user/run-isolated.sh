#!/usr/bin/env bash
# Offline only: boots an empty, socket-only Postgres 17 in a fresh networkless container (no mounts, no credentials).
# Chain: Midtrans gateway fixture + v2 + Core v3 local drafts -> CAPTURED production function bodies -> video_access_duration_v1 (installed in prod) -> this draft -> cases.
# Usage: bash run-isolated.sh [--red-without-draft|--rollback|--tamper NAME]
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
gw="$here/../midtrans-gateway"; core="$here/../midtrans-core"
dur="$here/../video-access-duration"
base="$here/../../../.superpowers/sdd/2026-11-29-uat-fixes/video-access/prod-baseline"
mode="${1-}"; tamper="${2-}"
case "$mode" in ''|--red-without-draft|--rollback) [[ $# -le 1 ]] || exit 2 ;; --tamper) [[ $# -eq 2 ]] || exit 2 ;; *) echo 'bad mode' >&2; exit 2 ;; esac
stream() {
  echo "SET search_path=public,extensions;"
  cat "$gw/local-fixture.sql"
  echo "BEGIN;"; for f in 00_preflight 01_schema 02_checkout 03_settlement 04_lifecycle; do cat "$gw/$f.sql"; echo; done; echo "COMMIT;"
  cat "$gw/local-checkout-tests.sql"
  echo "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;"
  cat "$core/01_local_core_preparation.sql" "$core/02_local_core_intent.sql"
  sed -n '/^-- GREEN FIXTURE/,$p' "$core/local-prepare-test.sql"
  cat "$core/03_local_core_result.sql" "$core/04_local_core_lifecycle.sql"
  # Real captured production definitions replace the local stand-ins.
  cat "$base/apply_midtrans_core_observation_v3.sql" "$base/guard_module_access_grants_integrity.sql" "$base/guard_video_access_canonical_order.sql" "$base/guard_canonical_checkout_order_update.sql"
  cat "$dur/01_apply.sql"   # the installed feature this draft builds on
  case "$mode" in
    --red-without-draft) cat "$here/local-fp0.sql" ;;
    --rollback) cat "$here/local-fp0.sql" "$here/01_apply.sql" "$here/local-rb-1.sql" "$here/02_rollback.sql" "$here/local-rb-2.sql" "$here/02_rollback.sql" "$here/local-rb-3.sql" ;;
    --tamper) cat "$here/local-tamper-$tamper.sql" "$here/01_apply.sql" ;;
    *) cat "$here/local-fp0.sql" "$here/01_apply.sql" ;;
  esac
  case "$mode" in ''|--red-without-draft) cat "$here/local-cases.sql" ;; esac
}
stream | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/video-access-pu.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    db=e17_midtrans_checkout_core_aaaaaaaaaaaaaaaa
    psql -h "$dir" -U postgres -X -q -v ON_ERROR_STOP=1 -d postgres -c "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS"
    psql -h "$dir" -U postgres -X -q -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE $db TEMPLATE template0"
    psql -h "$dir" -U postgres -X -q -v ON_ERROR_STOP=1 -d postgres -c "COMMENT ON DATABASE $db IS '\''midtrans-task1-local-dummy'\''"
    psql -h "$dir" -U postgres -d "$db" -X -qAt -w -v ON_ERROR_STOP=1
  '
