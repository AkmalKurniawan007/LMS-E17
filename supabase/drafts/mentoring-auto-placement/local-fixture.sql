\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'mentoring_auto_synthetic' OR current_setting('listen_addresses') <> '' THEN
    RAISE EXCEPTION 'REFUSED: fixture requires its socket-only disposable database';
  END IF;
END
$$;
SET TIME ZONE 'UTC';
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
CREATE EXTENSION dblink;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth, extensions TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
-- Enum values: repo midtrans-gateway local-fixture.sql (dump of the baseline schema).
CREATE TYPE public.user_role AS ENUM ('admin','mentor','siswa');
CREATE TYPE public.enrollment_status AS ENUM ('aktif','lulus','tidak lulus','mengundurkan diri','tidak_lulus','mengundurkan_diri','nonaktif');
CREATE TYPE public.session_format AS ENUM ('online','offline');
-- Parents of foreign keys that are outside the captured set: id-only stand-ins.
CREATE TABLE public.marketing_leads (id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4());
CREATE TABLE public.course_modules (id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4());
CREATE TABLE public.checkout_gateway_accounts (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), provider text NOT NULL, merchant_code text NOT NULL, environment text NOT NULL,
 is_active boolean NOT NULL DEFAULT false, allowed_channels text[] NOT NULL DEFAULT ARRAY[]::text[],
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (provider, merchant_code, environment));

