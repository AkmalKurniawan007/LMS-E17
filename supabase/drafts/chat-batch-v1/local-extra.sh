# Sourced only inside the isolated container by run-isolated.sh.
rollback_roundtrip() {
  local change=$1 expected=$2
  pg -f local-fixture.sql -c "$change" -c 'CREATE TEMP TABLE baseline AS SELECT pg_temp.catalog() AS value' \
    -f 01_apply.sql -c "$expected" -f 02_rollback.sql \
    -c "SELECT pg_temp.ok(pg_temp.catalog()=value,'exact rollback catalog (realtime variant)') FROM baseline"
}
if [[ $1 == green ]]; then
  pg -f local-fixture.sql -c 'CREATE TEMP TABLE baseline AS SELECT pg_temp.catalog() AS value' \
    -f 01_apply.sql -f local-fix1.sql -f local-cases.sql

  # Two transactions call in opposite directions. First keeps the pair lock until
  # it has observed the second transaction waiting on that lock.
  PGAPPNAME=chat_first pg -c "BEGIN; SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
    SELECT public.get_or_create_direct_chat_room('00000000-0000-4000-8000-000000000004');
    RESET ROLE;
    DO \$\$ BEGIN
      FOR i IN 1..200 LOOP
        PERFORM pg_stat_clear_snapshot();
        IF EXISTS (SELECT FROM pg_stat_activity WHERE application_name='chat_second' AND wait_event='advisory') THEN RETURN; END IF;
        PERFORM pg_sleep(0.05);
      END LOOP;
      RAISE EXCEPTION 'second direct RPC did not wait on pair lock';
    END \$\$;
    COMMIT;" >first.out &
  first=$!
  for ((i=0;i<100;i++)); do
    if [[ $(pg -c "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name='chat_first' AND wait_event='PgSleep')") == t ]]; then break; fi
    sleep 0.05
  done
  PGAPPNAME=chat_second pg -c "BEGIN; SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000004';
    SELECT public.get_or_create_direct_chat_room('00000000-0000-4000-8000-000000000002'); COMMIT;" >second.out
  wait "$first"
  cmp first.out second.out
  pg -c "DO \$\$ BEGIN
    IF (SELECT count(*) FROM public.chat_rooms WHERE type='direct') <> 2 OR
       (SELECT count(*) FROM public.chat_participants WHERE room_id='$(<first.out)') <> 2 THEN
      RAISE EXCEPTION 'duplicate or incomplete direct room';
    END IF;
    RAISE NOTICE 'PASS: two overlapping direct RPCs return one new room with two participants';
  END \$\$;"

  # Hold a new group open in one session while another eligible caller ensures it.
  pg -c "INSERT INTO public.batches (id,name) VALUES ('00000000-0000-4000-8000-000000000106','Concurrent');
    INSERT INTO public.batch_mentors VALUES ('00000000-0000-4000-8000-000000000106','00000000-0000-4000-8000-000000000002');
    INSERT INTO public.enrollments (user_id,batch_id,status) VALUES
      ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000106','aktif');"
  PGAPPNAME=ensure_first pg -c "BEGIN; SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
    SELECT public.chat_ensure_my_rooms_v1(); RESET ROLE;
    DO \$\$ BEGIN FOR i IN 1..200 LOOP
      PERFORM pg_stat_clear_snapshot();
      IF EXISTS (SELECT FROM pg_stat_activity WHERE application_name='ensure_second' AND wait_event_type='Lock') THEN RETURN; END IF;
      PERFORM pg_sleep(0.05);
    END LOOP; RAISE EXCEPTION 'second ensure did not wait on the new group'; END \$\$; COMMIT;" &
  first=$!
  for ((i=0;i<100;i++)); do
    if [[ $(pg -c "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name='ensure_first' AND wait_event='PgSleep')") == t ]]; then break; fi
    sleep 0.05
  done
  PGAPPNAME=ensure_second pg -c "BEGIN; SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000004';
    SELECT public.chat_ensure_my_rooms_v1(); COMMIT;"
  wait "$first"
  pg -c "DO \$\$ BEGIN
    IF (SELECT count(*) FROM public.chat_rooms WHERE name='Concurrent') <> 1 OR
       (SELECT count(*) FROM public.chat_participants p JOIN public.chat_rooms r ON r.id=p.room_id WHERE r.name='Concurrent') <> 2 THEN
      RAISE EXCEPTION 'concurrent ensure missed group or participants';
    END IF;
    RAISE NOTICE 'PASS: overlapping ensure calls produce one group and both caller rows';
  END \$\$;"

  pg -f 02_rollback.sql -c "DO \$\$ BEGIN
    IF (SELECT count(*) FROM public.chat_rooms) <> 5 OR (SELECT count(*) FROM public.messages) <> 2 THEN
      RAISE EXCEPTION 'rollback unexpectedly removed data';
    END IF;
    RAISE NOTICE 'PASS: rollback in a new session retains generated rooms and messages';
  END \$\$;"

  # Catalog roundtrip in fresh databases. The main tests intentionally changed data.
  for variant in absent existing added disabled; do
    createdb "chat_$variant"
    case "$variant" in
      absent) change='DROP PUBLICATION supabase_realtime'; count=0 ;;
      existing) change='ALTER PUBLICATION supabase_realtime ADD TABLE public.messages'; count=1 ;;
      added) change="INSERT INTO public.messages(content) VALUES ('   ')"; count=1 ;;
      disabled) change="ALTER PUBLICATION supabase_realtime SET (publish='delete')"; count=1 ;;
    esac
    PGDATABASE="chat_$variant" rollback_roundtrip "$change" "SELECT pg_temp.ok((SELECT count(*)=$count FROM pg_publication_tables
      WHERE pubname='supabase_realtime' AND tablename='messages') AND (NOT EXISTS(SELECT FROM pg_publication
      WHERE pubname='supabase_realtime' AND (NOT pubinsert OR pubupdate OR pubdelete OR pubtruncate))), 'realtime: $variant');
      SELECT pg_temp.ok('$variant' <> 'added' OR EXISTS (SELECT FROM public.messages WHERE content='   '), 'legacy content preserved: $variant')"
  done
