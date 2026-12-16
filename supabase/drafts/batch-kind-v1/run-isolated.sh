#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mode=${1:-green}
[[ $mode == red || $mode == green ]] || exit 2
cid=$(podman run --detach --rm --pull=never --network=none -e POSTGRES_HOST_AUTH_METHOD=trust docker.io/library/postgres:17 -c listen_addresses=)
trap 'podman stop --time 1 "$cid" >/dev/null' EXIT
sql() { podman exec -i "$cid" psql -Xq -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
refuse() {
  local result
  if result=$(sql -f "/tmp/$1.sql" 2>&1); then echo "Unexpected success: $1"; exit 1; fi
  [[ $result == *"$2"* ]] || { echo "$result"; exit 1; }
  echo "PASS refused: $2"
}
for _ in {1..60}; do
  podman exec "$cid" sh -c 'test "$(head -1 "$PGDATA/postmaster.pid")" = 1 && pg_isready -q -U postgres' 2>/dev/null && break
  sleep 0.5
done
sql -Atc 'show server_version'
sql < fixture.sql
if [[ $mode == red ]]; then sql < test.sql; exit 0; fi
for file in 0*.sql; do podman cp "$file" "$cid:/tmp/$file"; done
sql -f /tmp/00_preflight.sql
sql -f /tmp/01_apply.sql
refuse 01_apply 'batch_kind already exists'
sql < test.sql
refuse 02_rollback 'batch_kind in use'
sql <<'SQL'
SET ROLE authenticated;
SET fixture.actor='00000000-0000-0000-0000-000000000001';
UPDATE public.batches SET batch_kind=NULL;
RESET ROLE;
CREATE INDEX fixture_kind_idx ON public.batches(batch_kind);
SQL
refuse 02_rollback 'batch_kind has dependencies'
sql -c 'DROP INDEX public.fixture_kind_idx'
sql -f /tmp/02_rollback.sql
sql -f /tmp/00_preflight.sql
echo 'PASS empty rollback and preflight'
