BEGIN;
SELECT set_config('fixture.expected', :'expected', true);
CREATE FUNCTION pg_temp.expect_delta(actual bigint, red bigint, green bigint, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ok(actual = CASE current_setting('fixture.expected') WHEN 'red' THEN red ELSE green END,
    current_setting('fixture.expected') || ': ' || label || ' (observed ' || actual || ')');
END $$;
-- Row count affected/visible for one statement run as a role (0 when RLS hides it, -1 when refused). Always undone.
CREATE FUNCTION pg_temp.dml(r text, sub uuid, stmt text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub::text, ''), false);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN
    EXECUTE stmt; GET DIAGNOSTICS n = ROW_COUNT;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'undo';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
            WHEN insufficient_privilege THEN n := -1;
  END;
  RESET ROLE;
  RETURN n;
END $$;
-- 1 = allowed / visible, 0 = refused or hidden.
CREATE FUNCTION pg_temp.ins(r text, sub uuid, b text, n text) RETURNS bigint LANGUAGE sql AS $$
  SELECT (pg_temp.dml(r, sub, format('INSERT INTO storage.objects(bucket_id,name) VALUES (%L,%L)', b, n)) > 0)::int $$;
CREATE FUNCTION pg_temp.sel(r text, sub uuid, b text, n text) RETURNS bigint LANGUAGE sql AS $$
  SELECT (pg_temp.dml(r, sub, format('SELECT * FROM storage.objects WHERE bucket_id=%L AND name=%L', b, n)) > 0)::int $$;
CREATE FUNCTION pg_temp.upd(r text, sub uuid, b text, n text) RETURNS bigint LANGUAGE sql AS $$
  SELECT (pg_temp.dml(r, sub, format('UPDATE storage.objects SET name=name WHERE bucket_id=%L AND name=%L', b, n)) > 0)::int $$;
CREATE FUNCTION pg_temp.del(r text, sub uuid, b text, n text) RETURNS bigint LANGUAGE sql AS $$
  SELECT (pg_temp.dml(r, sub, format('DELETE FROM storage.objects WHERE bucket_id=%L AND name=%L', b, n)) > 0)::int $$;

-- Existing data is never touched by the apply: object counts equal the captured production counts.
SELECT pg_temp.expect_delta((SELECT count(*) FROM storage.objects WHERE bucket_id = 'task-submissions'), 6, 6, 'task-submissions keeps its 6 objects');
SELECT pg_temp.expect_delta((SELECT count(*) FROM storage.objects), 15, 15, 'total object count unchanged (6 + 1 + 8)');

-- ===== actors (ids from the shared LMS fixture): admin id(1,1); mentor id(1,2) assigned to batches id(4,1..6)
-- u15 active siswa batch1, u18 graduated batch1, u19 active siswa batch2, u11 NULL-role buyer, m50 unassigned mentor.
INSERT INTO public.users (id, email, full_name, role) VALUES (pg_temp.id(1, 50), 'm50@example.test', 'Other mentor', 'mentor');
INSERT INTO public.enrollments (user_id, batch_id, status, enrollment_source, tier) VALUES
  (pg_temp.id(1, 15), pg_temp.id(4, 1), 'aktif', 'manual_admin', 'expert'),
  (pg_temp.id(1, 18), pg_temp.id(4, 1), 'lulus', 'manual_admin', 'expert'),
  (pg_temp.id(1, 19), pg_temp.id(4, 2), 'aktif', 'manual_admin', 'expert');
INSERT INTO public.batches (id, program_id, name, start_date, end_date) VALUES (pg_temp.id(4, 20), pg_temp.id(2, 1), 'NoMentor', current_date, current_date + 9);
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), ('task-submissions', pg_temp.id(1, 19)::text || '/other.pdf'),
  ('materials', pg_temp.id(4, 1)::text || '/a.pdf'), ('materials', pg_temp.id(4, 2)::text || '/a.pdf'), ('materials', pg_temp.id(4, 20)::text || '/a.pdf'),
  ('materials', 'notauuid/x.pdf'), ('materials', 'root.pdf'),
  ('avatars', pg_temp.id(1, 15)::text || '-1.png'), ('avatars', pg_temp.id(1, 19)::text || '-1.png'),
  ('portfolio-assets', pg_temp.id(1, 15)::text || '/p.png'), ('portfolio-assets', pg_temp.id(1, 19)::text || '/p.png'),
  ('certificates', 'c/1.pdf'), ('certificate-templates', 't1.jpg'), ('bulk-imports', 'b1.xlsx');

