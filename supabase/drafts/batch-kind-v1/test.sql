SELECT batch_kind FROM public.batches;
DO $$ BEGIN
 ASSERT NOT EXISTS (SELECT FROM public.batches WHERE batch_kind IS NOT NULL);
 ASSERT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.batches'::regclass AND attname='batch_kind'
   AND atttypid='text'::regtype AND NOT attnotnull AND NOT atthasdef);
 ASSERT NOT EXISTS (SELECT FROM pg_proc p, aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid='public.guard_batch_kind()'::regprocedure AND a.grantee<>p.proowner);
END $$;
SET ROLE authenticated;
SET fixture.actor='00000000-0000-0000-0000-000000000001';
INSERT INTO public.batches(id,name,status,batch_kind) VALUES
 ('10000000-0000-0000-0000-000000000003','Other','active','training');
UPDATE public.batches SET batch_kind='mini_bootcamp' WHERE name='expert Bootcamp';
UPDATE public.batches SET batch_kind='bootcamp' WHERE name='complete Mini Bootcamp';
DO $$ DECLARE bad text; BEGIN
 ASSERT (SELECT count(DISTINCT batch_kind)=2 AND count(DISTINCT program_id)=1 FROM public.batches
   WHERE program_id='20000000-0000-0000-0000-000000000001' AND status='active');
 ASSERT (SELECT batch_kind='training' FROM public.batches WHERE name='Other');
 FOREACH bad IN ARRAY ARRAY['','Bootcamp','training ','expert','complete'] LOOP
   BEGIN
     UPDATE public.batches SET batch_kind=bad;
     RAISE EXCEPTION 'accepted invalid kind %',bad;
   EXCEPTION WHEN check_violation THEN NULL; END;
 END LOOP;
END $$;
UPDATE public.batches SET batch_kind=NULL WHERE name='Other';
DO $$ DECLARE actor text; BEGIN
 FOREACH actor IN ARRAY ARRAY['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003'] LOOP
   PERFORM set_config('fixture.actor',actor,false);
   ASSERT (SELECT count(*)=1 FROM public.batches);
   UPDATE public.batches SET timezone='UTC'; ASSERT NOT FOUND;
   UPDATE public.batches SET batch_kind=NULL; ASSERT NOT FOUND;
   BEGIN
     INSERT INTO public.batches(id,name,status) VALUES (gen_random_uuid(),'Denied','active');
     RAISE EXCEPTION 'RLS allowed insert';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
END $$;
RESET fixture.actor;
SET ROLE anon;
DO $$ BEGIN ASSERT NOT EXISTS (SELECT FROM public.batches); END $$;
SET ROLE service_role;
INSERT INTO public.batches(id,name,status) VALUES (gen_random_uuid(),'Legacy','active');
UPDATE public.batches SET timezone='UTC' WHERE name='Other';
UPDATE public.batches SET batch_kind=batch_kind, timezone='UTC' WHERE name='expert Bootcamp';
DO $$ BEGIN
 ASSERT (SELECT count(*)=2 FROM public.batches WHERE batch_kind IS NULL AND name IN ('Other','Legacy'));
 ASSERT (SELECT count(*)=2 FROM public.batches WHERE timezone='UTC');
 BEGIN
   INSERT INTO public.batches(id,name,status,batch_kind) VALUES (gen_random_uuid(),'Denied','active','training');
   RAISE EXCEPTION 'service inserted kind';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.batches SET batch_kind='training' WHERE name='Legacy';
   RAISE EXCEPTION 'service assigned kind';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.batches SET batch_kind='training' WHERE name='expert Bootcamp';
   RAISE EXCEPTION 'service changed kind';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.batches SET batch_kind=NULL WHERE name='expert Bootcamp';
   RAISE EXCEPTION 'service cleared kind';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo PASS baseline RLS, kinds, ACL and legacy service

-- Skenario terpisah, bukan hak Mentor saat ini.
BEGIN;
CREATE POLICY fixture_more_writes ON public.batches FOR UPDATE TO authenticated USING (public.app_can_view_batch(id));
SET LOCAL ROLE authenticated;
SET LOCAL fixture.actor='00000000-0000-0000-0000-000000000002';
DO $$ BEGIN
 UPDATE public.batches SET timezone='Asia/Jakarta'; ASSERT FOUND;
 BEGIN
   UPDATE public.batches SET batch_kind='training';
   RAISE EXCEPTION 'mentor changed kind';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
\echo PASS hypothetical wider UPDATE policy
