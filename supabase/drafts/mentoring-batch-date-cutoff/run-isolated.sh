#!/usr/bin/env bash
set -euo pipefail
case "${1-}" in
  --red-without-draft) mode=red ;;
  '') mode=green ;;
  *) echo 'Usage: bash run-isolated.sh [--red-without-draft]' >&2; exit 2 ;;
esac
[[ $# -le 1 ]] || exit 2
cd -- "$(dirname -- "$0")/../../.."
draft=supabase/drafts/mentoring-batch-date-cutoff
fixture=supabase/drafts/mentoring-admin-foundation/local-fixture.sql
stage1=supabase/migrations/20261129055334_mentoring_batch_registration_v1.sql
files=("$fixture" "$stage1" "$draft/local-cases.sql")
if [[ $mode == green ]]; then files+=("$draft/01_apply.sql" "$draft/02_rollback.sql"); fi

# No host mounts or DB credentials. SQL is sent only to the new socket-only database.
tar -cf - -- "${files[@]}" | podman run --rm --pull=never --network=none --http-proxy=false --user postgres -i \
  --entrypoint bash docker.io/library/postgres:17 -ceu '
    dir=$(mktemp -d /tmp/mentoring-cutoff.XXXXXX)
    cd "$dir"
    tar -xf -
    initdb -D "$dir/data" --auth=trust --no-locale -E UTF8 --no-instructions >/dev/null
    pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-c listen_addresses= -c unix_socket_directories=$dir" -w start >/dev/null
    trap '\''pg_ctl -D "$dir/data" -m fast -w stop >/dev/null'\'' EXIT
    createdb -h "$dir" -U postgres mentoring_admin_synthetic
    pg() { psql -h "$dir" -U postgres -d mentoring_admin_synthetic -X -qAt -w -v ON_ERROR_STOP=1 "$@"; }
    mode=$1 draft=$2 sig="public.mentoring_registration_readiness_v1(uuid,integer)"
    pg -f "$3" -f "$4"
    proc="FROM pg_proc p WHERE oid = '\''$sig'\''::regprocedure"
    snapshot() { pg -c "SELECT to_jsonb(p) $proc"; }
    [[ $(pg -c "SELECT md5(prosrc) $proc") == f8f87a124503bc7a7742e4680b08bdb7 ]]
    if [[ $mode == red ]]; then pg -f "$draft/local-cases.sql"; exit; fi

    check_drift() {
      local script=$1 label=$2 before code=0
      before=$(snapshot)
      pg -f "$script" > drift.log 2>&1 || code=$?
      if [[ $code != 3 || $(snapshot) != "$before" ]] || ! grep -Fq "$label baseline drift" drift.log; then
        printf "FAIL: %s did not reject %s drift as expected (psql exit %s)\n" "$label" "$3" "$code" >&2
        awk 1 drift.log >&2
        exit 1
      fi
      printf "OK: %s rejected %s drift (psql exit %s); drifted definition unchanged\n" "$label" "$3" "$code"
    }
    exercise_drift() {
      local script=$1 label=$2 before
      before=$(snapshot)
      pg -c "ALTER FUNCTION $sig STRICT"
      check_drift "$script" "$label" STRICT
      pg -c "ALTER FUNCTION $sig CALLED ON NULL INPUT"
      pg -c "GRANT EXECUTE ON FUNCTION $sig TO anon"
      check_drift "$script" "$label" ACL
      pg -c "REVOKE EXECUTE ON FUNCTION $sig FROM anon"
      pg -c "SELECT replace(pg_get_functiondef('\''$sig'\''::regprocedure), '\''DECLARE'\'', '\''DECLARE /* synthetic drift */'\'')" | pg
      check_drift "$script" "$label" body
      pg -c "SELECT replace(pg_get_functiondef('\''$sig'\''::regprocedure), '\''DECLARE /* synthetic drift */'\'', '\''DECLARE'\'')" | pg
      [[ $(snapshot) == "$before" ]]
    }
    baseline=$(snapshot)
    metadata=$(pg -c "SELECT to_jsonb(p) - '\''prosrc'\'' $proc")
    apply=$draft/01_apply.sql rollback=$draft/02_rollback.sql
    exercise_drift "$apply" apply
    pg -f "$apply"
    [[ $(pg -c "SELECT to_jsonb(p) - '\''prosrc'\'' $proc") == "$metadata" ]]
    applied=$(snapshot)
    pg -f "$draft/local-cases.sql"
    [[ $(snapshot) == "$applied" ]]
    exercise_drift "$rollback" rollback
    pg -f "$rollback"
    [[ $(snapshot) == "$baseline" ]]
    printf "OK: exact rollback fingerprint and unchanged function metadata/ACL\n"
  ' bash "$mode" "$draft" "$fixture" "$stage1"
