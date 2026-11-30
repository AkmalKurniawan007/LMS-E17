\set ON_ERROR_STOP on
SELECT pg_temp.shape() = :'fp0' AS same \gset
SELECT test.ok(:'same'::boolean, 'rollback restores the exact pre-draft catalog shape (duration feature intact)');
SELECT test.ok(to_regclass('public.video_access_grant_expiry') IS NOT NULL AND to_regprocedure('public.video_access_record_bundle_expiry_v1()') IS NOT NULL, 'video_access_duration_v1 untouched by rollback');
SELECT test.ok(md5(coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.module_access_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.payment_invoices t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_orders t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_settlement_events t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY grant_kind, grant_id) FROM public.video_access_grant_expiry t), '')) = :'pre_rows', 'rollback leaves payment, grant and expiry rows untouched');
SELECT 'ROLLBACK_OK';
