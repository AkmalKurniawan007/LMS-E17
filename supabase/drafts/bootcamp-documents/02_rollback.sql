-- Empty-install rollback only. Stop signing, uploads, record callers, and imports first.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
DO $$ BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'documents_rollback_requires_postgres';
  END IF;
END $$;
-- Lock in record's Storage-before-documents order; no race between the check and DDL.
LOCK TABLE storage.objects,storage.buckets,public.participant_documents IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF row_security_active('storage.objects'::regclass) OR row_security_active('storage.buckets'::regclass)
    OR row_security_active('public.participant_documents'::regclass) THEN
    RAISE EXCEPTION 'rollback_documents_visibility_drift';
  END IF;
  IF EXISTS (SELECT FROM public.participant_documents) THEN
    RAISE EXCEPTION 'rollback_documents_has_rows';
  END IF;
  IF EXISTS (SELECT FROM storage.objects WHERE bucket_id='participant-documents') THEN
    RAISE EXCEPTION 'rollback_documents_has_objects';
  END IF;
END $$;
DROP FUNCTION public.participant_document_record_v1(uuid,text,text),public.my_bootcamp_missing_documents_v1(),
  public.bootcamp_reminder_blocked_users_v1(uuid[]);
DROP TABLE public.participant_documents;
DROP POLICY e17_participant_documents_boundary ON storage.objects;
DROP POLICY e17_participant_documents_boundary ON storage.buckets;
DELETE FROM storage.buckets WHERE id='participant-documents';
NOTIFY pgrst, 'reload schema';
COMMIT;
