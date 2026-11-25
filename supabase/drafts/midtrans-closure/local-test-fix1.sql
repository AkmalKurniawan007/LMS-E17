-- LOCAL DUMMY ONLY fix1 regressions for close_midtrans_invoice_v3 (I1, I4, merchant, conservative timing).
-- Soft-collects every failing case, then raises once listing all, so RED reports each finding. Runner wraps BEGIN/ROLLBACK.
DO $$ BEGIN IF current_database() !~ '^e17_midtrans_closure_[a-z0-9_]+$' THEN RAISE EXCEPTION 'fresh closure local target required'; END IF; END $$;
CREATE TEMP TABLE fix1_fail(label text);
CREATE FUNCTION pg_temp.chk(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF b IS DISTINCT FROM true THEN INSERT INTO fix1_fail VALUES(label); RAISE NOTICE 'FIX1 FAIL: %',label; ELSE RAISE NOTICE 'FIX1 PASS: %',label; END IF; END $$;

-- T1 early cancel (unexpired invoice, VA cancel observed now) -> too_early, no writes.
SELECT test.cfix(101) AS a \gset
SELECT test.cobs((:'a'::jsonb->>'invoice_id')::uuid,'cancel',clock_timestamp()) AS ao \gset
SELECT test.cclose((:'a'::jsonb->>'invoice_id')::uuid,:'ao','provider_cancelled') AS ar \gset
SELECT pg_temp.chk(test.isnot(:'ar'::jsonb,'too_early') AND test.isuntouched(:'a'::jsonb),'T1 early provider_cancelled too_early + no writes');
-- T2 early expire (unexpired invoice) -> too_early.
SELECT test.cfix(102) AS b \gset
SELECT test.cobs((:'b'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()) AS bo \gset
SELECT test.cclose((:'b'::jsonb->>'invoice_id')::uuid,:'bo','provider_expired') AS br \gset
SELECT pg_temp.chk(test.isnot(:'br'::jsonb,'too_early') AND test.isuntouched(:'b'::jsonb),'T2 early provider_expired too_early + no writes');
-- T3 stale pre-grace observation even after DB grace passed (expire/cancel/not_found observed at expiry+10m).
SELECT test.cfix(103) AS c \gset
SELECT test.cmature((:'c'::jsonb->>'invoice_id')::uuid) AS ce \gset
SELECT test.cobs((:'c'::jsonb->>'invoice_id')::uuid,'expire',:'ce'::timestamptz+interval '10 minutes') AS co \gset
SELECT test.cclose((:'c'::jsonb->>'invoice_id')::uuid,:'co','provider_expired') AS cr \gset
SELECT pg_temp.chk(test.isnot(:'cr'::jsonb,'too_early') AND test.isuntouched(:'c'::jsonb),'T3 stale pre-grace expire after DB grace too_early');
SELECT test.cfix(104) AS c2 \gset
SELECT test.cmature((:'c2'::jsonb->>'invoice_id')::uuid) AS c2e \gset
SELECT test.cobs((:'c2'::jsonb->>'invoice_id')::uuid,'cancel',:'c2e'::timestamptz+interval '14 minutes 59 seconds') AS c2o \gset
SELECT test.cclose((:'c2'::jsonb->>'invoice_id')::uuid,:'c2o','provider_cancelled') AS c2r \gset
SELECT pg_temp.chk(test.isnot(:'c2r'::jsonb,'too_early') AND test.isuntouched(:'c2'::jsonb),'T3 stale pre-grace cancel (+14:59) too_early');
-- T4 future-dated obs (recorder permits <= +1 min) past obs boundary cannot bypass DB clock.
SELECT test.cfix(105) AS d \gset
SELECT test.cexpire((:'d'::jsonb->>'invoice_id')::uuid,clock_timestamp()-interval '14 minutes 30 seconds');
SELECT test.cobs((:'d'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()+interval '50 seconds') AS d_o \gset
SELECT test.ok((SELECT (request->>'observed_at')::timestamptz>=v.expires_at+interval '15 minutes' AND clock_timestamp()<v.expires_at+interval '15 minutes' FROM public.checkout_midtrans_observations_v2 o JOIN public.payment_invoices v ON v.id=o.invoice_id WHERE o.id=:'d_o'),'T4 precondition: obs past boundary, DB clock before');
SELECT test.cclose((:'d'::jsonb->>'invoice_id')::uuid,:'d_o','provider_expired') AS dr \gset
SELECT pg_temp.chk(test.isnot(:'dr'::jsonb,'too_early') AND test.isuntouched(:'d'::jsonb),'T4 future-dated expire cannot bypass DB clock');
SELECT test.cfix(106) AS d2 \gset
SELECT test.cexpire((:'d2'::jsonb->>'invoice_id')::uuid,clock_timestamp()-interval '14 minutes 30 seconds');
SELECT test.cobs((:'d2'::jsonb->>'invoice_id')::uuid,'not_found',clock_timestamp()+interval '50 seconds') AS d2o \gset
SELECT test.cclose((:'d2'::jsonb->>'invoice_id')::uuid,:'d2o','expired_never_started') AS d2r \gset
SELECT pg_temp.chk(test.isnot(:'d2r'::jsonb,'too_early') AND test.isuntouched(:'d2'::jsonb),'T4 future-dated 404 cannot bypass DB clock');
-- T5 mismatch precedes timing: early wrong kind reports status_mismatch, not too_early.
SELECT test.cclose((:'a'::jsonb->>'invoice_id')::uuid,:'ao','provider_expired') AS er \gset
SELECT pg_temp.chk(test.isnot(:'er'::jsonb,'status_mismatch'),'T5 early wrong kind -> status_mismatch first');
-- T6 valid mature terminal statuses close (all three kinds).
SELECT test.cfix(107) AS g1 \gset
SELECT test.cmature((:'g1'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'g1'::jsonb->>'invoice_id')::uuid,'pending',clock_timestamp()-interval '5 minutes') AS g1p \gset
SELECT test.cobs((:'g1'::jsonb->>'invoice_id')::uuid,'cancel',clock_timestamp()-interval '1 minute') AS g1o \gset
SELECT pg_temp.chk(test.cclose((:'g1'::jsonb->>'invoice_id')::uuid,:'g1o','provider_cancelled')->>'outcome'='closed','T6 mature cancel closes');
SELECT test.cfix(108) AS g2 \gset
SELECT test.cmature((:'g2'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'g2'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute') AS g2o \gset
SELECT pg_temp.chk(test.cclose((:'g2'::jsonb->>'invoice_id')::uuid,:'g2o','provider_expired')->>'outcome'='closed','T6 mature expire closes');
SELECT test.cfix(109) AS g3 \gset
SELECT test.cmature((:'g3'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'g3'::jsonb->>'invoice_id')::uuid,'not_found',clock_timestamp()-interval '30 minutes') AS g3a \gset
SELECT test.cobs((:'g3'::jsonb->>'invoice_id')::uuid,'not_found',clock_timestamp()-interval '1 minute') AS g3o \gset
SELECT pg_temp.chk(test.cclose((:'g3'::jsonb->>'invoice_id')::uuid,:'g3o','expired_never_started')->>'outcome'='closed','T6 mature all-404 history closes');
-- I1 past pending then latest mature 404 -> status_mismatch, no closure/release (credit fixture).
SELECT test.cfix(110,'complete',true) AS h \gset
SELECT test.cmature((:'h'::jsonb->>'invoice_id')::uuid) AS he \gset
SELECT test.cobs((:'h'::jsonb->>'invoice_id')::uuid,'pending',:'he'::timestamptz+interval '1 minute') AS hp \gset
SELECT test.cobs((:'h'::jsonb->>'invoice_id')::uuid,'not_found',:'he'::timestamptz+interval '20 minutes') AS h404 \gset
SELECT test.cclose((:'h'::jsonb->>'invoice_id')::uuid,:'h404','expired_never_started') AS hr \gset
SELECT pg_temp.chk(test.isnot(:'hr'::jsonb,'status_mismatch') AND test.isuntouched(:'h'::jsonb),'I1 past pending then mature 404 -> status_mismatch, no closure/release');
-- I1 past other non-404 statuses (expire, cancel, deny) then mature 404.
SELECT test.cfix(111) AS h2 \gset
SELECT test.cmature((:'h2'::jsonb->>'invoice_id')::uuid) AS h2e \gset
SELECT test.cobs((:'h2'::jsonb->>'invoice_id')::uuid,'deny',:'h2e'::timestamptz+interval '2 minutes') AS h2d \gset
SELECT test.cobs((:'h2'::jsonb->>'invoice_id')::uuid,'not_found',:'h2e'::timestamptz+interval '20 minutes') AS h2o \gset
SELECT pg_temp.chk(test.isnot(test.cclose((:'h2'::jsonb->>'invoice_id')::uuid,:'h2o','expired_never_started'),'status_mismatch') AND test.isuntouched(:'h2'::jsonb),'I1 past deny then mature 404 -> status_mismatch');
-- I1 given 404 carrying a transaction_id (recorder permits) -> status_mismatch.
SELECT test.cfix(112) AS h3 \gset
SELECT test.cmature((:'h3'::jsonb->>'invoice_id')::uuid) AS h3e \gset
SELECT test.cobsx((:'h3'::jsonb->>'invoice_id')::uuid,'not_found',:'h3e'::timestamptz+interval '20 minutes','DUMMY_MALFORMED_404_TX') AS h3o \gset
SELECT pg_temp.chk(test.isnot(test.cclose((:'h3'::jsonb->>'invoice_id')::uuid,:'h3o','expired_never_started'),'status_mismatch') AND test.isuntouched(:'h3'::jsonb),'I1 given malformed 404 with tx -> status_mismatch');
-- I1 historical malformed 404 with tx, then clean mature 404 -> status_mismatch.
SELECT test.cfix(113) AS h4 \gset
SELECT test.cmature((:'h4'::jsonb->>'invoice_id')::uuid) AS h4e \gset
SELECT test.cobsx((:'h4'::jsonb->>'invoice_id')::uuid,'not_found',:'h4e'::timestamptz+interval '16 minutes','DUMMY_HIST_404_TX') AS h4a \gset
SELECT test.cobs((:'h4'::jsonb->>'invoice_id')::uuid,'not_found',:'h4e'::timestamptz+interval '20 minutes') AS h4o \gset
SELECT pg_temp.chk(test.isnot(test.cclose((:'h4'::jsonb->>'invoice_id')::uuid,:'h4o','expired_never_started'),'status_mismatch') AND test.isuntouched(:'h4'::jsonb),'I1 historical malformed 404 with tx -> status_mismatch');
-- Minor: JSON-null merchant_code observation (recorder permits) never closes.
SELECT test.cfix(114) AS m \gset
SELECT test.cmature((:'m'::jsonb->>'invoice_id')::uuid);
SELECT test.cobsx((:'m'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute','DUMMY_NULL_MERCHANT_TX',true) AS mo \gset
SELECT test.ok((SELECT request->'merchant_code'='null'::jsonb AND outcome='unpaid' FROM public.checkout_midtrans_observations_v2 WHERE id=:'mo'),'merchant precondition: stored JSON null merchant, unpaid');
SELECT pg_temp.chk(test.isnot(test.cclose((:'m'::jsonb->>'invoice_id')::uuid,:'mo','provider_expired'),'status_mismatch') AND test.isuntouched(:'m'::jsonb),'minor null merchant_code -> status_mismatch');
SELECT test.cfix(115) AS m2 \gset
SELECT test.cmature((:'m2'::jsonb->>'invoice_id')::uuid);
SELECT test.cobsx((:'m2'::jsonb->>'invoice_id')::uuid,'not_found',clock_timestamp()-interval '1 minute',NULL,true) AS m2o \gset
SELECT pg_temp.chk(test.isnot(test.cclose((:'m2'::jsonb->>'invoice_id')::uuid,:'m2o','expired_never_started'),'status_mismatch') AND test.isuntouched(:'m2'::jsonb),'minor null merchant_code 404 -> status_mismatch');
-- I4 close in one session TimeZone, replay in another: same closure_id, replayed=true; UTC Z microsecond encoding.
SELECT test.cfix(116) AS z \gset
SELECT test.cmature((:'z'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'z'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute') AS zo \gset
SET TimeZone='Asia/Jakarta';
SELECT test.cclose((:'z'::jsonb->>'invoice_id')::uuid,:'zo','provider_expired') AS z1 \gset
SET TimeZone='America/Los_Angeles';
SELECT test.cclose((:'z'::jsonb->>'invoice_id')::uuid,:'zo','provider_expired') AS z2 \gset
SET TimeZone='UTC';
SELECT test.cclose((:'z'::jsonb->>'invoice_id')::uuid,:'zo','provider_expired') AS z3 \gset
RESET TimeZone;
SELECT pg_temp.chk(:'z1'::jsonb->>'outcome'='closed' AND NOT (:'z1'::jsonb->>'replayed')::boolean,'I4 first close in Asia/Jakarta');
SELECT pg_temp.chk(:'z2'::jsonb->>'outcome'='closed' AND (:'z2'::jsonb->>'replayed')::boolean AND :'z2'::jsonb->>'closure_id'=:'z1'::jsonb->>'closure_id','I4 replay in America/Los_Angeles same closure_id replayed');
SELECT pg_temp.chk(:'z3'::jsonb->>'outcome'='closed' AND (:'z3'::jsonb->>'replayed')::boolean AND :'z3'::jsonb->>'closure_id'=:'z1'::jsonb->>'closure_id','I4 replay in UTC same closure_id replayed');
SELECT pg_temp.chk((SELECT c.request->>'invoice_expires_at' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$' AND (c.request->>'invoice_expires_at')::timestamptz=v.expires_at FROM public.checkout_midtrans_closures_v2 c JOIN public.payment_invoices v ON v.id=c.invoice_id WHERE c.invoice_id=(:'z'::jsonb->>'invoice_id')::uuid),'I4 stored invoice_expires_at UTC ISO microseconds Z, exact instant');
SELECT pg_temp.chk((SELECT count(*)=1 FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=(:'z'::jsonb->>'invoice_id')::uuid),'I4 single closure row');
-- Replay is exempt from timing: closure made mature remains replayable (identical request) - covered by I4/K1.
DO $$ DECLARE n int; l text; BEGIN SELECT count(*),string_agg(label,' | ') INTO n,l FROM fix1_fail; IF n>0 THEN RAISE EXCEPTION 'FIX1 FAILURES (%): %',n,l; END IF; END $$;
SELECT 'CLOSURE_FIX1_TEST_OK';
