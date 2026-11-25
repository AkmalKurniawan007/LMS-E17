-- OPERATOR-ONLY prospective source. NOT executed/authorized in this task.
-- The session project GUC is an advisory operator assertion, NOT server identity
-- attestation. Operator must separately verify the actual connection and all
-- isolated/effective-role/concurrency/restore/browser/provider approvals.
-- Composes full original Task 2 preflight/foundation/RPC/postconditions plus new
-- Task 3 definitions/postconditions under one explicit operator-authorized transaction.
\set ON_ERROR_STOP on
\if :{?checkout_task3_operator_authorized}
\else
  \echo 'REFUSED: explicit operator authorization variable required'
  \quit 3
\endif
\if :checkout_task3_operator_authorized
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
\ir ../marketing-checkout-phase3/03_preflight.sql
\ir ../marketing-checkout-phase3/04_foundation.sql
\ir ../marketing-checkout-phase3/05_canonical_rpc.sql
\ir ../marketing-checkout-phase3/07_postconditions.sql
\ir 01_application_contract.sql
\ir 02_postconditions.sql
COMMIT;
