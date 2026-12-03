#!/usr/bin/env bash
# Synthetic inputs over stdin, no host mount, no network, no DB URL.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
mode=${1:-green}
[[ $# -le 1 && $mode =~ ^(red|green|drift)$ ]] || { echo 'usage: run-isolated.sh [red|green|drift]' >&2; exit 2; }
bundle() {
  local file
  for file in local-fixture.sql local-red.sql 01_apply.sql 02_rollback.sql local-cases.sql local-fix1.sql local-extra.sh; do
    [[ $mode != red || $file == local-fixture.sql || $file == local-red.sql ]] || continue
    printf '<< %s\n' "$file"
    cat -- "$here/$file" || return
    printf '\n%s\n' '>>'
  done
}
bundle | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/chat-batch-v1.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir -c wal_level=logical" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    export PGHOST="$dir" PGUSER=postgres PGDATABASE=synthetic
    createdb
    cd "$dir"
    while IFS= read -r header; do
      [[ $header == "<< "* ]]
      while IFS= read -r line && [[ $line != ">>" ]]; do printf "%s\n" "$line"; done > "${header#<< }"
    done
    pg() { psql -X -qAt -w -v ON_ERROR_STOP=1 "$@"; }
    case $1 in
      red) pg -f local-fixture.sql -f local-red.sql ;;
      *) source ./local-extra.sh ;;
    esac
  ' _ "$mode"
