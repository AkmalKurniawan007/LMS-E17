#!/usr/bin/env bash
# C7a: fresh PG17 via stdin only (no network/host mount/password/DB URL). Production-shaped video_access fixture.
# Modes: red (no change), green (apply, test, rollback, ACL fingerprint), drift (precheck must refuse).
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
mode=${1:-green}
[[ $# -le 1 && $mode =~ ^(green|red|drift|unfixed)$ ]] || { printf 'Usage: bash %s [red|green|drift|unfixed]\n' "$0" >&2; exit 2; }
{
  cat "$here/local-fixture.sql"
  case "$mode" in
    green) cat "$here/01_apply.sql" ;;
    drift) printf "\nGRANT MAINTAIN ON public.video_access TO anon;\nCREATE POLICY extra ON public.video_access FOR SELECT USING (true);\n"; cat "$here/01_apply.sql" ;;
  esac
  if [[ $mode != drift ]]; then
    printf '\\set expected %s\n' "${mode/unfixed/green}"
    cat "$here/local-cases.sql"
    if [[ $mode == green ]]; then
      cat "$here/02_rollback.sql"
      printf "\nDO \$\$ BEGIN IF (SELECT string_agg(grantee||privilege_type,',' ORDER BY grantee,privilege_type) FROM information_schema.role_table_grants WHERE table_name='video_access') IS DISTINCT FROM (SELECT acl FROM acl0) THEN RAISE EXCEPTION 'FAIL: rollback did not restore ACL'; END IF; RAISE NOTICE 'PASS: rollback restores the captured ACL'; END \$\$;\n"
    fi
  fi
} | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/c7a.XXXXXX)
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres c7a_synthetic
    psql -h "$dir" -U postgres -d c7a_synthetic -X -qAt -w -v ON_ERROR_STOP=1
  '
