SELECT pg_temp.shape() = :'fp0' AS same \gset
SELECT test.ok(:'same'::boolean, 'rollback restores the exact baseline catalog shape');
SELECT test.ok(md5(coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.module_access_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t), '')) = :'pre_rows', 'rollback leaves grant rows untouched');
SELECT 'ROLLBACK_OK';
