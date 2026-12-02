-- Green assertions use real student RLS, not just the helper result.
SELECT pg_temp.ok((SELECT tier = 'expert' AND public.midtrans_enrollment_authority_v2(id)->>'effective_tier' = 'complete'
  FROM public.enrollments WHERE user_id=pg_temp.id(1,14)), 'active upgrade leaves physical tier expert');
SELECT pg_temp.ok(public.midtrans_checkout_current_v2(pg_temp.id(5,6)) @> '{"payment_state":"received","material_state":"available","class_state":"needs_review"}',
  'graduated upgrade evidence valid without active class_state');
SELECT pg_temp.ok(public.midtrans_checkout_current_v2(pg_temp.id(5,8))->>'payment_state' <> 'received', 'refund fixture payment not received');
SELECT pg_temp.ok(public.midtrans_checkout_current_v2(pg_temp.id(5,10)) @> '{"payment_state":"received","material_state":"unavailable"}', 'expired fixture payment received but material unavailable');
SELECT pg_temp.ok(pg_temp.submit(u,t) = want, label)
FROM (VALUES (12,1,-1,'Paket 2 regular task blocked'), (12,3,-1,'Paket 2 final project still blocked'),
             (12,4,-1,'Paket 2 task with NULL final flag blocked'), (13,1,1,'paid Paket 3 regular task allowed'),
             (13,3,1,'paid Paket 3 final project allowed'), (14,1,1,'active upgrade regular task allowed'),
             (14,3,1,'active upgrade final project allowed'), (15,1,1,'legacy bootcamp task allowed'),
             (16,1,-1,'graduate regular task still blocked'), (19,3,-1,'upgraded graduate task still blocked'),
             (17,1,-1,'mixed user: Paket 2 batch task blocked'), (17,2,1,'mixed user: Paket 3 batch task allowed'),
             (13,2,-1,'other batch task blocked'), (11,1,-1,'role NULL cannot submit')) v(u,t,want,label);
SELECT pg_temp.ok(pg_temp.submit(13,1,12) = -1, 'cannot submit a task as a different user');
SELECT pg_temp.ok(pg_temp.portfolio(u,b) = want, label)
FROM (VALUES (12,1,-1,'Paket 2 cannot create portfolio'), (12,NULL,-1,'Paket 2 cannot use NULL batch to create portfolio'),
             (13,1,1,'paid Paket 3 creates own portfolio'), (14,1,1,'active upgrade creates portfolio'),
             (15,1,1,'legacy bootcamp creates portfolio'), (16,1,1,'Paket 3 graduate creates portfolio'),
             (18,1,1,'legacy graduate creates portfolio'), (19,1,1,'valid upgraded graduate creates portfolio'),
             (19,NULL,1,'valid upgraded graduate has any-batch right'),
             (20,1,-1,'graduated refunded upgrade cannot create portfolio'),
             (21,1,-1,'graduated upgrade with unavailable material cannot create portfolio'),
             (22,1,-1,'graduated upgrade in wrong program cannot create portfolio'),
             (17,1,-1,'mixed user: Paket 2 batch portfolio blocked'), (17,2,1,'mixed user: Paket 3 batch portfolio allowed'),
             (17,NULL,1,'mixed user: NULL batch portfolio allowed'),
             (11,NULL,-1,'role NULL cannot create portfolio'),
             (11,1,-1,'role NULL with active Paket 3 enrollment cannot create portfolio'),
             (23,1,-1,'Paket 2 graduate without upgrade cannot create portfolio'),
             (23,NULL,-1,'Paket 2 graduate without upgrade has no any-batch right'),
             (24,1,-1,'graduate with unpaid pending upgrade cannot create portfolio'), (2,NULL,1,'mentor can create own portfolio'),
             (1,NULL,1,'admin can create own portfolio')) v(u,b,want,label);
