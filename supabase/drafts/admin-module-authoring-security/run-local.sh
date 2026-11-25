#!/usr/bin/env bash
# Explicit opt-in; never read database URLs, environment credentials or .env files.
set -euo pipefail
if [[ $# != 1 || "$1" != '--local-dummy-only' ]]; then
  printf '%s\n' 'Refusing: pass --local-dummy-only for the pinned isolated PostgreSQL fixture.' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")"
python3 -I - <<'PY'
import json, subprocess

def check(condition, message):
    if not condition:
        raise SystemExit(message)
# Select metadata only: never retrieve container environment/credentials.
fmt = '{"id":{{json .ID}},"name":{{json .Name}},"image":{{json .Image}},"imageName":{{json .ImageName}},"network":{{json .HostConfig.NetworkMode}},"ports":{{json .HostConfig.PortBindings}},"networkPorts":{{json .NetworkSettings.Ports}},"mounts":[{{range $i,$m := .Mounts}}{{if $i}},{{end}}{"type":{{json $m.Type}},"destination":{{json $m.Destination}}}{{end}}],"create":{{json .Config.CreateCommand}}}'
meta = json.loads(subprocess.check_output(['podman','inspect','e17-module-authoring-pg','--format',fmt], text=True))
expected_create=['podman','run','--detach','--name','e17-module-authoring-pg','--network','none','--env','POSTGRES_HOST_AUTH_METHOD=trust','docker.io/library/postgres:17','-c','listen_addresses=']
check(meta['id']=='bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab', 'Unexpected container ID')
check(meta['name'].lstrip('/')=='e17-module-authoring-pg', 'Unexpected container name')
check(meta['image']=='140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4', 'Unexpected image ID')
check(meta['imageName']=='docker.io/library/postgres:17', 'Unexpected image name')
check(meta['network']=='none', 'Network must be none')
check(not meta['ports'] and not any((meta['networkPorts'] or {}).values()), 'Published ports forbidden')
check(meta['mounts']==[{'type':'volume','destination':'/var/lib/postgresql/data'}], 'Only the single image data volume is allowed; no host/bind/tmpfs/extra mounts')
check(meta['create']==expected_create, 'Unexpected creation command; external mount or changed configuration forbidden')
print('Pinned local container identity/isolation verified (single image data volume allowed).')
PY
psql_local() {
  podman exec -i e17-module-authoring-pg psql -X -U postgres -d e17_module_authoring -v ON_ERROR_STOP=1 "$@"
}
psql_local -c "DO \$\$ BEGIN IF current_database()<>'e17_module_authoring' OR current_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'Unexpected local database/user/version'; END IF; END \$\$;"
# Idempotent fixture; NO DROP/TRUNCATE/reset. Regression authoring data rolls back.
psql_local < local-fixture.sql
psql_local < 01_apply.sql
psql_local < 02_verify_read_only.sql
psql_local < local-regression.sql
# Fail-closed probe: temporary baseline tampering must abort, then connection exit
# rolls back the outer transaction. Never commits the modified RLS state.
probe=$(mktemp)
trap 'rm -f -- "$probe"' EXIT
if { printf '%s\n' 'BEGIN;' 'ALTER TABLE public.course_modules DISABLE ROW LEVEL SECURITY;'; printf '\n'; while IFS= read -r line; do printf '%s\n' "$line"; done < 01_apply.sql; } | psql_local >"$probe" 2>&1; then
  printf '%s\n' 'ERROR: unexpected baseline was accepted' >&2
  exit 1
fi
if ! grep -q 'Unexpected owner/RLS/FORCE' "$probe"; then
  printf '%s\n' 'ERROR: baseline rejection did not have the expected cause' >&2
  exit 1
fi
printf '%s\n' 'Unrecognized baseline rejected and rolled back.'
psql_local < 02_verify_read_only.sql
