-- UNAPPLIED Task 1 only. Run after strict preflight, same owner transaction.
-- No settlement, grants, activation approvals, or provider operations here.
ALTER TABLE public.checkout_gateway_accounts DROP CONSTRAINT checkout_gateway_accounts_provider_check;
ALTER TABLE public.checkout_gateway_accounts ADD CONSTRAINT checkout_gateway_accounts_provider_check CHECK (provider IN ('duitku','midtrans'));
ALTER TABLE public.checkout_gateway_accounts ADD CONSTRAINT midtrans_account_sandbox_v2 CHECK (provider <> 'midtrans' OR (environment='sandbox' AND allowed_channels <@ ARRAY['SNAP']::text[]));
ALTER TABLE public.checkout_intents DROP CONSTRAINT checkout_intents_payment_method_check;
ALTER TABLE public.checkout_intents ADD CONSTRAINT checkout_intents_payment_method_check CHECK (payment_method IN ('duitku','manual_transfer','midtrans'));
ALTER TABLE public.payment_invoices DROP CONSTRAINT payment_invoices_contract_version_check;
ALTER TABLE public.payment_invoices ADD CONSTRAINT payment_invoices_contract_version_check CHECK (contract_version IN (1,2));
ALTER TABLE public.payment_invoices ADD CONSTRAINT midtrans_invoice_identity_v2 CHECK ((contract_version=2 AND payment_method='midtrans' AND environment='sandbox' AND channel_code='SNAP') OR (contract_version=1 AND payment_method<>'midtrans'));

-- Operator records are private and inert by default. Not a Task 1 approval.
CREATE TABLE public.checkout_midtrans_activation_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
 gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id),
 merchant_code text NOT NULL,
 environment text NOT NULL CHECK(environment='sandbox'),
 checkout_mode text NOT NULL CHECK(checkout_mode='SNAP'),
 config_identity text NOT NULL CHECK(length(btrim(config_identity)) BETWEEN 8 AND 200),
 enabled boolean NOT NULL DEFAULT false,
 operator_evidence text NOT NULL CHECK(length(btrim(operator_evidence))>0),
 engine_evidence text NOT NULL CHECK(length(btrim(engine_evidence))>0),
 browser_evidence text NOT NULL CHECK(length(btrim(browser_evidence))>0),
 provider_evidence text NOT NULL CHECK(length(btrim(provider_evidence))>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approval_expires_at timestamptz NOT NULL CHECK(isfinite(approval_expires_at)),
 CHECK(approval_expires_at>created_at)
);
-- Immutable paid financial node. Task 2 alone will mint verified nodes atomically
-- with settlement. Ancestral financial invalidation is append-only, not rewritten.
CREATE TABLE public.checkout_package_evidence_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
 user_id uuid NOT NULL REFERENCES public.users(id),
 program_id uuid NOT NULL REFERENCES public.marketing_programs(id),
 order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id),
 settlement_id uuid NOT NULL UNIQUE REFERENCES public.checkout_settlement_events(id),
 grant_id uuid NOT NULL UNIQUE REFERENCES public.checkout_bundle_grants(id),
 tier_type text NOT NULL CHECK(tier_type IN ('expert','complete')),
 gross_value bigint NOT NULL CHECK(gross_value BETWEEN 1 AND 9007199254740991),
 net_paid bigint NOT NULL CHECK(net_paid BETWEEN 1 AND 9007199254740991),
 carried_credit bigint NOT NULL CHECK(carried_credit BETWEEN 0 AND 9007199254740991),
 parent_id uuid REFERENCES public.checkout_package_evidence_v2(id),
 chain_hash text NOT NULL CHECK(chain_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(gross_value=net_paid+carried_credit),
 CHECK((parent_id IS NULL)=(carried_credit=0))
);
CREATE TABLE public.checkout_package_invalidations_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
 evidence_id uuid NOT NULL REFERENCES public.checkout_package_evidence_v2(id),
 reason text NOT NULL CHECK(length(btrim(reason))>0),
 audit_reference text NOT NULL CHECK(length(btrim(audit_reference))>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Current rights are independent from ancestral financial provenance. Append-only
-- lifecycle entries permit normal supersession/expiry without erasing paid basis.
CREATE TABLE public.checkout_package_lifecycle_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
 evidence_id uuid NOT NULL REFERENCES public.checkout_package_evidence_v2(id),
 state text NOT NULL CHECK(state IN ('active','expired','superseded','revoked')),
 expires_at timestamptz,
 audit_reference text NOT NULL CHECK(length(btrim(audit_reference))>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(evidence_id,created_at)
);
CREATE TABLE public.checkout_pricing_v2 (
 order_id uuid PRIMARY KEY REFERENCES public.checkout_orders(id),
 activation_id uuid NOT NULL REFERENCES public.checkout_midtrans_activation_v2(id),
 config_identity text NOT NULL,
 quote jsonb NOT NULL CHECK(jsonb_typeof(quote)='object'),
 quote_hash text NOT NULL CHECK(quote_hash ~ '^[a-f0-9]{64}$'),
 source_evidence_id uuid REFERENCES public.checkout_package_evidence_v2(id),
 scope_hash text NOT NULL CHECK(scope_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_credit_reservations_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
 source_evidence_id uuid NOT NULL REFERENCES public.checkout_package_evidence_v2(id),
 order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Releases/consumption are future immutable receipts. No mutable reservation flag.
CREATE TABLE public.checkout_credit_release_v2 (
 reservation_id uuid PRIMARY KEY REFERENCES public.checkout_credit_reservations_v2(id),
 reason text NOT NULL CHECK(reason IN ('before_attempt','whole_snap_closed')),
 closure_id uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((reason='before_attempt')=(closure_id IS NULL))
);
CREATE TABLE public.checkout_credit_consumption_v2 (
 reservation_id uuid PRIMARY KEY REFERENCES public.checkout_credit_reservations_v2(id),
 settlement_id uuid NOT NULL UNIQUE REFERENCES public.checkout_settlement_events(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION public.guard_midtrans_immutable_v2() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Immutable Midtrans v2 evidence'; END $$;
REVOKE ALL ON FUNCTION public.guard_midtrans_immutable_v2() FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['checkout_midtrans_activation_v2','checkout_package_evidence_v2','checkout_package_invalidations_v2','checkout_package_lifecycle_v2','checkout_pricing_v2','checkout_credit_reservations_v2','checkout_credit_release_v2','checkout_credit_consumption_v2'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',n);
 EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',n);
 EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',n);
 EXECUTE format('CREATE TRIGGER immutable_v2 BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2()',n);
 END LOOP;
END $$;