SELECT pg_temp.ok(pg_temp.portfolio(13,1,12) = -1 AND pg_temp.portfolio(2,1,12) = -1, 'portfolio INSERT still requires row owner');
SELECT pg_temp.ok(pg_temp.move_portfolio(17,17,1) = -1 AND pg_temp.move_portfolio(17,17,2) = 1,
  'mixed owner can update allowed batch but not move portfolio into Paket 2 batch');
SELECT pg_temp.ok(pg_temp.move_portfolio(12,12,NULL) = -1, 'Paket 2 cannot update existing draft');
SELECT pg_temp.ok(pg_temp.write_count(12, format('DELETE FROM public.portfolio_projects WHERE id=%L',pg_temp.id(31,12))) = 1,
  'Paket 2 keeps DELETE of owned draft');
SELECT pg_temp.ok(pg_temp.write_count(u, format('UPDATE public.portfolio_projects SET status=''validated'', validated_by=%L WHERE id=%L',pg_temp.id(1,u),pg_temp.id(31,12))) = 1,
  label || ' still validates Paket 2 portfolio') FROM (VALUES (1,'admin'),(2,'mentor')) v(u,label);
SELECT pg_temp.ok(pg_temp.write_count(u, format('UPDATE public.task_submissions SET feedback=''graded'' WHERE id=%L',pg_temp.id(32,12))) = 1,
  label || ' still grades existing Paket 2 submission') FROM (VALUES (1,'admin'),(2,'mentor')) v(u,label);
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1,17),
  format('SELECT to_jsonb(ARRAY[public.app_can_write_portfolio_v1(%L),public.app_can_write_portfolio_v1(%L),public.app_can_write_portfolio_v1(NULL)])',
  pg_temp.id(4,1),pg_temp.id(4,2))) = '[false,true,true]', 'RPC enforces specific batch and NULL means any batch');
SELECT pg_temp.ok(pg_temp.as_role('service_role', NULL, 'SELECT to_jsonb(public.app_can_write_portfolio_v1(NULL))') = 'false', 'RPC without auth.uid fails closed even as service_role');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1,11),
  format('SELECT to_jsonb(ARRAY[public.app_can_write_portfolio_v1(%L),public.app_can_write_portfolio_v1(NULL)])', pg_temp.id(4,1))) = '[false,false]',
  'RPC is false for role NULL user even with active Paket 3 enrollment');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1,24), 'SELECT to_jsonb(public.app_can_write_portfolio_v1(NULL))') = 'false' AND
  pg_temp.as_role('authenticated', pg_temp.id(1,23), 'SELECT to_jsonb(public.app_can_write_portfolio_v1(NULL))') = 'false', 'RPC false for Paket 2 graduate and unpaid-upgrade graduate');
SELECT pg_temp.ok(NOT has_function_privilege('anon','public.app_can_write_portfolio_v1(uuid)','EXECUTE'), 'anon cannot execute portfolio RPC');
SELECT pg_temp.ok(pg_temp.snapshot()->1 @> (SELECT jsonb_agg(p) FROM jsonb_array_elements(value->1) p
  WHERE p->>'tablename' IN ('task_submissions','quiz_attempts') OR p->>'cmd' IN ('SELECT','DELETE')),
  'task and quiz policies, plus portfolio SELECT and DELETE, unchanged') FROM baseline;

BEGIN;
ALTER FUNCTION public.midtrans_enrollment_authority_v2(uuid) RENAME TO offline_authority;
SELECT pg_temp.ok(pg_temp.submit(13,1) = -1, 'regular task authority error fails closed');
SELECT pg_temp.ok(pg_temp.submit(13,3) = -1, 'final task authority error fails closed');
SELECT pg_temp.ok(pg_temp.portfolio(13,1) = -1, 'active portfolio authority error fails closed');
ALTER FUNCTION public.midtrans_checkout_current_v2(uuid) RENAME TO offline_current;
SELECT pg_temp.ok(pg_temp.portfolio(19,1) = -1, 'graduated upgrade checkout error fails closed');
SELECT pg_temp.ok(pg_temp.portfolio(16,1) = 1, 'physical Paket 3 graduate independent of checkout');
ROLLBACK;
