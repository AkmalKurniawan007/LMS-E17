#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
cid=$(podman run --detach --rm --pull=never --network=none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 -c listen_addresses=)
trap 'podman stop --time 1 "$cid" >/dev/null' EXIT
sql() { podman exec -i "$cid" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
for _ in $(seq 60); do podman exec "$cid" pg_isready -q -U postgres && sql -Atc 'select 1' >/dev/null 2>&1 && break; sleep 0.5; done
sql <<'SQL'
CREATE TABLE public.sessions (id serial PRIMARY KEY, order_number integer,
  CONSTRAINT sessions_order_number_check CHECK (((order_number >= 1) AND (order_number <= 10))));
CREATE TABLE public.program_sessions (id serial PRIMARY KEY, order_number integer NOT NULL,
  CONSTRAINT program_sessions_order_number_check CHECK (((order_number >= 1) AND (order_number <= 10))));
INSERT INTO public.sessions(order_number) VALUES (1),(10),(NULL);
INSERT INTO public.program_sessions(order_number) VALUES (1),(10);
SQL
pass() { echo "PASS $*"; }
! sql -c 'INSERT INTO public.sessions(order_number) VALUES (11)' 2>/dev/null && pass "before: 11 rejected"
sql -f - < "$here/00_preflight.sql" && pass "preflight ok before"
sql -f - < "$here/01_apply.sql" && pass "apply ok"
! sql -f - < "$here/00_preflight.sql" 2>/dev/null && pass "preflight fails after"
! sql -f - < "$here/01_apply.sql" 2>/dev/null && pass "second apply refused"
sql -c 'INSERT INTO public.sessions(order_number) VALUES (11),(50),(250)' && pass "sessions 11/50/250 accepted"
sql -c 'INSERT INTO public.program_sessions(order_number) VALUES (11),(99)' && pass "program_sessions 11/99 accepted"
! sql -c 'INSERT INTO public.sessions(order_number) VALUES (0)' 2>/dev/null && pass "sessions 0 rejected"
! sql -c 'INSERT INTO public.program_sessions(order_number) VALUES (-1)' 2>/dev/null && pass "program_sessions -1 rejected"
[[ $(sql -Atc 'select count(*) from public.sessions') == 6 ]] && pass "existing rows kept"
! sql -f - < "$here/02_rollback.sql" 2>/dev/null && pass "rollback refused while >10 exists"
sql -c 'DELETE FROM public.sessions WHERE order_number > 10; DELETE FROM public.program_sessions WHERE order_number > 10'
sql -f - < "$here/02_rollback.sql" && sql -f - < "$here/00_preflight.sql" && pass "rollback restores 1..10"
echo ALL PASS
