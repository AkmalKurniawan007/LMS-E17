-- Stops future Core sweeps. Does not undo any payments or closures already reconciled.
BEGIN;
DROP FUNCTION public.list_midtrans_core_reconcile_candidates_v3(uuid, text, text);
NOTIFY pgrst, 'reload schema';
COMMIT;
