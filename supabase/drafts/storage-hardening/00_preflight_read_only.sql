-- READ ONLY. Run before 01_apply.sql. Prints no personal data (object names are reduced to shape flags).
-- 1) buckets, 2) policy list on storage.objects, 3) per-bucket object counts,
-- 4) for each task-submissions object: does a task_submissions row point at it, and will the app still open it
--    (extractTaskSubmissionPath accepts "<submission owner id>/..." and "<submission owner id>_...").
SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets ORDER BY id;
SELECT policyname, permissive, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY policyname;
SELECT bucket_id, count(*) FROM storage.objects GROUP BY bucket_id ORDER BY bucket_id;
SELECT row_number() OVER (ORDER BY o.created_at) AS n,
       o.name LIKE '%/%' AS in_folder,
       EXISTS (SELECT FROM public.task_submissions s WHERE s.file_url LIKE '%' || o.name || '%') AS referenced_by_a_row,
       EXISTS (SELECT FROM public.task_submissions s
               WHERE s.file_url LIKE '%' || o.name || '%'
                 AND (lower(o.name) LIKE lower(s.user_id::text) || '/%' OR lower(o.name) LIKE lower(s.user_id::text) || '\_%')) AS opens_via_app_route,
       o.name LIKE '%/%' AND split_part(o.name, '/', 1) ~* '^[0-9a-f-]{36}$' AS folder_is_uuid
FROM storage.objects o WHERE o.bucket_id = 'task-submissions' ORDER BY o.created_at;
-- Stored public URLs that will stop opening directly (the app opens them through /api/files or admin-signed URLs):
SELECT 'task_submissions.file_url' AS col, count(*) FROM public.task_submissions WHERE file_url LIKE '%/storage/v1/object/public/%'
UNION ALL SELECT 'batches.certificate_template_url', count(*) FROM public.batches WHERE certificate_template_url LIKE '%/storage/v1/object/public/%'
UNION ALL SELECT 'certificates.pdf_url', count(*) FROM public.certificates WHERE pdf_url LIKE '%/storage/v1/object/public/%'
UNION ALL SELECT 'materials.content_url', count(*) FROM public.materials WHERE content_url LIKE '%/storage/v1/object/%'
UNION ALL SELECT 'users.avatar_url (stays public)', count(*) FROM public.users WHERE avatar_url LIKE '%/storage/v1/object/public/%';
