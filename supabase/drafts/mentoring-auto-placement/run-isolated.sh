#!/usr/bin/env bash
# This runner cannot connect to a supplied DB. It boots an empty, socket-only
# Postgres inside a fresh networkless container, with no repo mount or credentials.
# Chain: synthetic fixture -> stage-1 draft -> prod-baseline functions -> this draft -> cases.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
stage1="$here/../mentoring-admin-foundation/01_apply.sql"
base="$here/prod-baseline"
case "${1-}" in
  --red-without-draft) draft=() ;;
  --tampered-guard) draft=("$here/local-tamper-guard.sql" "$here/01_apply.sql") ;;
  --rollback|--tamper) draft=() ;;
  ''|--queue|--retry|--kill-switch) draft=("${DRAFT_OVERRIDE:-$here/01_apply.sql}") ;;
  *) echo 'Usage: bash run-isolated.sh [--red-without-draft|--tampered-guard|--rollback|--tamper NAME|--queue|--retry|--kill-switch]' >&2; exit 2 ;;
esac
[[ $# -le 1 || ( "${1-}" == --tamper && $# -eq 2 ) ]] || exit 2
files=("$here/local-fixture.sql" "$stage1"
  "$base/midtrans_placement_valid_v2.sql" "$base/guard_enrollments_canonical_order.sql"
  "$base/admin_place_checkout_bundle_v2.sql" "$base/midtrans_enrollment_authority_v2.sql"
  "$here/local-trigger.sql" "$here/local-builders.sql")
case "${1-}" in
  --tampered-guard) files+=("${draft[@]}") ;; # must stop inside the draft
  --tamper) files+=("$here/local-tamper-${2:?name}.sql" "$here/01_apply.sql") ;; # drifted production shape: must stop inside the draft
  --rollback) # apply -> rollback -> equals baseline -> re-apply -> rollback must refuse with automatic rows
    files+=("$here/local-fp.sql" "$here/local-fp0.sql" "$here/01_apply.sql" "$here/local-rb-1.sql" "$here/02_rollback.sql" "$here/local-rb-2.sql"
      "$here/01_apply.sql" "$here/local-rb-3.sql" "$here/02_rollback.sql" "$here/local-rb-4.sql") ;;
  --queue|--retry) files+=("${draft[@]}" "$here/local-${1#--}.sql") ;;
  --kill-switch)
    files+=("${draft[@]}" "$here/local-kill-off.sql" "$here/03_kill_switch.sql" "$here/local-kill-on.sql"
      "$here/04_kill_switch_undo.sql" "$here/local-kill-done.sql") ;;
  *) files+=("${draft[@]}" "$here/local-cases.sql") ;;
esac
for file in "${files[@]}"; do [[ -f "$file" ]]; done
{
  for file in "${files[@]}"; do
    printf '\n'
    cat -- "$file"
  done
} | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/mentoring-auto.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres mentoring_auto_synthetic
    export PGSOCK="$dir"
    psql -h "$dir" -U postgres -d mentoring_auto_synthetic -X -qAt -w -v ON_ERROR_STOP=1
  '
