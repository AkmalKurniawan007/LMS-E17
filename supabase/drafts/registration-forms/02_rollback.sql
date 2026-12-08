-- Empty-schema rollback only. Stop callers and signing first. Never remove Storage objects in SQL.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.registration_forms, public.registration_submission_drafts, public.registration_responses,
 public.registration_upload_grants, public.registration_response_files, storage.buckets, storage.objects IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT FROM public.registration_responses) OR EXISTS (SELECT FROM public.registration_response_files)
    OR EXISTS (SELECT FROM storage.objects WHERE bucket_id IN ('registration-files','registration-headers')) THEN
   RAISE EXCEPTION 'rollback_has_registration_data';
 END IF;
 IF EXISTS (SELECT FROM public.registration_forms) OR EXISTS (SELECT FROM public.registration_submission_drafts)
    OR EXISTS (SELECT FROM public.registration_upload_grants) THEN RAISE EXCEPTION 'rollback_has_registration_configuration'; END IF;
END $$;
DROP POLICY e17_registration_bucket_boundary ON storage.objects;
DROP POLICY e17_registration_bucket_boundary ON storage.buckets;
DELETE FROM storage.buckets WHERE id IN ('registration-files','registration-headers');
DROP FUNCTION public.create_registration_form_v1(uuid,text,text), public.save_registration_form_v1(uuid,uuid,integer,jsonb),
 public.set_registration_form_open_v1(uuid,uuid,integer,boolean), public.get_public_registration_form_v1(text),
 public.start_registration_draft_v1(text,integer,text,text), public.prepare_registration_upload_v1(text,text,text,uuid,text,integer),
 public.get_registration_uploads_v1(text,text,text,uuid[]), public.submit_registration_v1(text,integer,text,text,jsonb,uuid[]),
 public.set_registration_response_status_v1(uuid,uuid,uuid[],text), public.list_registration_orphans_v1(integer),
 public.finalize_registration_orphans_v1(uuid[]), public.prune_registration_metadata_v1(integer);
DROP FUNCTION public.registration_system_questions_v1(), public.registration_require_admin_v1(uuid), public.registration_definition_v1(uuid),
 public.registration_rate_take_v1(uuid,text,text,integer), public.registration_lock_form_v1(text),
 public.registration_lock_draft_v1(uuid,integer,text,text), public.registration_valid_uploads_v1(uuid,uuid[]);
DROP TABLE public.registration_response_files, public.registration_upload_grants, public.registration_submission_drafts,
 public.registration_rate_key, public.registration_rate_limits, public.registration_responses, public.registration_form_questions,
 public.registration_form_sections, public.registration_forms;
NOTIFY pgrst, 'reload schema';
COMMIT;
