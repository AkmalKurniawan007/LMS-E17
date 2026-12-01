BEGIN;
SELECT set_config('fixture.expected', :'expected', true);
CREATE FUNCTION pg_temp.ok(actual boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF actual IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF; RAISE NOTICE 'PASS: %', label; END $$;
CREATE FUNCTION pg_temp.expect_delta(actual bigint, red bigint, green bigint, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM pg_temp.ok(actual = CASE current_setting('fixture.expected') WHEN 'red' THEN red ELSE green END,
  current_setting('fixture.expected') || ': ' || label || ' (observed ' || actual || ')'); END $$;
-- Run a statement as a role; returns 'ok:<rowcount>' or 'denied:<sqlstate>'. Rolled back to a savepoint so cases stay independent.
CREATE FUNCTION pg_temp.try(r text, sub uuid, stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint; res text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub::text, ''), false);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN
    EXECUTE stmt; GET DIAGNOSTICS n = ROW_COUNT; res := 'ok:' || n;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'undo';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
            WHEN OTHERS THEN res := 'denied:' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN res;
END $$;
CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid $$;

-- Reads unchanged (own rows only)
SELECT pg_temp.expect_delta((SELECT (pg_temp.try('authenticated', pg_temp.u(1), 'SELECT * FROM public.video_access') = 'ok:1')::int), 1, 1, 'authenticated: SELECT works');
CREATE FUNCTION pg_temp.visible(sub uuid) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint; BEGIN
  PERFORM set_config('request.jwt.claim.sub', sub::text, false); SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.video_access; RESET ROLE; RETURN n; END $$;
SELECT pg_temp.expect_delta(pg_temp.visible(pg_temp.u(1)), 1, 1, 'authenticated sees only own row (RLS)');
SELECT pg_temp.expect_delta((pg_temp.try('anon', NULL, 'SELECT * FROM public.video_access') = 'denied:42501')::int, 0, 1, 'anon: SELECT refused');
-- Row writes: RLS already blocks them (no policy) in both states
SELECT pg_temp.expect_delta((pg_temp.try('authenticated', pg_temp.u(1), $$INSERT INTO public.video_access(user_id,program_id,tier) VALUES (pg_temp.u(1),'p9','expert')$$) = 'denied:42501')::int, 1, 1, 'authenticated: INSERT refused');
SELECT pg_temp.expect_delta((pg_temp.try('authenticated', pg_temp.u(1), $$UPDATE public.video_access SET is_active=false WHERE user_id=pg_temp.u(1)$$) IN ('ok:0','denied:42501'))::int, 1, 1, 'authenticated: UPDATE cannot change any row');
SELECT pg_temp.expect_delta((pg_temp.try('authenticated', pg_temp.u(1), $$DELETE FROM public.video_access$$) IN ('ok:0','denied:42501'))::int, 1, 1, 'authenticated: DELETE cannot remove any row');
-- Privileges RLS does not cover: the real holes
SELECT pg_temp.expect_delta((pg_temp.try('authenticated', pg_temp.u(1), 'TRUNCATE public.video_access') = 'denied:42501')::int, 0, 1, 'authenticated: TRUNCATE refused');
SELECT pg_temp.expect_delta((pg_temp.try('anon', NULL, 'TRUNCATE public.video_access') = 'denied:42501')::int, 0, 1, 'anon: TRUNCATE refused');
SELECT pg_temp.expect_delta((has_table_privilege('authenticated', 'public.video_access', 'REFERENCES'))::int, 1, 0, 'authenticated: REFERENCES privilege gone');
SELECT pg_temp.expect_delta((has_table_privilege('authenticated', 'public.video_access', 'TRIGGER'))::int, 1, 0, 'authenticated: TRIGGER privilege gone');
SELECT pg_temp.expect_delta((has_table_privilege('anon', 'public.video_access', 'INSERT,UPDATE,DELETE,SELECT'))::int, 1, 0, 'anon: no table privileges left');
-- Writers that must keep working
SELECT pg_temp.expect_delta((pg_temp.try('service_role', NULL, $$INSERT INTO public.video_access(user_id,program_id,tier) VALUES (pg_temp.u(3),'p1','expert')$$) = 'ok:1')::int, 1, 1, 'service_role (admin client): INSERT works');
SELECT pg_temp.expect_delta((pg_temp.try('service_role', NULL, $$INSERT INTO public.video_access(user_id,program_id,tier) VALUES (pg_temp.u(1),'p1','expert') ON CONFLICT (user_id,program_id) DO UPDATE SET is_active=true$$) = 'ok:1')::int, 1, 1, 'service_role: UPSERT (as in grant paths) works');
SELECT pg_temp.expect_delta((pg_temp.try('service_role', NULL, $$UPDATE public.video_access SET is_active=false WHERE user_id=pg_temp.u(1)$$) = 'ok:1')::int, 1, 1, 'service_role: UPDATE (revoke path) works');
SELECT pg_temp.expect_delta((pg_temp.try('authenticated', pg_temp.u(3), $$SELECT public.fake_confirm(pg_temp.u(3),'p2')$$) = 'ok:1')::int, 1, 1, 'authenticated calling SECURITY DEFINER writer (confirm_checkout_order pattern) still works');
ROLLBACK;
