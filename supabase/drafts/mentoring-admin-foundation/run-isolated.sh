#!/usr/bin/env bash
# This runner cannot connect to a supplied DB. It boots an empty, socket-only
# Postgres inside a fresh networkless container, with no repo mount or credentials.
set -euo pipefail
case "${1-}" in
  --red-without-draft) files=(local-fixture.sql local-cases.sql) ;;
  '') files=(local-fixture.sql 01_apply.sql local-cases.sql) ;;
  *) echo 'Usage: bash run-isolated.sh [--red-without-draft]' >&2; exit 2 ;;
esac
[[ $# -le 1 ]] || exit 2
cd -- "$(dirname -- "$0")"
for file in "${files[@]}"; do [[ -f "$file" ]]; done
{
  for file in "${files[@]}"; do
    printf '\n'
    cat -- "$file"
  done
} | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/mentoring-admin.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres mentoring_admin_synthetic
    psql -h "$dir" -U postgres -d mentoring_admin_synthetic -X -qAt -w -v ON_ERROR_STOP=1
  '
