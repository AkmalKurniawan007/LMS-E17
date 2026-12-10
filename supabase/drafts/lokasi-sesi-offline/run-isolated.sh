#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
here=$(cd -- "$(dirname -- "$0")" && pwd)
cid=$(podman run --detach --rm --pull=never --network=none \
  -e POSTGRES_USER=fixture_owner -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 -c listen_addresses=)
trap 'podman stop --time 1 "$cid" >/dev/null' EXIT
sql() { local i=; [[ $1 == -f ]] && i=-i; podman exec $i "$cid" psql -X -q -U fixture_owner -d postgres -v ON_ERROR_STOP=1 "$@"; }
for ((i=0; i<50; i++)); do
  if podman exec "$cid" pg_isready -q -U fixture_owner -d postgres \
    && [[ $(sql -Atc 'SELECT 1' 2>/dev/null) == 1 ]] \
    && [[ $(podman exec "$cid" ps -p 1 -o comm=) == postgres ]]; then break; fi
  sleep 0.2
done
sql -f - < "$here/fixture.sql"
source "$here/cases.sh"
