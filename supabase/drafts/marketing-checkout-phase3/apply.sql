-- OPERATOR-ONLY prospective source. NOT executed/authorized in this task.
-- The session project GUC is an advisory operator assertion, NOT server identity
-- attestation. Operator must separately verify the actual connection and all
-- isolated/effective-role/concurrency/restore/browser/provider approvals.
-- Presence plus effective ACL/owner/search_path/trigger checks are postconditions,
-- not a substitute for behavioral SQL acceptance. No automatic migrations use it.
\set ON_ERROR_STOP on
\if :{?checkout_task2_operator_authorized}
\else
  \echo 'REFUSED: explicit operator authorization variable required'
  \quit 3
\endif
\if :checkout_task2_operator_authorized
\else
  \quit 3
\endif
BEGIN;
DO $$ BEGIN
 IF CURRENT_USER IS DISTINCT FROM 'postgres' OR
   current_setting('app.target_project_ref',true) IS DISTINCT FROM 'qkvjkcakxwiwmevgrgku'
 THEN RAISE EXCEPTION 'Owner and separately verified target assertion required'; END IF;
END $$;
-- Maintenance fence: source application cannot race ordinary writes to legacy
-- users/orders while the metadata guard and new constraints are installed.
LOCK TABLE public.users,public.checkout_orders,public.video_access,public.enrollments IN SHARE ROW EXCLUSIVE MODE;
\ir 03_preflight.sql
\ir 04_foundation.sql
\ir 05_canonical_rpc.sql
-- Postconditions include course_modules/payment_invoices and exact
-- settle_duitku_invoice_v1 plus all other new function signatures/permissions.
\ir 07_postconditions.sql
COMMIT;
