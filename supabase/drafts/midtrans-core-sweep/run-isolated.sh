#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
here=$(cd -- "$(dirname -- "$0")" && pwd)
capture=${1:-"$here/../../../.superpowers/sdd/2026-12-11-pembayaran-qris/prod-capture.json"}
cid=$(podman run --detach --rm --pull=never --network=none \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 -c listen_addresses=)
trap 'podman stop --time 1 "$cid" >/dev/null' EXIT
sql() { podman exec -i "$cid" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
for ((i=0; i<80; i++)); do
  if [[ $(podman exec "$cid" ps -p 1 -o comm=) == postgres ]] && sql -Atc 'SELECT 1' >/dev/null 2>&1; then break; fi
  sleep 0.25
done
sql < "$here/fixture.sql"
python3 - "$capture" <<'PY' | sql
import json, sys
with open(sys.argv[1]) as f:
    capture = json.load(f)
# Use the captured column definitions, uniqueness and foreign keys, and exact function bodies/ACLs.
for t in capture['tables']:
    columns = [f'{name} {typ}' + (' NOT NULL' if nullable == 'NO' else '')
               for name, typ, nullable in (c.split(':') for c in t['cols'].split(', '))]
    print(f'CREATE TABLE public.{t["table_name"]} ({", ".join(columns)});')
for c in sorted(capture['constraints'], key=lambda c: c['def'].startswith('FOREIGN KEY')):
    print(f'ALTER TABLE public.{c["tbl"]} ADD CONSTRAINT {c["conname"]} {c["def"]};')
print('SET check_function_bodies=off;')  # Existing functions serve as definition snapshots, not callable fixtures.
for f in capture['functions']:
    if f['proname'] not in {'list_midtrans_reconcile_candidates_v3', 'get_midtrans_core_invoice_binding_v3',
                            'prepare_midtrans_core_invoice_v3', 'record_midtrans_core_charge_v3', 'apply_midtrans_core_observation_v3'}:
        continue
    sig = f'public.{f["proname"]}({f["args"]})'
    print(f['def'].rstrip() + ';')
    print(f'REVOKE ALL ON FUNCTION {sig} FROM PUBLIC; GRANT EXECUTE ON FUNCTION {sig} TO service_role;')
PY
sql < "$here/00_preflight.sql"
echo 'captured dependency definitions, ACLs and columns match'
if [[ ${RED_ONLY:-0} == 1 ]]; then sql < "$here/cases.sql"; exit; fi
sql < "$here/01_apply.sql"
sql < "$here/cases.sql"
sql < "$here/02_rollback.sql"
sql < "$here/00_preflight.sql"
echo 'rollback removed only the selector; dependencies still match'