else
  check_drift() {
    local file=$1 sql=$2 label=$3 code=0 db="drift_${BASHPID}"
    # Save catalog before the rejected change; a failure may not leave partial DDL.
    createdb "$db"
    PGDATABASE="$db" pg -f local-fixture.sql
    if [[ $file == 02_rollback.sql ]]; then PGDATABASE="$db" pg -f 01_apply.sql; fi
    PGDATABASE="$db" pg -c "$sql"
    PGDATABASE="$db" pg_dump --schema-only >before.out
    PGDATABASE="$db" pg -f "$file" >drift.out 2>&1 || code=$?
    if [[ $code != 3 ]] || ! grep -Fq 'chat_batch_v1 drift:' drift.out; then
      printf 'FAIL: drift: %s (exit %s)\n' "$label" "$code" >&2
      cat drift.out >&2
      exit 1
    fi
    PGDATABASE="$db" pg_dump --schema-only >after.out
    diff -u <(grep -vE '^\\(un)?restrict ' before.out) <(grep -vE '^\\(un)?restrict ' after.out)
    printf 'PASS: drift: %s (psql exit %s)\n' "$label" "$code"
  }
  # Subshells supply distinct BASHPID database suffixes.
  (check_drift 01_apply.sql 'ALTER POLICY "Users can view all participants" ON public.chat_participants USING (false)' policy)
  (check_drift 01_apply.sql 'GRANT UPDATE(content) ON public.messages TO anon' column-acl)
  (check_drift 01_apply.sql 'REVOKE TRUNCATE ON public.messages FROM anon' table-acl)
  (check_drift 01_apply.sql 'CREATE FUNCTION public.app_can_access_chat_room(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$' function-overload)
  (check_drift 01_apply.sql "INSERT INTO public.chat_rooms(type,batch_id) SELECT 'group',batch_id FROM public.chat_rooms WHERE type='group'" duplicate-group)
  (check_drift 01_apply.sql "ALTER PUBLICATION supabase_realtime ADD TABLE public.messages WHERE (content <> 'x')" publication-filter)
  (check_drift 01_apply.sql 'ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_rooms' other-publication-table)
  (check_drift 01_apply.sql 'DROP PUBLICATION supabase_realtime; CREATE PUBLICATION supabase_realtime FOR ALL TABLES' publication-all-tables)
  (check_drift 01_apply.sql 'ALTER PUBLICATION supabase_realtime ADD TABLES IN SCHEMA public' publication-schema)
  (check_drift 01_apply.sql "CREATE OR REPLACE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS \$\$ SELECT true \$\$" helper-body)
  (check_drift 01_apply.sql 'ALTER FUNCTION public.app_my_role() OWNER TO service_role' helper-owner)
  (check_drift 01_apply.sql 'ALTER FUNCTION public.app_is_active_student(uuid) RESET row_security' helper-config)
  (check_drift 01_apply.sql 'GRANT EXECUTE ON FUNCTION public.app_is_admin() TO anon' helper-effective-execute)
  (check_drift 01_apply.sql 'GRANT service_role TO authenticated WITH INHERIT TRUE, SET FALSE' browser-effective-inherit)
  pg -c 'REVOKE service_role FROM authenticated'
  (check_drift 01_apply.sql 'GRANT authenticated TO anon WITH INHERIT FALSE, SET TRUE' browser-effective-set)
  pg -c 'REVOKE authenticated FROM anon'
  (check_drift 01_apply.sql 'GRANT pg_read_all_data TO anon' browser-predefined-read-role)
  pg -c 'REVOKE pg_read_all_data FROM anon'
  (check_drift 02_rollback.sql 'GRANT UPDATE(content) ON public.messages TO authenticated' changed-column-acl)
  (check_drift 02_rollback.sql 'GRANT DELETE ON public.messages TO authenticated' changed-table-acl)
  (check_drift 02_rollback.sql 'ALTER POLICY chat_batch_v1_messages_read ON public.messages USING (true)' changed-policy)
  (check_drift 02_rollback.sql 'ALTER FUNCTION public.app_can_access_chat_room(uuid,boolean) VOLATILE' changed-function)
  (check_drift 02_rollback.sql 'CREATE FUNCTION public.synthetic_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$; CREATE TRIGGER synthetic_extra AFTER INSERT ON public.batches FOR EACH ROW EXECUTE FUNCTION public.synthetic_trigger()' added-trigger)
  (check_drift 02_rollback.sql 'ALTER TABLE public.messages DROP CONSTRAINT chat_batch_v1_messages_content_length' removed-constraint)
  (check_drift 02_rollback.sql "ALTER PUBLICATION supabase_realtime SET (publish='insert,update')" changed-publication-flags)
  (check_drift 02_rollback.sql 'DROP INDEX public.chat_batch_v1_one_group' missing-index)
  (check_drift 02_rollback.sql 'ALTER PUBLICATION supabase_realtime DROP TABLE public.messages' changed-publication)
fi