-- ===== task-submissions (siswa browser session uploads "<uid>/<task>_<ts>.<ext>")
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 15)::text || '/t_1.pdf'), 1, 1, 'student uploads into own folder (the app''s upload path)');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 19)::text || '/t_1.pdf'), 1, 0, 'student cannot upload into another student''s folder');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'task-submissions', 'root.pdf'), 1, 0, 'student cannot upload at bucket root');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 11), 'task-submissions', pg_temp.id(1, 11)::text || '/t_1.pdf'), 1, 0, 'NULL-role buyer cannot upload (siswa only)');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 1, 1, 'student reads own file');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 19)::text || '/other.pdf'), 1, 0, 'student cannot read another student''s file');
SELECT pg_temp.expect_delta(pg_temp.upd('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 1, 0, 'student cannot overwrite own submitted file');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 1, 0, 'student cannot delete own submitted file');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 15), 'task-submissions', pg_temp.id(1, 19)::text || '/other.pdf'), 1, 0, 'student cannot delete another student''s file');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 2), 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 1, 0, 'mentor browser session cannot read directly (app uses admin-signed URLs)');
SELECT pg_temp.expect_delta(pg_temp.sel('anon', NULL, 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 0, 0, 'anon cannot list task-submissions');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 1), 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 1, 1, 'admin reads');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 1), 'task-submissions', pg_temp.id(1, 15)::text || '/own.pdf'), 1, 1, 'admin deletes');
-- ===== materials ("<batch_id>/...")
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 15), 'materials', pg_temp.id(4, 1)::text || '/a.pdf'), 1, 1, 'active student of the batch reads its material');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 18), 'materials', pg_temp.id(4, 1)::text || '/a.pdf'), 1, 1, 'graduated student of the batch keeps read access');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 19), 'materials', pg_temp.id(4, 1)::text || '/a.pdf'), 1, 0, 'student of another batch cannot read');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 15), 'materials', pg_temp.id(4, 2)::text || '/a.pdf'), 1, 0, 'student cannot read another batch''s material');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 11), 'materials', pg_temp.id(4, 1)::text || '/a.pdf'), 1, 0, 'NULL-role buyer cannot read');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'materials', pg_temp.id(4, 1)::text || '/new.pdf'), 1, 0, 'student cannot upload materials');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 2), 'materials', pg_temp.id(4, 1)::text || '/new.pdf'), 1, 1, 'assigned mentor uploads to own batch');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 2), 'materials', pg_temp.id(4, 1)::text || '/a.pdf'), 1, 1, 'assigned mentor deletes in own batch');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 50), 'materials', pg_temp.id(4, 1)::text || '/new.pdf'), 1, 0, 'unassigned mentor cannot upload');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 2), 'materials', pg_temp.id(4, 20)::text || '/a.pdf'), 1, 0, 'mentor cannot read a batch they are not assigned to');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 2), 'materials', 'notauuid/x2.pdf'), 1, 0, 'non-uuid folder: mentor refused, no cast error');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 1), 'materials', 'notauuid/x2.pdf'), 1, 1, 'admin may upload anywhere');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 2), 'materials', 'root2.pdf'), 1, 0, 'mentor cannot upload at bucket root');
SELECT pg_temp.expect_delta(pg_temp.sel('anon', NULL, 'materials', pg_temp.id(4, 1)::text || '/a.pdf'), 0, 0, 'anon cannot list materials');
-- ===== avatars (public bucket; profile page uploads "<uid>-<ts>.<ext>" at the root)
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'avatars', pg_temp.id(1, 15)::text || '-1700000001.png'), 1, 1, 'user uploads own avatar (the app''s upload path)');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 11), 'avatars', pg_temp.id(1, 11)::text || '-1700000001.png'), 1, 1, 'NULL-role buyer uploads own avatar');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'avatars', pg_temp.id(1, 19)::text || '-1700000001.png'), 1, 0, 'cannot upload under another user''s name');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'avatars', 'evil.png'), 1, 0, 'cannot upload an arbitrary root name');
SELECT pg_temp.expect_delta(pg_temp.upd('authenticated', pg_temp.id(1, 15), 'avatars', pg_temp.id(1, 19)::text || '-1.png'), 1, 0, 'cannot overwrite another user''s avatar');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 15), 'avatars', pg_temp.id(1, 19)::text || '-1.png'), 1, 0, 'cannot delete another user''s avatar');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 15), 'avatars', pg_temp.id(1, 15)::text || '-1.png'), 1, 1, 'can delete own avatar');
SELECT pg_temp.expect_delta(pg_temp.sel('anon', NULL, 'avatars', pg_temp.id(1, 19)::text || '-1.png'), 1, 0, 'anon list/select via API: red allowed; green only the public-bucket URL path serves files (unverified offline)');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 1), 'avatars', 'admin-set.png'), 1, 1, 'admin may write');
-- ===== portfolio-assets (public bucket; owner folder)
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'portfolio-assets', pg_temp.id(1, 15)::text || '/p2.png'), 1, 1, 'owner uploads into own folder');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'portfolio-assets', pg_temp.id(1, 19)::text || '/p2.png'), 1, 0, 'cannot upload into another folder');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 15), 'portfolio-assets', pg_temp.id(1, 19)::text || '/p.png'), 1, 0, 'cannot delete another user''s asset');
SELECT pg_temp.expect_delta(pg_temp.del('authenticated', pg_temp.id(1, 15), 'portfolio-assets', pg_temp.id(1, 15)::text || '/p.png'), 1, 1, 'owner deletes own asset');
SELECT pg_temp.expect_delta(pg_temp.sel('anon', NULL, 'portfolio-assets', pg_temp.id(1, 19)::text || '/p.png'), 1, 0, 'anon API select (public URL path unchanged, unverified offline)');
-- ===== admin only buckets
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 15), 'certificates', 'c/1.pdf'), 1, 0, 'student cannot read certificates directly');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'certificates', 'c/2.pdf'), 1, 0, 'student cannot write certificates');
SELECT pg_temp.expect_delta(pg_temp.sel('anon', NULL, 'certificates', 'c/1.pdf'), 1, 0, 'anon cannot list certificates');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 1), 'certificates', 'c/1.pdf'), 1, 1, 'admin reads certificates');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 2), 'certificates', 'c/2.pdf'), 1, 0, 'mentor cannot write certificates');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 1), 'certificate-templates', 'template_new.jpg'), 0, 1, 'admin can upload a template (certificate-manager.tsx); no baseline policy existed');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 1), 'certificate-templates', 't1.jpg'), 0, 1, 'admin can read templates (signed-URL preview)');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'certificate-templates', 'template_evil.jpg'), 0, 0, 'student cannot upload a template');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 2), 'certificate-templates', 'template_evil.jpg'), 0, 0, 'mentor cannot upload a template');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 15), 'bulk-imports', 'b1.xlsx'), 1, 0, 'student cannot read bulk imports');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 2), 'bulk-imports', 'b2.xlsx'), 1, 0, 'mentor cannot write bulk imports');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 1), 'bulk-imports', 'b2.xlsx'), 1, 1, 'admin writes bulk imports');
-- ===== payment-proofs untouched
SELECT pg_temp.expect_delta((SELECT (jsonb_agg(to_jsonb(p) ORDER BY policyname) = (SELECT j FROM st_payment_before))::int FROM pg_policies p WHERE schemaname = 'storage' AND policyname LIKE 'batch1\_%'), 1, 1, 'payment-proofs policies byte-identical');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'payment-proofs', pg_temp.id(1, 15)::text || '/order_9.png'), 1, 1, 'buyer still uploads own proof');
SELECT pg_temp.expect_delta(pg_temp.ins('authenticated', pg_temp.id(1, 15), 'payment-proofs', pg_temp.id(1, 19)::text || '/order_9.png'), 0, 0, 'buyer cannot upload into another buyer''s proof folder');
SELECT pg_temp.expect_delta(pg_temp.sel('authenticated', pg_temp.id(1, 19), 'payment-proofs', pg_temp.id(1, 15)::text || '/order_1.png'), 0, 0, 'proofs of other buyers stay hidden');
-- ===== bucket visibility
SELECT pg_temp.expect_delta((SELECT count(*) FROM storage.buckets WHERE public), 6, 2, 'public bucket count (green: avatars + portfolio-assets only)');
SELECT pg_temp.expect_delta((SELECT count(*) FROM storage.buckets WHERE NOT public AND id IN ('task-submissions','materials','bulk-imports','certificate-templates','certificates','payment-proofs')), 2, 6, 'private buckets');
SELECT pg_temp.expect_delta((SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'), 29, 21, 'storage.objects policy count');
ROLLBACK;