CREATE TABLE public.users (
  "id" uuid NOT NULL,
  "email" character varying NOT NULL,
  "full_name" character varying NOT NULL,
  "role" user_role,
  "avatar_url" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "username" text,
  "tagline" text,
  "bio" text,
  "portfolio_status" boolean DEFAULT true,
  "phone" text,
  "domicile" text,
  "birth_date" date,
  "institution" text
);
CREATE TABLE public.programs (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "name" character varying NOT NULL,
  "description" text,
  "is_active" boolean DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE public.batches (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "program_id" uuid,
  "name" character varying NOT NULL,
  "start_date" date,
  "end_date" date,
  "timezone" character varying DEFAULT 'WIB'::character varying,
  "quiz_weight" numeric DEFAULT 50.00,
  "task_weight" numeric DEFAULT 50.00,
  "created_at" timestamp with time zone DEFAULT now(),
  "status" character varying NOT NULL DEFAULT 'akan_datang'::character varying,
  "certificate_template_url" text
);
CREATE TABLE public.sessions (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "batch_id" uuid,
  "order_number" integer NOT NULL,
  "title" character varying NOT NULL,
  "description" text,
  "format" session_format NOT NULL,
  "scheduled_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now(),
  "session_type" character varying(50) DEFAULT 'offline'::character varying,
  "meeting_link" text,
  "meeting_link_status" character varying(50) DEFAULT 'pending'::character varying,
  "meeting_link_provider" character varying(50) DEFAULT 'admin'::character varying,
  "status" text DEFAULT 'not_started'::text,
  "start_time" time without time zone,
  "end_time" time without time zone,
  "started_at" timestamp with time zone,
  "ended_at" timestamp with time zone
);
CREATE TABLE public.batch_mentors (
  "batch_id" uuid NOT NULL,
  "mentor_id" uuid NOT NULL
);
CREATE TABLE public.marketing_programs (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "short_name" text NOT NULL,
  "description" text,
  "sessions_count" integer NOT NULL DEFAULT 0,
  "modules_count" integer NOT NULL DEFAULT 0,
  "rating" numeric(3,1) NOT NULL DEFAULT 5.0,
  "students_count" integer NOT NULL DEFAULT 0,
  "thumbnail_text" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "is_flagship" boolean NOT NULL DEFAULT false,
  "lms_program_id" uuid
);
CREATE TABLE public.checkout_intents (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "user_id" uuid NOT NULL,
  "program_id" uuid NOT NULL,
  "order_kind" text NOT NULL,
  "tier_type" text NOT NULL,
  "item_module_ids" uuid[],
  "idempotency_key" text NOT NULL,
  "expected_order_id" uuid NOT NULL,
  "gateway_account_id" uuid NOT NULL,
  "merchant_code" text NOT NULL,
  "environment" text NOT NULL,
  "payment_method" text NOT NULL,
  "channel_code" text NOT NULL,
  "allowed_channels_snapshot" text[] NOT NULL DEFAULT ARRAY[]::text[],
  "scope_hash" text NOT NULL,
  "amount" bigint NOT NULL,
  "currency" text NOT NULL DEFAULT 'IDR'::text,
  "status" text NOT NULL DEFAULT 'created'::text,
  "active_basket_key" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_orders (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "user_id" uuid,
  "program_id" text NOT NULL,
  "program_name" text NOT NULL,
  "tier_type" text NOT NULL,
  "tier_label" text NOT NULL,
  "amount" numeric NOT NULL,
  "payment_method" text NOT NULL DEFAULT 'transfer'::text,
  "status" text NOT NULL DEFAULT 'pending'::text,
  "notes" text,
  "admin_notes" text,
  "confirmed_by" uuid,
  "confirmed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  "lead_id" uuid,
  "payment_proof_url" text,
  "rejected_reason" text,
  "access_granted" boolean DEFAULT false,
  "access_granted_at" timestamp with time zone,
  "order_kind" text,
  "scope_hash" text,
  "intent_id" uuid
);
CREATE TABLE public.enrollments (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "user_id" uuid,
  "batch_id" uuid,
  "status" enrollment_status DEFAULT 'aktif'::enrollment_status,
  "status_reason" text,
  "final_grade" numeric,
  "attendance_percentage" numeric,
  "created_at" timestamp with time zone DEFAULT now(),
  "enrollment_source" text NOT NULL DEFAULT 'manual_admin'::text,
  "checkout_order_id" uuid,
  "tier" text NOT NULL DEFAULT 'bootcamp'::text
);
CREATE TABLE public.payment_invoices (
  "contract_version" integer NOT NULL DEFAULT 1,
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "order_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "program_id" uuid NOT NULL,
  "merchant_order_id" text NOT NULL,
  "merchant_code" text NOT NULL,
  "environment" text NOT NULL,
  "currency" text NOT NULL DEFAULT 'IDR'::text,
  "amount" bigint NOT NULL,
  "provider_reference" text,
  "channel_code" text NOT NULL,
  "scope_hash" text NOT NULL,
  "order_kind" text NOT NULL,
  "tier_type" text NOT NULL,
  "payment_method" text NOT NULL DEFAULT 'duitku'::text,
  "status" text NOT NULL DEFAULT 'prepared'::text,
  "payment_url" text,
  "va_number" text,
  "qr_string" text,
  "attempt_count" integer NOT NULL DEFAULT 1,
  "gateway_account_id" uuid NOT NULL,
  "settlement_event_id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "outbox_event_id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "fulfillment_status" text NOT NULL DEFAULT 'pending'::text,
  "review_reason" text,
  "payment_recorded" boolean NOT NULL DEFAULT false,
  "payment_recorded_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  "paid_at" timestamp with time zone,
  "expires_at" timestamp with time zone
);
CREATE TABLE public.checkout_order_items (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "order_id" uuid NOT NULL,
  "module_id" uuid NOT NULL,
  "program_id" uuid NOT NULL,
  "title" text NOT NULL,
  "price_idr" bigint NOT NULL,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_bundle_placements_v2 (
  "id" uuid NOT NULL DEFAULT extensions.uuid_generate_v4(),
  "order_id" uuid NOT NULL,
  "batch_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "admin_id" uuid NOT NULL,
  "scope_hash" text NOT NULL,
  "tier_type" text NOT NULL,
  "original_order_id" uuid,
  "enrollment_source" text NOT NULL,
  "basis_tier" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.users ADD CONSTRAINT "users_pkey" PRIMARY KEY (id);
ALTER TABLE public.users ADD CONSTRAINT "users_email_key" UNIQUE (email);
ALTER TABLE public.users ADD CONSTRAINT "users_username_key" UNIQUE (username);
ALTER TABLE public.programs ADD CONSTRAINT "programs_pkey" PRIMARY KEY (id);
ALTER TABLE public.batches ADD CONSTRAINT "batches_pkey" PRIMARY KEY (id);
ALTER TABLE public.sessions ADD CONSTRAINT "sessions_pkey" PRIMARY KEY (id);
ALTER TABLE public.batch_mentors ADD CONSTRAINT "batch_mentors_pkey" PRIMARY KEY (batch_id, mentor_id);
ALTER TABLE public.marketing_programs ADD CONSTRAINT "marketing_programs_pkey" PRIMARY KEY (id);
ALTER TABLE public.marketing_programs ADD CONSTRAINT "marketing_programs_slug_key" UNIQUE (slug);
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_pkey" PRIMARY KEY (id);
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_expected_order_id_key" UNIQUE (expected_order_id);
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_user_idempotency_unique" UNIQUE (user_id, idempotency_key);
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_pkey" PRIMARY KEY (id);
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_intent_id_key" UNIQUE (intent_id);
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_pkey" PRIMARY KEY (id);
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_user_batch_unique" UNIQUE (user_id, batch_id);
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_pkey" PRIMARY KEY (id);
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_order_unique" UNIQUE (order_id);
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_outbox_event_id_key" UNIQUE (outbox_event_id);
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_merchant_order_id_key" UNIQUE (merchant_order_id);
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_settlement_event_id_key" UNIQUE (settlement_event_id);
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_pkey" PRIMARY KEY (id);
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_order_module_unique" UNIQUE (order_id, module_id);
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_pkey" PRIMARY KEY (id);
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_order_id_key" UNIQUE (order_id);
ALTER TABLE public.batches ADD CONSTRAINT "batches_program_id_fkey" FOREIGN KEY (program_id) REFERENCES programs(id);
ALTER TABLE public.sessions ADD CONSTRAINT "sessions_batch_id_fkey" FOREIGN KEY (batch_id) REFERENCES batches(id);
ALTER TABLE public.sessions ADD CONSTRAINT "sessions_order_number_check" CHECK (((order_number >= 1) AND (order_number <= 10)));
ALTER TABLE public.batch_mentors ADD CONSTRAINT "batch_mentors_batch_id_fkey" FOREIGN KEY (batch_id) REFERENCES batches(id);
ALTER TABLE public.batch_mentors ADD CONSTRAINT "batch_mentors_mentor_id_fkey" FOREIGN KEY (mentor_id) REFERENCES users(id);
ALTER TABLE public.marketing_programs ADD CONSTRAINT "marketing_programs_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES users(id);
ALTER TABLE public.marketing_programs ADD CONSTRAINT "marketing_programs_lms_program_id_fkey" FOREIGN KEY (lms_program_id) REFERENCES programs(id);
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_amount_check" CHECK (((amount > 0) AND (amount <= '9007199254740991'::bigint)));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_status_check" CHECK ((status = ANY (ARRAY['created'::text, 'invoice_prepared'::text, 'completed'::text, 'cancelled'::text, 'expired'::text])));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_currency_check" CHECK ((currency = 'IDR'::text));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_kind_tier_check" CHECK ((((order_kind = 'modular'::text) AND (tier_type = 'junior'::text)) OR ((order_kind = 'bundle'::text) AND (tier_type = ANY (ARRAY['expert'::text, 'complete'::text])))));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_tier_type_check" CHECK ((tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text])));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_order_kind_check" CHECK ((order_kind = ANY (ARRAY['modular'::text, 'bundle'::text])));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_scope_hash_check" CHECK ((scope_hash ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_environment_check" CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "fk_checkout_intents_expected_order" FOREIGN KEY (expected_order_id) REFERENCES checkout_orders(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_channel_code_check" CHECK ((length(TRIM(BOTH FROM channel_code)) > 0));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_merchant_code_check" CHECK ((length(TRIM(BOTH FROM merchant_code)) > 0));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_payment_method_check" CHECK ((payment_method = ANY (ARRAY['duitku'::text, 'manual_transfer'::text, 'midtrans'::text])));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_idempotency_key_check" CHECK (((length(TRIM(BOTH FROM idempotency_key)) >= 16) AND (length(idempotency_key) <= 128)));
ALTER TABLE public.checkout_intents ADD CONSTRAINT "checkout_intents_gateway_account_id_fkey" FOREIGN KEY (gateway_account_id) REFERENCES checkout_gateway_accounts(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_lead_id_fkey" FOREIGN KEY (lead_id) REFERENCES marketing_leads(id) ON DELETE SET NULL;
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_intent_id_fkey" FOREIGN KEY (intent_id) REFERENCES checkout_intents(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_order_kind_check" CHECK (((order_kind IS NULL) OR (order_kind = ANY (ARRAY['modular'::text, 'bundle'::text]))));
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_scope_hash_check" CHECK (((scope_hash IS NULL) OR (scope_hash ~ '^[0-9a-f]{64}$'::text)));
ALTER TABLE public.checkout_orders ADD CONSTRAINT "checkout_orders_confirmed_by_fkey" FOREIGN KEY (confirmed_by) REFERENCES users(id);
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_tier_check" CHECK ((tier = ANY (ARRAY['expert'::text, 'complete'::text, 'bootcamp'::text])));
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_batch_id_fkey" FOREIGN KEY (batch_id) REFERENCES batches(id);
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_checkout_order_id_fkey" FOREIGN KEY (checkout_order_id) REFERENCES checkout_orders(id) ON DELETE SET NULL;
ALTER TABLE public.enrollments ADD CONSTRAINT "enrollments_enrollment_source_check" CHECK ((enrollment_source = ANY (ARRAY['manual_admin'::text, 'web_checkout'::text, 'bulk_import'::text, 'marketing'::text])));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "midtrans_invoice_identity_v3" CHECK ((((contract_version = 1) AND (payment_method <> 'midtrans'::text)) OR ((payment_method = 'midtrans'::text) AND (environment = 'sandbox'::text) AND (((contract_version = 2) AND (channel_code = 'SNAP'::text)) OR ((contract_version = 3) AND (channel_code = ANY (ARRAY['qris'::text, 'bni_va'::text, 'gopay'::text])))))));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_amount_check" CHECK (((amount > 0) AND (amount <= '9007199254740991'::bigint)));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_status_check" CHECK ((status = ANY (ARRAY['prepared'::text, 'pending'::text, 'unknown'::text, 'paid'::text, 'failed'::text, 'expired'::text, 'cancelled'::text, 'needs_review'::text])));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_currency_check" CHECK ((currency = 'IDR'::text));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_kind_tier_check" CHECK ((((order_kind = 'modular'::text) AND (tier_type = 'junior'::text)) OR ((order_kind = 'bundle'::text) AND (tier_type = ANY (ARRAY['expert'::text, 'complete'::text])))));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_tier_type_check" CHECK ((tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text])));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_order_kind_check" CHECK ((order_kind = ANY (ARRAY['modular'::text, 'bundle'::text])));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_scope_hash_check" CHECK ((scope_hash ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_environment_check" CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_channel_code_check" CHECK ((length(TRIM(BOTH FROM channel_code)) > 0));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_attempt_count_check" CHECK ((attempt_count = 1));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_merchant_code_check" CHECK ((length(TRIM(BOTH FROM merchant_code)) > 0));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_recorded_consistency" CHECK (((payment_recorded AND (status = 'paid'::text) AND (payment_recorded_at IS NOT NULL) AND (fulfillment_status = ANY (ARRAY['fulfilled'::text, 'needs_review'::text])) AND ((fulfillment_status = 'needs_review'::text) = (review_reason IS NOT NULL))) OR ((NOT payment_recorded) AND (status <> 'paid'::text) AND (payment_recorded_at IS NULL) AND (fulfillment_status = 'pending'::text))));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_gateway_account_id_fkey" FOREIGN KEY (gateway_account_id) REFERENCES checkout_gateway_accounts(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_merchant_order_id_check" CHECK (((length(TRIM(BOTH FROM merchant_order_id)) > 0) AND (length(merchant_order_id) <= 50) AND (merchant_order_id = TRIM(BOTH FROM merchant_order_id))));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_fulfillment_status_check" CHECK ((fulfillment_status = ANY (ARRAY['pending'::text, 'fulfilled'::text, 'needs_review'::text])));
ALTER TABLE public.payment_invoices ADD CONSTRAINT "payment_invoices_provider_reference_check" CHECK (((provider_reference IS NULL) OR ((length(TRIM(BOTH FROM provider_reference)) > 0) AND (provider_reference = TRIM(BOTH FROM provider_reference)))));
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_title_check" CHECK ((length(TRIM(BOTH FROM title)) > 0));
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_module_id_fkey" FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_price_idr_check" CHECK (((price_idr >= 0) AND (price_idr <= '9007199254740991'::bigint)));
ALTER TABLE public.checkout_order_items ADD CONSTRAINT "checkout_order_items_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_admin_id_fkey" FOREIGN KEY (admin_id) REFERENCES users(id);
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_batch_id_fkey" FOREIGN KEY (batch_id) REFERENCES batches(id);
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id);
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_tier_type_check" CHECK ((tier_type = ANY (ARRAY['expert'::text, 'complete'::text])));
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_basis_tier_check" CHECK ((basis_tier = ANY (ARRAY['expert'::text, 'complete'::text, 'bootcamp'::text])));
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT "checkout_bundle_placements_v2_original_order_id_fkey" FOREIGN KEY (original_order_id) REFERENCES checkout_orders(id);
CREATE TABLE public.checkout_settlement_events (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), invoice_id uuid NOT NULL UNIQUE REFERENCES public.payment_invoices(id), order_id uuid NOT NULL REFERENCES public.checkout_orders(id),
 user_id uuid NOT NULL REFERENCES public.users(id), program_id uuid NOT NULL REFERENCES public.marketing_programs(id), merchant_order_id text NOT NULL, reference text NOT NULL,
 amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991), currency text NOT NULL DEFAULT 'IDR', merchant_code text NOT NULL, environment text NOT NULL,
 scope_hash text NOT NULL, order_kind text NOT NULL, tier_type text NOT NULL, fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled','needs_review')),
 grants_complete boolean NOT NULL, replayed boolean NOT NULL DEFAULT false, settled_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.checkout_bundle_grants (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id), user_id uuid NOT NULL REFERENCES public.users(id),
 program_id uuid NOT NULL REFERENCES public.marketing_programs(id), tier_type text NOT NULL CHECK (tier_type IN ('expert','complete')), video_access_id uuid, enrollment_id uuid,
 fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled','needs_review')), review_reason text, granted_at timestamptz NOT NULL DEFAULT clock_timestamp());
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
CREATE TABLE public.checkout_midtrans_results_v2 (
 invoice_id uuid PRIMARY KEY REFERENCES public.payment_invoices(id), request jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_midtrans_observations_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), invoice_id uuid NOT NULL REFERENCES public.payment_invoices(id),
 request jsonb NOT NULL, outcome text NOT NULL CHECK(outcome IN ('unpaid','paid_candidate','needs_review')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(invoice_id,request)
);
CREATE TABLE public.checkout_bundle_materials_v2 (
 order_id uuid PRIMARY KEY REFERENCES public.checkout_orders(id), grant_id uuid NOT NULL UNIQUE REFERENCES public.checkout_bundle_grants(id),
 settlement_id uuid NOT NULL UNIQUE REFERENCES public.checkout_settlement_events(id), user_id uuid NOT NULL REFERENCES public.users(id),
 program_id uuid NOT NULL REFERENCES public.marketing_programs(id), tier_type text NOT NULL CHECK(tier_type IN ('expert','complete')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_late_payment_events_v2 (
 invoice_id uuid PRIMARY KEY REFERENCES public.payment_invoices(id), observation_id uuid NOT NULL REFERENCES public.checkout_midtrans_observations_v2(id),
 receipt jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_midtrans_closures_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), invoice_id uuid NOT NULL UNIQUE REFERENCES public.payment_invoices(id),
 observation_id uuid NOT NULL REFERENCES public.checkout_midtrans_observations_v2(id), request jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.users TO anon;
GRANT ALL ON TABLE public.users TO authenticated;
GRANT ALL ON TABLE public.users TO service_role;
REVOKE ALL ON TABLE public.programs FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.programs TO anon;
GRANT ALL ON TABLE public.programs TO authenticated;
GRANT ALL ON TABLE public.programs TO service_role;
REVOKE ALL ON TABLE public.batches FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.batches TO anon;
GRANT ALL ON TABLE public.batches TO authenticated;
GRANT ALL ON TABLE public.batches TO service_role;
REVOKE ALL ON TABLE public.sessions FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.sessions TO anon;
GRANT ALL ON TABLE public.sessions TO authenticated;
GRANT ALL ON TABLE public.sessions TO service_role;
REVOKE ALL ON TABLE public.batch_mentors FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.batch_mentors TO anon;
GRANT ALL ON TABLE public.batch_mentors TO authenticated;
GRANT ALL ON TABLE public.batch_mentors TO service_role;
REVOKE ALL ON TABLE public.marketing_programs FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.marketing_programs TO anon;
GRANT ALL ON TABLE public.marketing_programs TO authenticated;
GRANT ALL ON TABLE public.marketing_programs TO service_role;
REVOKE ALL ON TABLE public.checkout_intents FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.checkout_intents TO service_role;
GRANT SELECT ON TABLE public.checkout_intents TO authenticated;
REVOKE ALL ON TABLE public.checkout_orders FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.checkout_orders TO anon;
GRANT ALL ON TABLE public.checkout_orders TO authenticated;
GRANT ALL ON TABLE public.checkout_orders TO service_role;
REVOKE ALL ON TABLE public.enrollments FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.enrollments TO anon;
GRANT ALL ON TABLE public.enrollments TO authenticated;
GRANT ALL ON TABLE public.enrollments TO service_role;
REVOKE ALL ON TABLE public.payment_invoices FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.payment_invoices TO service_role;
GRANT SELECT ON TABLE public.payment_invoices TO authenticated;
REVOKE ALL ON TABLE public.checkout_order_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.checkout_order_items TO service_role;
GRANT SELECT ON TABLE public.checkout_order_items TO authenticated;
REVOKE ALL ON TABLE public.checkout_bundle_placements_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_midtrans_activation_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_package_evidence_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_package_invalidations_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_package_lifecycle_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_pricing_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_credit_reservations_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_credit_release_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_credit_consumption_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_midtrans_results_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_midtrans_observations_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_bundle_materials_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_late_payment_events_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_midtrans_closures_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_settlement_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_bundle_grants FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_gateway_accounts FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.marketing_leads FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.course_modules FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.marketing_leads, public.course_modules TO anon, authenticated, service_role;
ALTER TABLE public.checkout_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_intents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payment_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_bundle_placements_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_bundle_placements_v2 FORCE ROW LEVEL SECURITY;
CREATE FUNCTION public.guard_midtrans_immutable_v2() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Immutable Midtrans v2 evidence'; END $$;
REVOKE ALL ON FUNCTION public.guard_midtrans_immutable_v2() FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['checkout_bundle_placements_v2','checkout_package_evidence_v2','checkout_package_invalidations_v2','checkout_package_lifecycle_v2','checkout_pricing_v2'] LOOP
  EXECUTE format('CREATE TRIGGER immutable_v2 BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2()',n);
 END LOOP;
END $$;
-- Exercise explicit ACLs even on an installation with Supabase-style default grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated, anon, service_role;
-- Minimal stand-ins so assert_midtrans_core_scope_v3 compiles (its %ROWTYPE needs the table). The Core (v3) path is NOT exercised here.
CREATE TABLE public.checkout_midtrans_core_approval_v3 (id uuid PRIMARY KEY, gateway_account_id uuid, channel_code text, config_identity text);
CREATE TABLE public.checkout_midtrans_core_intent_v3 (intent_id uuid PRIMARY KEY, quote jsonb, approval_id uuid);
REVOKE ALL ON TABLE public.checkout_midtrans_core_approval_v3, public.checkout_midtrans_core_intent_v3 FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.app_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
$function$;
CREATE OR REPLACE FUNCTION public.lock_checkout_buyer_v1(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM 1 FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checkout buyer unavailable'; END IF;
END;
$function$;
CREATE OR REPLACE FUNCTION public.assert_midtrans_scope_v2(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE; p public.checkout_pricing_v2%ROWTYPE; q jsonb; items jsonb; h text;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order;
 SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id;
 SELECT * INTO STRICT p FROM public.checkout_pricing_v2 WHERE order_id=o.id;
 q:=p.quote;
 IF q->>'quote_hash' IS DISTINCT FROM p.quote_hash OR encode(extensions.digest((q-'quote_hash')::text,'sha256'),'hex')<>p.quote_hash OR i.expected_order_id<>o.id OR i.user_id<>o.user_id OR i.user_id::text<>q->>'user_id' OR i.program_id::text<>o.program_id OR i.program_id::text<>q->>'program_id' OR i.order_kind<>o.order_kind OR i.order_kind<>q->>'order_kind' OR i.tier_type<>o.tier_type OR i.tier_type<>q->>'tier_type' OR o.program_name<>q->>'program_name' OR o.tier_label<>q->>'tier_label' OR o.amount<>i.amount OR i.amount<>(q->>'amount')::bigint OR i.currency<>'IDR' OR i.payment_method<>'midtrans' OR o.payment_method<>'midtrans' OR i.environment<>'sandbox' OR i.channel_code<>'SNAP' OR i.allowed_channels_snapshot IS DISTINCT FROM ARRAY['SNAP']::text[] OR to_jsonb(i.item_module_ids) IS DISTINCT FROM q->'module_ids' OR p.source_evidence_id IS DISTINCT FROM (q#>>'{source,source_evidence_id}')::uuid THEN RAISE EXCEPTION 'Contradictory Midtrans scope'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_gateway_accounts a WHERE a.id=i.gateway_account_id AND a.provider='midtrans' AND a.environment=i.environment AND a.merchant_code=i.merchant_code) THEN RAISE EXCEPTION 'Midtrans account binding mismatch'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('module_id',module_id,'program_id',program_id,'title',title,'price_idr',price_idr,'sort_order',sort_order) ORDER BY module_id),'[]') INTO items FROM public.checkout_order_items WHERE order_id=o.id;
 IF items IS DISTINCT FROM q->'items' THEN RAISE EXCEPTION 'Immutable item scope mismatch'; END IF;
 h:=encode(extensions.digest(jsonb_build_object('quote',q,'gateway_account_id',i.gateway_account_id,'merchant_code',i.merchant_code,'environment',i.environment,'channel','SNAP','config_identity',p.config_identity,'activation_id',p.activation_id)::text,'sha256'),'hex');
 IF h IS DISTINCT FROM p.scope_hash OR h IS DISTINCT FROM i.scope_hash OR h IS DISTINCT FROM o.scope_hash THEN RAISE EXCEPTION 'Midtrans scope hash mismatch'; END IF;
 RETURN q||jsonb_build_object('scope_hash',h,'order_id',o.id,'intent_id',i.id,'gateway_account_id',i.gateway_account_id,'config_identity',p.config_identity,'activation_id',p.activation_id);
END $function$;
CREATE OR REPLACE FUNCTION public.assert_midtrans_core_scope_v3(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE;
  a public.checkout_midtrans_core_approval_v3%ROWTYPE; q jsonb; items jsonb;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id;
  SELECT c.quote INTO STRICT q FROM public.checkout_midtrans_core_intent_v3 c WHERE c.intent_id=i.id;
  SELECT approval.* INTO a FROM public.checkout_midtrans_core_intent_v3 c
  JOIN public.checkout_midtrans_core_approval_v3 approval ON approval.id=c.approval_id WHERE c.intent_id=i.id;
  IF NOT FOUND OR a.gateway_account_id IS DISTINCT FROM i.gateway_account_id OR a.channel_code IS DISTINCT FROM i.channel_code OR
     i.environment<>'sandbox' OR i.currency<>'IDR' OR
     i.user_id IS DISTINCT FROM o.user_id OR i.expected_order_id IS DISTINCT FROM o.id OR i.program_id::text IS DISTINCT FROM o.program_id OR
     i.payment_method<>'midtrans' OR o.payment_method IS DISTINCT FROM i.payment_method OR i.amount IS DISTINCT FROM o.amount OR
     i.order_kind IS DISTINCT FROM o.order_kind OR i.tier_type IS DISTINCT FROM o.tier_type OR i.scope_hash IS DISTINCT FROM o.scope_hash OR
     i.allowed_channels_snapshot IS DISTINCT FROM ARRAY[i.channel_code] THEN RAISE EXCEPTION 'Invalid Core scope'; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('module_id',module_id,'program_id',program_id,'title',title,'price_idr',price_idr,'sort_order',sort_order) ORDER BY module_id),'[]')
    INTO items FROM public.checkout_order_items WHERE order_id=o.id;
  IF q->>'quote_hash' IS DISTINCT FROM encode(extensions.digest((q-'quote_hash')::text,'sha256'),'hex') OR
    i.scope_hash IS DISTINCT FROM encode(extensions.digest(jsonb_build_object('quote',q,'merchant',i.merchant_code)::text,'sha256'),'hex') OR
    q->>'approval_id' IS DISTINCT FROM a.id::text OR q->>'user_id' IS DISTINCT FROM o.user_id::text OR
    q->>'program_id' IS DISTINCT FROM i.program_id::text OR q->>'channel_code' IS DISTINCT FROM i.channel_code OR
    q->>'order_kind' IS DISTINCT FROM i.order_kind OR q->>'tier_type' IS DISTINCT FROM i.tier_type OR
    q->>'gateway_account_id' IS DISTINCT FROM a.gateway_account_id::text OR q->>'config_identity' IS DISTINCT FROM a.config_identity OR
    (q->>'amount')::bigint IS DISTINCT FROM i.amount OR q->'module_ids' IS DISTINCT FROM to_jsonb(i.item_module_ids) OR q->'items' IS DISTINCT FROM items
  THEN RAISE EXCEPTION 'Invalid Core quote binding'; END IF;
  RETURN q;
END $function$;
CREATE OR REPLACE FUNCTION public.midtrans_chain_v2(p_evidence uuid, p_user uuid, p_program uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE e public.checkout_package_evidence_v2%ROWTYPE; parent public.checkout_package_evidence_v2%ROWTYPE; node uuid:=p_evidence; seen uuid[]:='{}'; h text; depth integer:=0; result jsonb;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 LOOP
 SELECT * INTO e FROM public.checkout_package_evidence_v2 WHERE id=node;
 IF NOT FOUND OR e.user_id<>p_user OR e.program_id<>p_program OR e.id=ANY(seen) OR depth>50 OR EXISTS(SELECT 1 FROM public.checkout_package_invalidations_v2 WHERE evidence_id=e.id) THEN RAISE EXCEPTION 'Unverified package financial chain'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=e.id AND state='revoked') THEN RAISE EXCEPTION 'Revoked/unknown ancestral financial provenance requires review'; END IF;
 seen:=array_append(seen,e.id); depth:=depth+1;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_orders o JOIN public.payment_invoices v ON v.order_id=o.id JOIN public.checkout_settlement_events s ON s.id=e.settlement_id AND s.invoice_id=v.id JOIN public.checkout_bundle_grants g ON g.id=e.grant_id AND g.order_id=o.id
 WHERE o.id=e.order_id AND o.user_id=p_user AND o.program_id=p_program::text AND o.order_kind='bundle' AND o.tier_type=e.tier_type AND v.payment_recorded AND v.status='paid' AND v.amount=e.net_paid AND v.user_id=p_user AND v.program_id=p_program AND s.order_id=o.id AND s.user_id=p_user AND s.program_id=p_program AND s.amount=e.net_paid AND s.id=v.settlement_event_id AND s.reference=v.provider_reference AND s.scope_hash=o.scope_hash AND v.scope_hash=o.scope_hash AND s.currency='IDR' AND v.currency='IDR' AND s.merchant_order_id=v.merchant_order_id AND s.merchant_code=v.merchant_code AND s.environment=v.environment AND s.order_kind='bundle' AND s.tier_type=e.tier_type AND s.fulfillment_status='fulfilled' AND s.grants_complete AND g.user_id=p_user AND g.program_id=p_program AND g.tier_type=e.tier_type AND g.fulfillment_status='fulfilled') THEN RAISE EXCEPTION 'Paid package provenance unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id=e.order_id AND contract_version=3) THEN
 PERFORM public.assert_midtrans_core_scope_v3(e.order_id);
 ELSIF EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id=e.order_id AND contract_version=2) THEN PERFORM public.assert_midtrans_scope_v2(e.order_id); ELSE PERFORM public.assert_canonical_checkout_scope_v1(e.order_id); END IF;
 parent:=NULL;
 IF e.parent_id IS NOT NULL THEN
 SELECT * INTO parent FROM public.checkout_package_evidence_v2 WHERE id=e.parent_id;
 IF NOT FOUND OR parent.gross_value<>e.carried_credit OR parent.user_id<>e.user_id OR parent.program_id<>e.program_id OR NOT(parent.tier_type='expert' AND e.tier_type='complete') THEN RAISE EXCEPTION 'Invalid carried package value'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r JOIN public.checkout_credit_consumption_v2 c ON c.reservation_id=r.id WHERE r.order_id=e.order_id AND r.source_evidence_id=e.parent_id AND c.settlement_id=e.settlement_id AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id)) THEN RAISE EXCEPTION 'Carried credit lacks exact consumption'; END IF;
 END IF;
 h:=encode(extensions.digest(jsonb_build_object('order_id',e.order_id,'settlement_id',e.settlement_id,'grant_id',e.grant_id,'user_id',e.user_id,'program_id',e.program_id,'tier_type',e.tier_type,'gross_value',e.gross_value,'net_paid',e.net_paid,'carried_credit',e.carried_credit,'parent_id',e.parent_id,'parent_hash',parent.chain_hash)::text,'sha256'),'hex');
 IF h<>e.chain_hash THEN RAISE EXCEPTION 'Package chain hash mismatch'; END IF;
 IF depth=1 THEN result:=jsonb_build_object('source_evidence_id',e.id,'source_order_id',e.order_id,'source_settlement_id',e.settlement_id,'source_grant_id',e.grant_id,'parent_chain_hash',e.chain_hash,'credit_amount',e.gross_value,'source_tier',e.tier_type); END IF;
 EXIT WHEN e.parent_id IS NULL; node:=e.parent_id;
 END LOOP;
 RETURN result;
END $function$;
CREATE OR REPLACE FUNCTION public.midtrans_checkout_current_v2(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE buyer uuid; q jsonb; o public.checkout_orders%ROWTYPE; v public.payment_invoices%ROWTYPE; receipt jsonb; instructions jsonb; payment text:='awaiting'; material text:='unavailable'; class text; reason text;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 SELECT user_id INTO STRICT buyer FROM public.checkout_orders WHERE id=p_order_id;
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id;
 SELECT * INTO v FROM public.payment_invoices WHERE order_id=o.id;
 class:=CASE WHEN o.order_kind='modular' THEN 'not_applicable' ELSE 'awaiting_placement' END;
 IF v.contract_version=3 THEN
   q:=public.assert_midtrans_core_scope_v3(o.id);
   receipt:=public.midtrans_core_material_receipt_v3(v.id);
 ELSE
   q:=public.assert_midtrans_scope_v2(p_order_id);
   SELECT e.receipt INTO receipt FROM public.checkout_late_payment_events_v2 e WHERE invoice_id=v.id;
 END IF;
 IF receipt IS NOT NULL THEN payment:='received'; material:=receipt->>'material_state'; class:=receipt->>'class_state'; reason:=receipt->>'review_reason'; END IF;
 IF material='needs_review' THEN payment:='needs_review'; END IF;
 IF receipt IS NULL AND (o.status='cancelled' OR (v.contract_version=3 AND o.status='expired') OR EXISTS(SELECT 1 FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=v.id)) THEN payment:='closed'; END IF;
 IF receipt IS NOT NULL AND material='available' THEN
 IF o.order_kind='bundle' THEN
 BEGIN
 PERFORM public.midtrans_chain_v2((SELECT id FROM public.checkout_package_evidence_v2 WHERE order_id=o.id),buyer,o.program_id::uuid);
 EXCEPTION WHEN OTHERS THEN material:='needs_review'; payment:='needs_review'; reason:='financial_provenance_invalid'; END;
 IF material='available' AND NOT EXISTS(SELECT 1 FROM public.checkout_package_evidence_v2 e JOIN public.checkout_bundle_materials_v2 m ON m.order_id=e.order_id AND m.grant_id=e.grant_id JOIN public.checkout_bundle_grants g ON g.id=m.grant_id CROSS JOIN LATERAL (SELECT state,expires_at FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=e.id ORDER BY created_at DESC,id DESC LIMIT 1) l WHERE e.order_id=o.id AND l.state='active' AND (l.expires_at IS NULL OR l.expires_at>clock_timestamp()) AND g.fulfillment_status='fulfilled' AND NOT EXISTS(SELECT 1 FROM public.checkout_package_invalidations_v2 WHERE evidence_id=e.id)) THEN material:='unavailable'; END IF;
 ELSE
 IF NOT EXISTS(SELECT 1 FROM public.checkout_order_items WHERE order_id=o.id) OR EXISTS(SELECT 1 FROM public.checkout_order_items x WHERE x.order_id=o.id AND NOT EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id=o.id AND g.user_id=buyer AND g.program_id=o.program_id::uuid AND g.module_id=x.module_id AND g.is_active AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()))) THEN material:='unavailable'; END IF;
 END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 WHERE invoice_id=v.id AND (request->>'transaction_status' IN ('refund','partial_refund') OR request->>'fraud_status' IN ('challenge','deny'))) THEN payment:='needs_review'; material:='needs_review'; reason:='financial_provenance_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 WHERE order_id=o.id) THEN
 class:='needs_review';
 IF material='available' AND EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 a JOIN public.enrollments en ON en.id=a.enrollment_id WHERE a.order_id=o.id AND en.status='aktif' AND public.midtrans_placement_valid_v2(a.order_id,en.id,en.user_id,en.batch_id,en.tier,en.checkout_order_id,en.enrollment_source)) THEN class:='active'; END IF;
 END IF;
 -- Buyer-only stored payment instructions; admin sees explicit null.
 IF v.contract_version IS DISTINCT FROM 3 AND current_setting('role',true)='authenticated' AND auth.uid()=buyer AND payment='awaiting' THEN
 SELECT jsonb_build_object('snap_token',request->'snap_token','redirect_url',request->'redirect_url') INTO instructions FROM public.checkout_midtrans_results_v2 WHERE invoice_id=v.id AND request->>'outcome'='instructions';
 END IF;
 RETURN jsonb_build_object('contract_version',2,'order_id',o.id,'program_id',q->'program_id','order_kind',o.order_kind,'tier_type',o.tier_type,'pricing_rule',q->'pricing_rule','amount',o.amount,'gross_amount',q->'gross_amount','credit_amount',q->'credit_amount','currency','IDR','payment_state',payment,'material_state',material,'class_state',class,'can_continue',instructions IS NOT NULL,'can_reconcile',v.id IS NOT NULL AND v.contract_version IS DISTINCT FROM 3,'review_reason',reason,'source_order_id',q#>'{source,source_order_id}','scope_hash',o.scope_hash,'quote_hash',q->'quote_hash','invoice_id',v.id,'instructions',instructions);
END $function$;
CREATE OR REPLACE FUNCTION public.guard_users_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_effective_role text;
  v_is_privileged boolean := false;
BEGIN
  -- 1. Evaluasi konteks database tepercaya (SQL Editor postgres / service_role / supabase_admin)
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);

  IF v_effective_role IN ('postgres', 'service_role', 'supabase_admin') THEN
    v_is_privileged := true;
  END IF;

  -- 2. Evaluasi hak admin aplikasi untuk pemanggil sesi terautentikasi (auth.uid)
  IF NOT v_is_privileged AND auth.uid() IS NOT NULL THEN
    IF COALESCE(public.app_is_admin(), false) THEN
      v_is_privileged := true;
    END IF;
  END IF;

  -- 3. Jika pemanggil adalah sesi berhak istimewa, izinkan mutasi peran
  IF v_is_privileged THEN
    RETURN NEW;
  END IF;

  -- 4. Penegakan ketat untuk pemanggil non-admin (anon / siswa / calon pembeli):
  IF TG_OP = 'INSERT' THEN
    -- Pendaftaran mandiri dilarang menetapkan peran apa pun selain NULL
    IF NEW.role IS NOT NULL THEN
      RAISE EXCEPTION 'Akses ditolak: Pendaftaran pengguna baru tidak boleh menetapkan peran'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Non-admin dilarang mengubah nilai peran pengguna
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Akses ditolak: Perubahan peran hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;
CREATE TRIGGER guard_users_role_trg BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_users_role();
CREATE POLICY checkout_intents_read_own ON public.checkout_intents FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY checkout_intents_admin_all ON public.checkout_intents FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY payment_invoices_read_own ON public.payment_invoices FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY payment_invoices_admin_all ON public.payment_invoices FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
