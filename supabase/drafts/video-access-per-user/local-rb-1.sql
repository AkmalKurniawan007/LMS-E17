SELECT test.ok(to_regclass('public.video_access_override_audit') IS NOT NULL, 'draft applied');
INSERT INTO public.video_access_override_audit(admin_id,grant_kind,grant_id,user_id,program_id,mode,old_row_existed,new_expires_at)
  VALUES ('10000000-0000-0000-0000-000000000004','module','a0000000-0000-0000-0000-0000000000f1','a0000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a1','forever',false,NULL);
\set ON_ERROR_STOP off
