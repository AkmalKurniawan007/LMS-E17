-- Readiness here is solely for the disposable Core database and dummy account.
SELECT test.ok(NOT has_function_privilege('anon','public.list_ready_midtrans_core_methods_v3(uuid,text)','EXECUTE') AND
 NOT has_function_privilege('authenticated','public.list_ready_midtrans_core_methods_v3(uuid,text)','EXECUTE'),'buyer cannot query readiness authority directly');
SET ROLE service_role;
SELECT test.ok(public.list_ready_midtrans_core_methods_v3('40000000-0000-0000-0000-000000000002','midtrans-sandbox-core-v3:'||repeat('a',64))='["gopay"]'::jsonb,
 'only the approved matching channel is ready; revoked QRIS and unapproved BNI are excluded');
SELECT test.ok(public.list_ready_midtrans_core_methods_v3('40000000-0000-0000-0000-000000000002','midtrans-sandbox-core-v3:'||repeat('b',64))='[]'::jsonb,
 'wrong config is not ready');
SELECT test.ok(public.list_ready_midtrans_core_methods_v3('40000000-0000-0000-0000-000000000003','midtrans-sandbox-core-v3:'||repeat('a',64))='[]'::jsonb,
 'expired approval is not ready');
SELECT test.ok(public.list_ready_midtrans_core_methods_v3('40000000-0000-0000-0000-000000000001','midtrans-sandbox-core-v3:'||repeat('a',64))='[]'::jsonb,
 'legacy Snap account is not ready for Core');
RESET ROLE;
SELECT 'CORE_READINESS_LOCAL_OK';
