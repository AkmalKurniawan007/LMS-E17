-- GENERATED standalone LOCAL DUMMY ONLY; never apply to an existing database.
DO $$ BEGIN IF current_database() !~ '^e17_midtrans_checkout_[a-z0-9_]+$' OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy' THEN RAISE EXCEPTION 'fresh marked local target required'; END IF; END $$;
CREATE SCHEMA extensions AUTHORIZATION postgres;
CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
CREATE SCHEMA auth AUTHORIZATION postgres;
CREATE TABLE auth.users(id uuid PRIMARY KEY); -- external FK target only, no customer rows
GRANT USAGE ON SCHEMA auth,extensions,public TO anon,authenticated,service_role;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SET search_path=public,extensions;
CREATE TYPE public."attendance_source" AS ENUM ('qr','manual','qr_scan','manual_override','roll_call_online');
CREATE TYPE public."certificate_status" AS ENUM ('valid','revoked');
CREATE TYPE public."chat_room_type" AS ENUM ('direct','group');
CREATE TYPE public."enrollment_status" AS ENUM ('aktif','lulus','tidak lulus','mengundurkan diri','tidak_lulus','mengundurkan_diri','nonaktif');
CREATE TYPE public."material_type" AS ENUM ('video','pdf','link','slide','image','video_embed','zip','youtube');
CREATE TYPE public."question_type" AS ENUM ('multiple_choice','true_false','short_answer');
CREATE TYPE public."session_format" AS ENUM ('online','offline');
CREATE TYPE public."user_role" AS ENUM ('admin','mentor','siswa');
CREATE TYPE public."weight_request_status" AS ENUM ('pending','approved','rejected');
CREATE TABLE public."audit_logs" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "user_id" uuid,
 "action_type" character varying NOT NULL,
 "entity_type" character varying NOT NULL,
 "entity_id" uuid NOT NULL,
 "old_values" jsonb,
 "new_values" jsonb,
 "created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE public."batches" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "program_id" uuid,
 "name" character varying NOT NULL,
 "start_date" date,
 "end_date" date,
 "timezone" character varying DEFAULT 'WIB'::character varying,
 "quiz_weight" numeric DEFAULT 50.00,
 "task_weight" numeric DEFAULT 50.00,
 "created_at" timestamp with time zone DEFAULT now(),
 "status" character varying DEFAULT 'akan_datang'::character varying NOT NULL,
 "certificate_template_url" text
);
CREATE TABLE public."checkout_bundle_grants" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "order_id" uuid NOT NULL,
 "user_id" uuid NOT NULL,
 "program_id" uuid NOT NULL,
 "tier_type" text NOT NULL,
 "video_access_id" uuid,
 "enrollment_id" uuid,
 "fulfillment_status" text NOT NULL,
 "review_reason" text,
 "granted_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."checkout_gateway_accounts" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "provider" text NOT NULL,
 "merchant_code" text NOT NULL,
 "environment" text NOT NULL,
 "is_active" boolean DEFAULT false NOT NULL,
 "allowed_channels" text[] DEFAULT ARRAY[]::text[] NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."checkout_gateway_activation" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "gateway_account_id" uuid NOT NULL,
 "contract_version" integer DEFAULT 1 NOT NULL,
 "merchant_code" text NOT NULL,
 "environment" text NOT NULL,
 "allowed_channels" text[] NOT NULL,
 "enabled" boolean DEFAULT false NOT NULL,
 "approval_expires_at" timestamp with time zone NOT NULL,
 "operator_evidence" text NOT NULL,
 "engine_evidence" text NOT NULL,
 "browser_evidence" text NOT NULL,
 "provider_evidence" text NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."checkout_intent_keys" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "intent_id" uuid NOT NULL,
 "user_id" uuid NOT NULL,
 "idempotency_key" text NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."checkout_intents" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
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
 "allowed_channels_snapshot" text[] DEFAULT ARRAY[]::text[] NOT NULL,
 "scope_hash" text NOT NULL,
 "amount" bigint NOT NULL,
 "currency" text DEFAULT 'IDR'::text NOT NULL,
 "status" text DEFAULT 'created'::text NOT NULL,
 "active_basket_key" text NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."checkout_order_items" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "order_id" uuid NOT NULL,
 "module_id" uuid NOT NULL,
 "program_id" uuid NOT NULL,
 "title" text NOT NULL,
 "price_idr" bigint NOT NULL,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."checkout_orders" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "user_id" uuid,
 "program_id" text NOT NULL,
 "program_name" text NOT NULL,
 "tier_type" text NOT NULL,
 "tier_label" text NOT NULL,
 "amount" numeric NOT NULL,
 "payment_method" text DEFAULT 'transfer'::text NOT NULL,
 "status" text DEFAULT 'pending'::text NOT NULL,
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
CREATE TABLE public."checkout_settlement_events" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "invoice_id" uuid NOT NULL,
 "order_id" uuid NOT NULL,
 "user_id" uuid NOT NULL,
 "program_id" uuid NOT NULL,
 "merchant_order_id" text NOT NULL,
 "reference" text NOT NULL,
 "amount" bigint NOT NULL,
 "currency" text DEFAULT 'IDR'::text NOT NULL,
 "merchant_code" text NOT NULL,
 "environment" text NOT NULL,
 "scope_hash" text NOT NULL,
 "order_kind" text NOT NULL,
 "tier_type" text NOT NULL,
 "fulfillment_status" text NOT NULL,
 "grants_complete" boolean NOT NULL,
 "replayed" boolean DEFAULT false NOT NULL,
 "settled_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."course_module_lessons" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "module_id" uuid NOT NULL,
 "program_id" uuid NOT NULL,
 "title" text NOT NULL,
 "description" text,
 "video_url" text,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "is_published" boolean DEFAULT false NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."course_modules" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "program_id" uuid NOT NULL,
 "title" text NOT NULL,
 "description" text,
 "price_idr" bigint NOT NULL,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "is_published" boolean DEFAULT false NOT NULL,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public."enrollments" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "user_id" uuid,
 "batch_id" uuid,
 "status" enrollment_status DEFAULT 'aktif'::enrollment_status,
 "status_reason" text,
 "final_grade" numeric,
 "attendance_percentage" numeric,
 "created_at" timestamp with time zone DEFAULT now(),
 "enrollment_source" text DEFAULT 'manual_admin'::text NOT NULL,
 "checkout_order_id" uuid,
 "tier" text DEFAULT 'bootcamp'::text NOT NULL
);
CREATE TABLE public."in_app_notifications" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "user_id" uuid,
 "title" character varying NOT NULL,
 "message" text NOT NULL,
 "action_url" text,
 "is_read" boolean DEFAULT false,
 "created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE public."marketing_leads" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "full_name" text NOT NULL,
 "email" text NOT NULL,
 "phone" text,
 "program_interest" text,
 "source" text DEFAULT 'web_register'::text NOT NULL,
 "status" text DEFAULT 'new'::text NOT NULL,
 "notes" text,
 "converted_user_id" uuid,
 "converted_at" timestamp with time zone,
 "last_activity" timestamp with time zone DEFAULT now(),
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."marketing_page_views" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "path" text NOT NULL,
 "user_id" uuid,
 "session_id" text NOT NULL,
 "created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE public."marketing_program_curriculum" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "program_id" uuid NOT NULL,
 "title" text NOT NULL,
 "description" text,
 "duration" text,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "video_url" text,
 "preview_video_url" text,
 "access_tiers" text[] DEFAULT '{junior,expert,bootcamp}'::text[],
 "program_session_id" uuid
);
CREATE TABLE public."marketing_program_tiers" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "program_id" uuid NOT NULL,
 "tier_type" text NOT NULL,
 "label" text NOT NULL,
 "price" integer DEFAULT 0 NOT NULL,
 "original_price" integer DEFAULT 0 NOT NULL,
 "is_popular" boolean DEFAULT false NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "features" text[] DEFAULT '{}'::text[] NOT NULL,
 "excludes" text[] DEFAULT '{}'::text[] NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."marketing_programs" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "slug" text NOT NULL,
 "name" text NOT NULL,
 "short_name" text NOT NULL,
 "description" text,
 "sessions_count" integer DEFAULT 0 NOT NULL,
 "modules_count" integer DEFAULT 0 NOT NULL,
 "rating" numeric(3,1) DEFAULT 5.0 NOT NULL,
 "students_count" integer DEFAULT 0 NOT NULL,
 "thumbnail_text" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_by" uuid,
 "is_flagship" boolean DEFAULT false NOT NULL,
 "lms_program_id" uuid
);
CREATE TABLE public."module_access_grants" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "user_id" uuid NOT NULL,
 "program_id" uuid NOT NULL,
 "module_id" uuid NOT NULL,
 "checkout_order_id" uuid NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "granted_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "expires_at" timestamp with time zone
);
CREATE TABLE public."notification_outbox" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "event_type" text NOT NULL,
 "event_key" text NOT NULL,
 "user_id" uuid NOT NULL,
 "order_id" uuid,
 "invoice_id" uuid,
 "channel" text NOT NULL,
 "recipient" text NOT NULL,
 "template_key" text,
 "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "status" text DEFAULT 'pending'::text NOT NULL,
 "attempts" integer DEFAULT 0 NOT NULL,
 "last_error" text,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "processed_at" timestamp with time zone
);
CREATE TABLE public."payment_accounts" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "method_type" text NOT NULL,
 "provider_name" text NOT NULL,
 "account_number" text NOT NULL,
 "account_holder" text NOT NULL,
 "instructions" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "sort_order" integer DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
 "updated_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
 "created_by" uuid
);
CREATE TABLE public."payment_invoices" (
 "contract_version" integer DEFAULT 1 NOT NULL,
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "order_id" uuid NOT NULL,
 "user_id" uuid NOT NULL,
 "program_id" uuid NOT NULL,
 "merchant_order_id" text NOT NULL,
 "merchant_code" text NOT NULL,
 "environment" text NOT NULL,
 "currency" text DEFAULT 'IDR'::text NOT NULL,
 "amount" bigint NOT NULL,
 "provider_reference" text,
 "channel_code" text NOT NULL,
 "scope_hash" text NOT NULL,
 "order_kind" text NOT NULL,
 "tier_type" text NOT NULL,
 "payment_method" text DEFAULT 'duitku'::text NOT NULL,
 "status" text DEFAULT 'prepared'::text NOT NULL,
 "payment_url" text,
 "va_number" text,
 "qr_string" text,
 "attempt_count" integer DEFAULT 1 NOT NULL,
 "gateway_account_id" uuid NOT NULL,
 "settlement_event_id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "outbox_event_id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "fulfillment_status" text DEFAULT 'pending'::text NOT NULL,
 "review_reason" text,
 "payment_recorded" boolean DEFAULT false NOT NULL,
 "payment_recorded_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "paid_at" timestamp with time zone,
 "expires_at" timestamp with time zone
);
CREATE TABLE public."program_sessions" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "program_id" uuid NOT NULL,
 "order_number" integer NOT NULL,
 "title" character varying NOT NULL,
 "description" text,
 "format" session_format NOT NULL,
 "created_at" timestamp with time zone DEFAULT now(),
 "order_index" integer DEFAULT 0,
 "video_url" text,
 "preview_video_url" text,
 "duration" text
);
CREATE TABLE public."programs" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "name" character varying NOT NULL,
 "description" text,
 "is_active" boolean DEFAULT true,
 "created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE public."users" (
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
CREATE TABLE public."video_access" (
 "id" uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
 "user_id" uuid NOT NULL,
 "program_id" text NOT NULL,
 "tier" character varying NOT NULL,
 "order_id" uuid,
 "granted_by" uuid,
 "granted_at" timestamp with time zone DEFAULT now(),
 "is_active" boolean DEFAULT true,
 "notes" text,
 "expires_at" timestamp with time zone
);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY (id);
ALTER TABLE public."batches" ADD CONSTRAINT "batches_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_fulfillment_status_check" CHECK ((fulfillment_status = ANY (ARRAY['fulfilled'::text, 'needs_review'::text])));
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_order_id_key" UNIQUE (order_id);
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_tier_type_check" CHECK ((tier_type = ANY (ARRAY['expert'::text, 'complete'::text])));
ALTER TABLE public."checkout_gateway_accounts" ADD CONSTRAINT "checkout_gateway_accounts_environment_check" CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
ALTER TABLE public."checkout_gateway_accounts" ADD CONSTRAINT "checkout_gateway_accounts_merchant_code_check" CHECK ((length(TRIM(BOTH FROM merchant_code)) > 0));
ALTER TABLE public."checkout_gateway_accounts" ADD CONSTRAINT "checkout_gateway_accounts_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_gateway_accounts" ADD CONSTRAINT "checkout_gateway_accounts_provider_check" CHECK ((provider = 'duitku'::text));
ALTER TABLE public."checkout_gateway_accounts" ADD CONSTRAINT "checkout_gateway_accounts_unique" UNIQUE (provider, merchant_code, environment);
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_allowed_channels_check" CHECK (((cardinality(allowed_channels) > 0) AND (array_ndims(allowed_channels) = 1) AND (array_position(allowed_channels, NULL::text) IS NULL) AND (allowed_channels <@ ARRAY['BC'::text, 'M2'::text, 'VA'::text, 'I1'::text, 'B1'::text, 'BT'::text, 'A1'::text, 'AG'::text, 'NC'::text, 'BR'::text, 'S1'::text, 'DM'::text, 'BV'::text, 'SP'::text, 'NQ'::text, 'SQ'::text])));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_browser_evidence_check" CHECK ((length(TRIM(BOTH FROM browser_evidence)) > 0));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_check" CHECK (((approval_expires_at > created_at) AND isfinite(approval_expires_at) AND isfinite(created_at)));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_contract_version_check" CHECK ((contract_version = 1));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_engine_evidence_check" CHECK ((length(TRIM(BOTH FROM engine_evidence)) > 0));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_environment_check" CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_merchant_code_check" CHECK ((length(TRIM(BOTH FROM merchant_code)) > 0));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_operator_evidence_check" CHECK ((length(TRIM(BOTH FROM operator_evidence)) > 0));
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_provider_evidence_check" CHECK ((length(TRIM(BOTH FROM provider_evidence)) > 0));
ALTER TABLE public."checkout_intent_keys" ADD CONSTRAINT "checkout_intent_keys_idempotency_key_check" CHECK (((length(TRIM(BOTH FROM idempotency_key)) >= 16) AND (length(idempotency_key) <= 128)));
ALTER TABLE public."checkout_intent_keys" ADD CONSTRAINT "checkout_intent_keys_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_intent_keys" ADD CONSTRAINT "checkout_intent_keys_user_idempotency_unique" UNIQUE (user_id, idempotency_key);
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_amount_check" CHECK (((amount > 0) AND (amount <= '9007199254740991'::bigint)));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_channel_code_check" CHECK ((length(TRIM(BOTH FROM channel_code)) > 0));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_currency_check" CHECK ((currency = 'IDR'::text));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_environment_check" CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_expected_order_id_key" UNIQUE (expected_order_id);
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_idempotency_key_check" CHECK (((length(TRIM(BOTH FROM idempotency_key)) >= 16) AND (length(idempotency_key) <= 128)));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_kind_tier_check" CHECK ((((order_kind = 'modular'::text) AND (tier_type = 'junior'::text)) OR ((order_kind = 'bundle'::text) AND (tier_type = ANY (ARRAY['expert'::text, 'complete'::text])))));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_merchant_code_check" CHECK ((length(TRIM(BOTH FROM merchant_code)) > 0));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_order_kind_check" CHECK ((order_kind = ANY (ARRAY['modular'::text, 'bundle'::text])));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_payment_method_check" CHECK ((payment_method = ANY (ARRAY['duitku'::text, 'manual_transfer'::text])));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_scope_hash_check" CHECK ((scope_hash ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_status_check" CHECK ((status = ANY (ARRAY['created'::text, 'invoice_prepared'::text, 'completed'::text, 'cancelled'::text, 'expired'::text])));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_tier_type_check" CHECK ((tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text])));
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_user_idempotency_unique" UNIQUE (user_id, idempotency_key);
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_order_module_unique" UNIQUE (order_id, module_id);
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_price_idr_check" CHECK (((price_idr >= 0) AND (price_idr <= '9007199254740991'::bigint)));
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_title_check" CHECK ((length(TRIM(BOTH FROM title)) > 0));
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_intent_id_key" UNIQUE (intent_id);
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_order_kind_check" CHECK (((order_kind IS NULL) OR (order_kind = ANY (ARRAY['modular'::text, 'bundle'::text]))));
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_pkey" PRIMARY KEY (id);
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_scope_hash_check" CHECK (((scope_hash IS NULL) OR (scope_hash ~ '^[0-9a-f]{64}$'::text)));
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_amount_check" CHECK (((amount > 0) AND (amount <= '9007199254740991'::bigint)));
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_fulfillment_status_check" CHECK ((fulfillment_status = ANY (ARRAY['fulfilled'::text, 'needs_review'::text])));
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_invoice_id_key" UNIQUE (invoice_id);
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."course_module_lessons" ADD CONSTRAINT "course_module_lessons_module_sort_unique" UNIQUE (module_id, sort_order);
ALTER TABLE public."course_module_lessons" ADD CONSTRAINT "course_module_lessons_pkey" PRIMARY KEY (id);
ALTER TABLE public."course_module_lessons" ADD CONSTRAINT "course_module_lessons_title_check" CHECK ((length(TRIM(BOTH FROM title)) > 0));
ALTER TABLE public."course_modules" ADD CONSTRAINT "course_modules_id_program_unique" UNIQUE (id, program_id);
ALTER TABLE public."course_modules" ADD CONSTRAINT "course_modules_pkey" PRIMARY KEY (id);
ALTER TABLE public."course_modules" ADD CONSTRAINT "course_modules_price_idr_check" CHECK (((price_idr >= 0) AND (price_idr <= '9007199254740991'::bigint)));
ALTER TABLE public."course_modules" ADD CONSTRAINT "course_modules_program_sort_unique" UNIQUE (program_id, sort_order);
ALTER TABLE public."course_modules" ADD CONSTRAINT "course_modules_title_check" CHECK ((length(TRIM(BOTH FROM title)) > 0));
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_enrollment_source_check" CHECK ((enrollment_source = ANY (ARRAY['manual_admin'::text, 'web_checkout'::text, 'bulk_import'::text, 'marketing'::text])));
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_pkey" PRIMARY KEY (id);
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_tier_check" CHECK ((tier = ANY (ARRAY['expert'::text, 'complete'::text, 'bootcamp'::text])));
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_user_batch_unique" UNIQUE (user_id, batch_id);
ALTER TABLE public."in_app_notifications" ADD CONSTRAINT "in_app_notifications_pkey" PRIMARY KEY (id);
ALTER TABLE public."marketing_leads" ADD CONSTRAINT "marketing_leads_email_key" UNIQUE (email);
ALTER TABLE public."marketing_leads" ADD CONSTRAINT "marketing_leads_pkey" PRIMARY KEY (id);
ALTER TABLE public."marketing_leads" ADD CONSTRAINT "marketing_leads_source_check" CHECK ((source = ANY (ARRAY['web_register'::text, 'web_checkout_guest'::text, 'whatsapp_form'::text, 'imported'::text])));
ALTER TABLE public."marketing_leads" ADD CONSTRAINT "marketing_leads_status_check" CHECK ((status = ANY (ARRAY['new'::text, 'contacted'::text, 'interested'::text, 'converted'::text, 'lost'::text])));
ALTER TABLE public."marketing_page_views" ADD CONSTRAINT "marketing_page_views_pkey" PRIMARY KEY (id);
ALTER TABLE public."marketing_program_curriculum" ADD CONSTRAINT "marketing_program_curriculum_pkey" PRIMARY KEY (id);
ALTER TABLE public."marketing_program_tiers" ADD CONSTRAINT "marketing_program_tiers_pkey" PRIMARY KEY (id);
ALTER TABLE public."marketing_program_tiers" ADD CONSTRAINT "marketing_program_tiers_program_id_tier_type_key" UNIQUE (program_id, tier_type);
ALTER TABLE public."marketing_program_tiers" ADD CONSTRAINT "marketing_program_tiers_tier_type_check" CHECK ((tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text])));
ALTER TABLE public."marketing_programs" ADD CONSTRAINT "marketing_programs_pkey" PRIMARY KEY (id);
ALTER TABLE public."marketing_programs" ADD CONSTRAINT "marketing_programs_slug_key" UNIQUE (slug);
ALTER TABLE public."module_access_grants" ADD CONSTRAINT "module_access_grants_order_module_unique" UNIQUE (checkout_order_id, module_id);
ALTER TABLE public."module_access_grants" ADD CONSTRAINT "module_access_grants_pkey" PRIMARY KEY (id);
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_channel_check" CHECK ((channel = ANY (ARRAY['in_app'::text, 'whatsapp'::text, 'email'::text])));
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_event_key_key" UNIQUE (event_key);
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_pkey" PRIMARY KEY (id);
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'sent'::text, 'failed'::text, 'dead_letter'::text])));
ALTER TABLE public."payment_accounts" ADD CONSTRAINT "payment_accounts_method_type_check" CHECK ((method_type = ANY (ARRAY['bank_transfer'::text, 'ewallet'::text])));
ALTER TABLE public."payment_accounts" ADD CONSTRAINT "payment_accounts_pkey" PRIMARY KEY (id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_amount_check" CHECK (((amount > 0) AND (amount <= '9007199254740991'::bigint)));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_attempt_count_check" CHECK ((attempt_count = 1));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_channel_code_check" CHECK ((length(TRIM(BOTH FROM channel_code)) > 0));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_contract_version_check" CHECK ((contract_version = 1));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_currency_check" CHECK ((currency = 'IDR'::text));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_environment_check" CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_fulfillment_status_check" CHECK ((fulfillment_status = ANY (ARRAY['pending'::text, 'fulfilled'::text, 'needs_review'::text])));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_kind_tier_check" CHECK ((((order_kind = 'modular'::text) AND (tier_type = 'junior'::text)) OR ((order_kind = 'bundle'::text) AND (tier_type = ANY (ARRAY['expert'::text, 'complete'::text])))));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_merchant_code_check" CHECK ((length(TRIM(BOTH FROM merchant_code)) > 0));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_merchant_order_id_check" CHECK (((length(TRIM(BOTH FROM merchant_order_id)) > 0) AND (length(merchant_order_id) <= 50) AND (merchant_order_id = TRIM(BOTH FROM merchant_order_id))));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_merchant_order_id_key" UNIQUE (merchant_order_id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_order_kind_check" CHECK ((order_kind = ANY (ARRAY['modular'::text, 'bundle'::text])));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_order_unique" UNIQUE (order_id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_outbox_event_id_key" UNIQUE (outbox_event_id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_pkey" PRIMARY KEY (id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_provider_reference_check" CHECK (((provider_reference IS NULL) OR ((length(TRIM(BOTH FROM provider_reference)) > 0) AND (provider_reference = TRIM(BOTH FROM provider_reference)))));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_recorded_consistency" CHECK (((payment_recorded AND (status = 'paid'::text) AND (payment_recorded_at IS NOT NULL) AND (fulfillment_status = ANY (ARRAY['fulfilled'::text, 'needs_review'::text])) AND ((fulfillment_status = 'needs_review'::text) = (review_reason IS NOT NULL))) OR ((NOT payment_recorded) AND (status <> 'paid'::text) AND (payment_recorded_at IS NULL) AND (fulfillment_status = 'pending'::text))));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_scope_hash_check" CHECK ((scope_hash ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_settlement_event_id_key" UNIQUE (settlement_event_id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_status_check" CHECK ((status = ANY (ARRAY['prepared'::text, 'pending'::text, 'unknown'::text, 'paid'::text, 'failed'::text, 'expired'::text, 'cancelled'::text, 'needs_review'::text])));
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_tier_type_check" CHECK ((tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text])));
ALTER TABLE public."program_sessions" ADD CONSTRAINT "program_sessions_order_number_check" CHECK (((order_number >= 1) AND (order_number <= 10)));
ALTER TABLE public."program_sessions" ADD CONSTRAINT "program_sessions_pkey" PRIMARY KEY (id);
ALTER TABLE public."programs" ADD CONSTRAINT "programs_pkey" PRIMARY KEY (id);
ALTER TABLE public."users" ADD CONSTRAINT "users_email_key" UNIQUE (email);
ALTER TABLE public."users" ADD CONSTRAINT "users_pkey" PRIMARY KEY (id);
ALTER TABLE public."users" ADD CONSTRAINT "users_username_key" UNIQUE (username);
ALTER TABLE public."video_access" ADD CONSTRAINT "video_access_pkey" PRIMARY KEY (id);
ALTER TABLE public."video_access" ADD CONSTRAINT "video_access_user_program_key" UNIQUE (user_id, program_id);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public."batches" ADD CONSTRAINT "batches_program_id_fkey" FOREIGN KEY (program_id) REFERENCES programs(id);
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_enrollment_id_fkey" FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON DELETE SET NULL;
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_bundle_grants" ADD CONSTRAINT "checkout_bundle_grants_video_access_id_fkey" FOREIGN KEY (video_access_id) REFERENCES video_access(id) ON DELETE SET NULL;
ALTER TABLE public."checkout_gateway_activation" ADD CONSTRAINT "checkout_gateway_activation_gateway_account_id_fkey" FOREIGN KEY (gateway_account_id) REFERENCES checkout_gateway_accounts(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_intent_keys" ADD CONSTRAINT "checkout_intent_keys_intent_id_fkey" FOREIGN KEY (intent_id) REFERENCES checkout_intents(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_intent_keys" ADD CONSTRAINT "checkout_intent_keys_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_gateway_account_id_fkey" FOREIGN KEY (gateway_account_id) REFERENCES checkout_gateway_accounts(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "checkout_intents_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_intents" ADD CONSTRAINT "fk_checkout_intents_expected_order" FOREIGN KEY (expected_order_id) REFERENCES checkout_orders(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_module_id_fkey" FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_order_items" ADD CONSTRAINT "checkout_order_items_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_confirmed_by_fkey" FOREIGN KEY (confirmed_by) REFERENCES users(id);
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_intent_id_fkey" FOREIGN KEY (intent_id) REFERENCES checkout_intents(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_lead_id_fkey" FOREIGN KEY (lead_id) REFERENCES marketing_leads(id) ON DELETE SET NULL;
ALTER TABLE public."checkout_orders" ADD CONSTRAINT "checkout_orders_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_invoice_id_fkey" FOREIGN KEY (invoice_id) REFERENCES payment_invoices(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."checkout_settlement_events" ADD CONSTRAINT "checkout_settlement_events_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."course_module_lessons" ADD CONSTRAINT "fk_course_module_lessons_module_program" FOREIGN KEY (module_id, program_id) REFERENCES course_modules(id, program_id) ON DELETE CASCADE;
ALTER TABLE public."course_modules" ADD CONSTRAINT "course_modules_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_batch_id_fkey" FOREIGN KEY (batch_id) REFERENCES batches(id);
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_checkout_order_id_fkey" FOREIGN KEY (checkout_order_id) REFERENCES checkout_orders(id) ON DELETE SET NULL;
ALTER TABLE public."enrollments" ADD CONSTRAINT "enrollments_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public."in_app_notifications" ADD CONSTRAINT "in_app_notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE public."marketing_leads" ADD CONSTRAINT "marketing_leads_converted_user_fkey" FOREIGN KEY (converted_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE public."marketing_program_curriculum" ADD CONSTRAINT "marketing_program_curriculum_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE CASCADE;
ALTER TABLE public."marketing_program_curriculum" ADD CONSTRAINT "marketing_program_curriculum_program_session_id_fkey" FOREIGN KEY (program_session_id) REFERENCES program_sessions(id) ON DELETE SET NULL;
ALTER TABLE public."marketing_program_tiers" ADD CONSTRAINT "marketing_program_tiers_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE CASCADE;
ALTER TABLE public."marketing_programs" ADD CONSTRAINT "marketing_programs_lms_program_id_fkey" FOREIGN KEY (lms_program_id) REFERENCES programs(id);
ALTER TABLE public."marketing_programs" ADD CONSTRAINT "marketing_programs_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES users(id);
ALTER TABLE public."module_access_grants" ADD CONSTRAINT "module_access_grants_checkout_order_id_fkey" FOREIGN KEY (checkout_order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."module_access_grants" ADD CONSTRAINT "module_access_grants_module_id_fkey" FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE RESTRICT;
ALTER TABLE public."module_access_grants" ADD CONSTRAINT "module_access_grants_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."module_access_grants" ADD CONSTRAINT "module_access_grants_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_invoice_id_fkey" FOREIGN KEY (invoice_id) REFERENCES payment_invoices(id) ON DELETE RESTRICT;
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."notification_outbox" ADD CONSTRAINT "notification_outbox_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."payment_accounts" ADD CONSTRAINT "payment_accounts_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_gateway_account_id_fkey" FOREIGN KEY (gateway_account_id) REFERENCES checkout_gateway_accounts(id) ON DELETE RESTRICT;
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_order_id_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_program_id_fkey" FOREIGN KEY (program_id) REFERENCES marketing_programs(id) ON DELETE RESTRICT;
ALTER TABLE public."payment_invoices" ADD CONSTRAINT "payment_invoices_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE public."program_sessions" ADD CONSTRAINT "program_sessions_program_id_fkey" FOREIGN KEY (program_id) REFERENCES programs(id);
ALTER TABLE public."video_access" ADD CONSTRAINT "va_granter_fkey" FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE public."video_access" ADD CONSTRAINT "va_order_fkey" FOREIGN KEY (order_id) REFERENCES checkout_orders(id) ON DELETE SET NULL;
ALTER TABLE public."video_access" ADD CONSTRAINT "va_user_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX idx_audit_logs_entity ON public.audit_logs USING btree (entity_type, entity_id);
CREATE INDEX idx_checkout_gateway_activation_account ON public.checkout_gateway_activation USING btree (gateway_account_id, enabled);
CREATE UNIQUE INDEX idx_checkout_gateway_activation_single_enabled ON public.checkout_gateway_activation USING btree (gateway_account_id) WHERE (enabled IS TRUE);
CREATE INDEX idx_checkout_intent_keys_intent_id ON public.checkout_intent_keys USING btree (intent_id);
CREATE UNIQUE INDEX idx_checkout_intents_active_basket ON public.checkout_intents USING btree (user_id, program_id, active_basket_key) WHERE (status = ANY (ARRAY['created'::text, 'invoice_prepared'::text]));
CREATE INDEX idx_checkout_order_items_order_sort ON public.checkout_order_items USING btree (order_id, sort_order);
CREATE INDEX idx_course_module_lessons_module_published_sort ON public.course_module_lessons USING btree (module_id, is_published, sort_order);
CREATE INDEX idx_course_modules_program_published_sort ON public.course_modules USING btree (program_id, is_published, sort_order);
CREATE INDEX idx_enrollments_batch ON public.enrollments USING btree (batch_id);
CREATE INDEX idx_enrollments_source ON public.enrollments USING btree (enrollment_source);
CREATE INDEX idx_enrollments_user_batch ON public.enrollments USING btree (user_id, batch_id);
CREATE INDEX idx_notifications_user ON public.in_app_notifications USING btree (user_id, is_read);
CREATE INDEX idx_marketing_leads_email ON public.marketing_leads USING btree (email);
CREATE INDEX idx_marketing_leads_program ON public.marketing_leads USING btree (program_interest);
CREATE INDEX idx_marketing_leads_source ON public.marketing_leads USING btree (source);
CREATE INDEX idx_marketing_leads_status ON public.marketing_leads USING btree (status);
CREATE INDEX idx_marketing_curriculum_prog_sess_id ON public.marketing_program_curriculum USING btree (program_session_id);
CREATE INDEX idx_marketing_curriculum_program ON public.marketing_program_curriculum USING btree (program_id);
CREATE INDEX idx_marketing_program_tiers_program ON public.marketing_program_tiers USING btree (program_id);
CREATE INDEX idx_marketing_programs_slug ON public.marketing_programs USING btree (slug);
CREATE UNIQUE INDEX only_one_flagship ON public.marketing_programs USING btree (is_flagship) WHERE (is_flagship = true);
CREATE INDEX idx_module_access_grants_lookup ON public.module_access_grants USING btree (user_id, program_id, module_id, is_active);
CREATE INDEX idx_notification_outbox_pending ON public.notification_outbox USING btree (status, channel, created_at) WHERE (status = 'pending'::text);
CREATE INDEX idx_payment_invoices_order_id ON public.payment_invoices USING btree (order_id);
CREATE INDEX idx_payment_invoices_user_id ON public.payment_invoices USING btree (user_id);
CREATE OR REPLACE FUNCTION auth.uid()
 RETURNS uuid
 LANGUAGE sql
 STABLE
AS $function$
  select 
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$function$
;
CREATE OR REPLACE FUNCTION auth.role()
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
  select 
  coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$function$
;
CREATE OR REPLACE FUNCTION auth.jwt()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  select 
    coalesce(
        nullif(current_setting('request.jwt.claim', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
$function$
;
CREATE OR REPLACE FUNCTION public.app_my_role()
 RETURNS user_role
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select u.role from public.users u where u.id = auth.uid()
$function$
;
ALTER FUNCTION public.app_my_role() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.app_my_role() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.app_my_role() TO "postgres";
GRANT EXECUTE ON FUNCTION public.app_my_role() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.app_my_role() TO "service_role";
CREATE OR REPLACE FUNCTION public.app_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
$function$
;
ALTER FUNCTION public.app_is_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO "postgres";
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO "service_role";
CREATE OR REPLACE FUNCTION public.app_is_lms_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select app_my_role() in ('admin','mentor','siswa')
$function$
;
ALTER FUNCTION public.app_is_lms_member() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.app_is_lms_member() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.app_is_lms_member() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_is_lms_member() TO "postgres";
GRANT EXECUTE ON FUNCTION public.app_is_lms_member() TO "anon";
GRANT EXECUTE ON FUNCTION public.app_is_lms_member() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.app_is_lms_member() TO "service_role";
CREATE OR REPLACE FUNCTION public.compute_canonical_checkout_scope_v1(p_buyer_id uuid, p_program_id uuid, p_order_kind text, p_tier_type text, p_gateway_account_id uuid, p_merchant_code text, p_environment text, p_channel_code text, p_allowed_channels text[], p_total_amount bigint, p_currency text, p_payment_method text, p_program_name text, p_tier_label text, p_items jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT pg_catalog.encode(extensions.digest(jsonb_build_object(
    'version', 1, 'buyer_id', p_buyer_id, 'program_id', p_program_id,
    'order_kind', p_order_kind, 'tier_type', p_tier_type,
    'program_name', p_program_name, 'tier_label', p_tier_label,
    'gateway_account_id', p_gateway_account_id, 'merchant_code', p_merchant_code,
    'environment', p_environment, 'channel_code', p_channel_code,
    'allowed_channels', (SELECT jsonb_agg(c ORDER BY c) FROM unnest(p_allowed_channels) c),
    'amount', p_total_amount, 'currency', p_currency,
    'payment_method', p_payment_method, 'items', p_items
  )::text, 'sha256'), 'hex');
$function$
;
ALTER FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) TO "postgres";
CREATE OR REPLACE FUNCTION public.admin_archive_course_module_lesson_v1(p_program_id uuid, p_module_id uuid, p_lesson_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.course_module_lessons%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL OR p_module_id IS NULL OR p_lesson_id IS NULL THEN RAISE EXCEPTION 'Program/module/lesson ID required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Modul induk tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
  SELECT * INTO r FROM public.course_module_lessons WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pelajaran tidak ditemukan atau tidak cocok dengan modul/program' USING ERRCODE='P0002'; END IF;
  UPDATE public.course_module_lessons SET is_published=false,updated_at=clock_timestamp() WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'module_id',r.module_id,'title',r.title,'description',r.description,'video_url',r.video_url,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
END $function$
;
ALTER FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) TO "authenticated";
CREATE OR REPLACE FUNCTION public.admin_archive_course_module_v1(p_program_id uuid, p_module_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.course_modules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL OR p_module_id IS NULL THEN RAISE EXCEPTION 'Program/module ID required' USING ERRCODE='22023'; END IF;
  -- Same parent lock used by lesson saves; no hard deletion or history mutation.
  SELECT * INTO r FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Modul tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
  UPDATE public.course_modules SET is_published=false,updated_at=clock_timestamp() WHERE id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'title',r.title,'description',r.description,'price_idr',r.price_idr,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
END $function$
;
ALTER FUNCTION public.admin_archive_course_module_v1(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_archive_course_module_v1(uuid,uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_archive_course_module_v1(uuid,uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION public.admin_archive_course_module_v1(uuid,uuid) TO "authenticated";
CREATE OR REPLACE FUNCTION public.admin_list_course_modules_v1(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL THEN RAISE EXCEPTION 'Program ID required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.marketing_programs WHERE id=p_program_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program tidak ditemukan' USING ERRCODE='P0002'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.sort_order,m.id),'[]'::jsonb) INTO result FROM (
    SELECT c.id,c.program_id,c.title,c.description,c.price_idr,c.sort_order,c.is_published,c.created_at,c.updated_at,
      (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.sort_order,l.id),'[]'::jsonb) FROM (
        SELECT x.id,x.program_id,x.module_id,x.title,x.description,x.video_url,x.sort_order,x.is_published,x.created_at,x.updated_at
        FROM public.course_module_lessons x WHERE x.module_id=c.id AND x.program_id=p_program_id
      ) l) AS lessons
    FROM public.course_modules c WHERE c.program_id=p_program_id
  ) m;
  RETURN result;
END $function$
;
ALTER FUNCTION public.admin_list_course_modules_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_course_modules_v1(uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_course_modules_v1(uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION public.admin_list_course_modules_v1(uuid) TO "authenticated";
CREATE OR REPLACE FUNCTION public.admin_save_course_module_lesson_v1(p_program_id uuid, p_module_id uuid, p_lesson_id uuid, p_title text, p_description text, p_video_url text, p_sort_order integer, p_is_published boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.course_module_lessons%ROWTYPE; authority text; port text; host text;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  p_title:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  p_description:=nullif(regexp_replace(p_description,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  p_video_url:=nullif(regexp_replace(p_video_url,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  IF p_program_id IS NULL OR p_module_id IS NULL OR p_title IS NULL OR length(p_title) NOT BETWEEN 1 AND 255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_title,'') ch)>255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_description,'') ch)>5000
    OR p_sort_order IS NULL OR p_sort_order NOT BETWEEN 0 AND 1000000 OR p_is_published IS NULL
    OR (p_video_url IS NOT NULL AND ((SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_video_url,'') ch)>2048 OR p_video_url !~* '^https?://([a-z0-9_][a-z0-9_.-]*|\[[0-9a-f:.]+\])(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
      OR p_video_url ~ '[\\[:cntrl:]]')) THEN
    RAISE EXCEPTION 'Invalid lesson payload (title/description/video URL/sort/publication)' USING ERRCODE='22023';
  END IF;
  IF p_video_url IS NOT NULL THEN
    authority:=substring(p_video_url FROM '(?i)^https?://([^/?#]+)');
    port:=substring(authority FROM ':([0-9]+)$');
    IF port IS NOT NULL AND port::integer>65535 THEN RAISE EXCEPTION 'Invalid video URL port' USING ERRCODE='22023'; END IF;
    IF left(authority,1)='[' THEN
      host:=substring(authority FROM '^\[([^]]+)\]');
      BEGIN
        IF family(host::inet)<>6 THEN RAISE EXCEPTION 'Not IPv6'; END IF;
      EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid video URL host' USING ERRCODE='22023'; END;
    ELSE
      host:=rtrim(regexp_replace(authority,':[0-9]+$',''),'.');
      -- WHATWG treats a numeric final label as an IPv4 address, not a domain.
      -- Accept conventional dotted-decimal IPv4 only (no ambiguous octal/hex).
      IF host ~* '(^|\.)([0-9]+|0x[0-9a-f]+)$' THEN
        BEGIN
          IF host !~ '^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$' OR family(host::inet)<>4 THEN
            RAISE EXCEPTION 'Invalid IPv4';
          END IF;
        EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid video URL host' USING ERRCODE='22023'; END;
      END IF;
    END IF;
  END IF;
  -- Lock the parent BEFORE the lesson: serializes with module publish/archive.
  -- Existing invoker trigger still validates publication during INSERT/UPDATE.
  PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Modul induk tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
  IF p_lesson_id IS NULL THEN
    INSERT INTO public.course_module_lessons(program_id,module_id,title,description,video_url,sort_order,is_published)
      VALUES(p_program_id,p_module_id,p_title,p_description,p_video_url,p_sort_order,p_is_published) RETURNING * INTO r;
  ELSE
    PERFORM 1 FROM public.course_module_lessons WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pelajaran tidak ditemukan atau tidak cocok dengan modul/program' USING ERRCODE='P0002'; END IF;
    UPDATE public.course_module_lessons SET title=p_title,description=p_description,video_url=p_video_url,sort_order=p_sort_order,is_published=p_is_published,updated_at=clock_timestamp()
      WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'module_id',r.module_id,'title',r.title,'description',r.description,'video_url',r.video_url,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Urutan pelajaran duplikat dalam modul' USING ERRCODE='23505';
END $function$
;
ALTER FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) TO "postgres";
GRANT EXECUTE ON FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) TO "authenticated";
CREATE OR REPLACE FUNCTION public.admin_save_course_module_v1(p_program_id uuid, p_module_id uuid, p_title text, p_description text, p_price_idr bigint, p_sort_order integer, p_is_published boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.course_modules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  p_title:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  p_description:=nullif(regexp_replace(p_description,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  IF p_program_id IS NULL OR p_title IS NULL OR length(p_title) NOT BETWEEN 1 AND 255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_title,'') ch)>255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_description,'') ch)>5000
    OR p_price_idr IS NULL OR p_price_idr NOT BETWEEN 1 AND 1000000000
    OR p_sort_order IS NULL OR p_sort_order NOT BETWEEN 0 AND 1000000 OR p_is_published IS NULL THEN
    RAISE EXCEPTION 'Invalid module payload (title/description/price/sort/publication)' USING ERRCODE='22023';
  END IF;
  -- Shared program lock prevents deletion, without serializing all authoring operations.
  PERFORM 1 FROM public.marketing_programs WHERE id=p_program_id FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program tidak ditemukan' USING ERRCODE='P0002'; END IF;
  IF p_module_id IS NULL THEN
    INSERT INTO public.course_modules(program_id,title,description,price_idr,sort_order,is_published)
      VALUES(p_program_id,p_title,p_description,p_price_idr,p_sort_order,p_is_published) RETURNING * INTO r;
  ELSE
    PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Modul tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
    UPDATE public.course_modules SET title=p_title,description=p_description,price_idr=p_price_idr,sort_order=p_sort_order,is_published=p_is_published,updated_at=clock_timestamp()
      WHERE id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'title',r.title,'description',r.description,'price_idr',r.price_idr,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Urutan modul duplikat dalam program' USING ERRCODE='23505';
END $function$
;
ALTER FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) TO "postgres";
GRANT EXECUTE ON FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) TO "authenticated";
CREATE OR REPLACE FUNCTION public.assert_canonical_checkout_scope_v1(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  items jsonb;
  ids uuid[];
  total numeric;
  n integer;
  h text;
BEGIN
  SELECT * INTO o FROM public.checkout_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.intent_id IS NULL THEN RAISE EXCEPTION 'Canonical order unavailable'; END IF;
  SELECT * INTO i FROM public.checkout_intents WHERE id = o.intent_id;
  IF NOT FOUND OR i.expected_order_id IS DISTINCT FROM o.id OR
    i.user_id IS DISTINCT FROM o.user_id OR i.program_id::text IS DISTINCT FROM o.program_id OR
    i.order_kind IS DISTINCT FROM o.order_kind OR i.tier_type IS DISTINCT FROM o.tier_type OR
    i.payment_method IS DISTINCT FROM o.payment_method OR i.amount IS DISTINCT FROM o.amount OR
    i.currency IS DISTINCT FROM 'IDR' OR i.gateway_account_id IS NULL OR
    i.channel_code IS NULL OR NOT COALESCE(i.channel_code = ANY(i.allowed_channels_snapshot), false)
  THEN RAISE EXCEPTION 'Contradictory persisted checkout scope'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.checkout_gateway_accounts a
    WHERE a.id = i.gateway_account_id AND a.provider = 'duitku'
      AND a.merchant_code = i.merchant_code AND a.environment = i.environment)
  THEN RAISE EXCEPTION 'Persisted account identity mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM public.checkout_order_items x
    LEFT JOIN public.course_modules m ON m.id = x.module_id
    WHERE x.order_id = o.id AND (x.program_id IS DISTINCT FROM i.program_id
      OR m.program_id IS DISTINCT FROM i.program_id))
  THEN RAISE EXCEPTION 'Cross-program item snapshot'; END IF;
  SELECT count(*), sum(x.price_idr), array_agg(x.module_id ORDER BY x.module_id),
    COALESCE(jsonb_agg(jsonb_build_object('module_id',x.module_id,'program_id',x.program_id,
      'title',x.title,'price_idr',x.price_idr,'sort_order',x.sort_order) ORDER BY x.module_id),'[]'::jsonb)
    INTO n,total,ids,items FROM public.checkout_order_items x WHERE x.order_id = o.id;
  IF i.order_kind = 'modular' THEN
    IF n < 1 OR n > 50 OR ids IS DISTINCT FROM i.item_module_ids OR total IS DISTINCT FROM i.amount::numeric
    THEN RAISE EXCEPTION 'Invalid immutable modular basket'; END IF;
  ELSIF i.order_kind = 'bundle' THEN
    IF n <> 0 OR i.item_module_ids IS DISTINCT FROM '{}'::uuid[]
    THEN RAISE EXCEPTION 'Invalid immutable bundle basket'; END IF;
  ELSE RAISE EXCEPTION 'Invalid order kind'; END IF;
  h := public.compute_canonical_checkout_scope_v1(i.user_id,i.program_id,i.order_kind,i.tier_type,
    i.gateway_account_id,i.merchant_code,i.environment,i.channel_code,i.allowed_channels_snapshot,
    i.amount,i.currency,i.payment_method,o.program_name,o.tier_label,items);
  IF h IS DISTINCT FROM i.scope_hash OR h IS DISTINCT FROM o.scope_hash
  THEN RAISE EXCEPTION 'Persisted scope hash mismatch'; END IF;
  RETURN jsonb_build_object('scope_hash',h,'items',items);
END;
$function$
;
ALTER FUNCTION public.assert_canonical_checkout_scope_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assert_canonical_checkout_scope_v1(uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assert_canonical_checkout_scope_v1(uuid) TO "postgres";
CREATE OR REPLACE FUNCTION public.batch1_can_insert_payment_proof(object_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT auth.uid() IS NOT NULL
 AND object_name ~ ('^'||auth.uid()::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9]{13,}\.(jpg|jpeg|png|webp|pdf)$')
 AND EXISTS (SELECT 1 FROM public.checkout_orders o WHERE o.user_id=auth.uid()
 AND o.id::text=split_part(split_part(object_name,'/',2),'_',1)
 AND o.status IN ('pending','rejected'))
$function$
;
ALTER FUNCTION public.batch1_can_insert_payment_proof(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch1_can_insert_payment_proof(text) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.batch1_can_insert_payment_proof(text) TO "postgres";
GRANT EXECUTE ON FUNCTION public.batch1_can_insert_payment_proof(text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.batch1_can_insert_payment_proof(text) TO "service_role";
CREATE OR REPLACE FUNCTION public.cancel_checkout_intent_v1(p_order_id uuid, p_expected_scope_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller_id uuid;
  v_is_admin boolean;
  v_buyer_id uuid;
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  v public.payment_invoices%ROWTYPE;
  v_invoice_exists boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_expected_scope_hash IS NULL OR p_expected_scope_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid cancellation parameters';
  END IF;

  -- Authority: Non-null authenticated session required unconditionally; no service_role bypass
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user required';
  END IF;

  -- 1. Discover authorized buyer from order
  SELECT user_id INTO v_buyer_id FROM public.checkout_orders WHERE id = p_order_id;
  IF NOT FOUND OR v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Canonical order unavailable';
  END IF;

  -- Canonical admin check via public.users role = 'admin'
  SELECT (role = 'admin') INTO v_is_admin FROM public.users WHERE id = v_caller_id;

  IF v_caller_id IS DISTINCT FROM v_buyer_id AND NOT COALESCE(v_is_admin, false) THEN
    RAISE EXCEPTION 'Unauthorized to cancel this order';
  END IF;

  -- 2. Lock hierarchy: durable buyer -> order -> intent -> invoice
  PERFORM public.lock_checkout_buyer_v1(v_buyer_id);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  IF o.intent_id IS NULL THEN
    RAISE EXCEPTION 'Canonical order intent unavailable';
  END IF;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id = p_order_id FOR UPDATE;
  v_invoice_exists := FOUND;

  -- 3. Scope hash validation
  PERFORM public.assert_canonical_checkout_scope_v1(p_order_id);
  IF p_expected_scope_hash IS DISTINCT FROM o.scope_hash OR p_expected_scope_hash IS DISTINCT FROM i.scope_hash THEN
    RAISE EXCEPTION 'Contradictory cancellation scope hash';
  END IF;

  -- 4. ANY existing invoice returns requires_review, cancelled=false, no mutations
  IF v_invoice_exists THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', v.id
    );
  END IF;

  -- 5. No-invoice idempotent replay check
  IF o.status = 'cancelled' AND i.status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', true,
      'outcome', 'cancelled',
      'replayed', true,
      'invoice_id', NULL
    );
  END IF;

  -- 6. Paid/needs_review cannot be cancelled
  IF o.status IN ('paid', 'needs_review', 'rejected', 'confirmed') OR i.status IN ('completed') THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  -- 7. No-invoice pending order cancellation
  IF o.status = 'pending' AND i.status = 'created' THEN
    UPDATE public.checkout_intents
    SET status = 'cancelled', updated_at = pg_catalog.clock_timestamp()
    WHERE id = i.id;

    UPDATE public.checkout_orders
    SET status = 'cancelled', updated_at = pg_catalog.clock_timestamp()
    WHERE id = o.id;

    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', true,
      'outcome', 'cancelled',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  -- 8. Fallback for expired or unhandled state
  IF o.status = 'expired' OR i.status = 'expired' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  RAISE EXCEPTION 'Contradictory persisted order/intent state (order: %, intent: %)', o.status, i.status;
END;
$function$
;
ALTER FUNCTION public.cancel_checkout_intent_v1(uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cancel_checkout_intent_v1(uuid,text) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cancel_checkout_intent_v1(uuid,text) TO "postgres";
GRANT EXECUTE ON FUNCTION public.cancel_checkout_intent_v1(uuid,text) TO "authenticated";
CREATE OR REPLACE FUNCTION public.create_checkout_intent_v1(p_program_id uuid, p_order_kind text, p_tier_type text, p_module_ids uuid[] DEFAULT NULL::uuid[], p_payment_method text DEFAULT 'duitku'::text, p_channel_code text DEFAULT NULL::text, p_idempotency_key text DEFAULT NULL::text, p_gateway_account_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_buyer_id uuid;
  ids uuid[] := '{}';
  channel text;
  request_key text;
  basket text;
  v_new_intent_id uuid;
  v_new_order_id uuid;
  i public.checkout_intents%ROWTYPE;
  o public.checkout_orders%ROWTYPE;
  a public.checkout_gateway_accounts%ROWTYPE;
  p public.marketing_programs%ROWTYPE;
  t public.marketing_program_tiers%ROWTYPE;
  items jsonb := '[]';
  v_total_amount numeric;
  n integer;
  label text;
  h text;
  replay boolean := false;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL OR p_program_id IS NULL OR p_gateway_account_id IS NULL
  THEN RAISE EXCEPTION 'Authenticated buyer, program and explicit account required'; END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) NOT BETWEEN 16 AND 128
    OR length(p_idempotency_key) > 128 THEN RAISE EXCEPTION 'Invalid request key'; END IF;
  request_key := btrim(p_idempotency_key);
  IF p_order_kind IS NULL OR p_tier_type IS NULL OR NOT (
    (p_order_kind = 'modular' AND p_tier_type = 'junior') OR
    (p_order_kind = 'bundle' AND p_tier_type IN ('expert','complete')))
  THEN RAISE EXCEPTION 'Invalid kind/tier'; END IF;
  IF p_payment_method IS DISTINCT FROM 'duitku'
  THEN RAISE EXCEPTION 'Manual transfer checkout is unsupported pending trusted manual authorization'; END IF;
  IF p_channel_code IS NULL OR p_channel_code !~ '^[A-Z0-9]{2,8}$'
  THEN RAISE EXCEPTION 'Explicit canonical channel required'; END IF;
  channel := p_channel_code;
  IF p_order_kind = 'modular' THEN
    IF p_module_ids IS NULL OR cardinality(p_module_ids) NOT BETWEEN 1 AND 50
      OR array_ndims(p_module_ids) IS DISTINCT FROM 1 OR array_position(p_module_ids,NULL) IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid module selection'; END IF;
    IF cardinality(p_module_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_module_ids) x)
    THEN RAISE EXCEPTION 'Duplicate module selection is rejected'; END IF;
    SELECT array_agg(x ORDER BY x) INTO ids FROM unnest(p_module_ids) x;
  ELSIF p_module_ids IS NOT NULL AND cardinality(p_module_ids) <> 0
  THEN RAISE EXCEPTION 'Bundle cannot select modules'; END IF;
  basket := encode(extensions.digest(jsonb_build_object('buyer',v_buyer_id,'program',p_program_id,
    'kind',p_order_kind,'tier',p_tier_type,'modules',ids,'account',p_gateway_account_id,
    'channel',channel,'method',p_payment_method)::text,'sha256'),'hex');
  PERFORM public.lock_checkout_buyer_v1(v_buyer_id);
  SELECT k.intent_id INTO v_new_intent_id FROM public.checkout_intent_keys k
    WHERE k.user_id = v_buyer_id AND k.idempotency_key = request_key;
  IF FOUND THEN
    SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = v_new_intent_id;
    IF i.active_basket_key IS DISTINCT FROM basket
    THEN RAISE EXCEPTION 'Idempotency key reuse with different parameters is forbidden'; END IF;
    replay := true;
  ELSE
    SELECT * INTO i FROM public.checkout_intents
      WHERE user_id = v_buyer_id AND program_id = p_program_id AND active_basket_key = basket
        AND status IN ('created','invoice_prepared');
    IF FOUND THEN
      v_new_intent_id := i.id;
      INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key)
        VALUES(i.id,v_buyer_id,request_key);
      replay := true;
    END IF;
  END IF;
  IF replay THEN
    SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = i.expected_order_id FOR UPDATE;
    PERFORM 1 FROM public.checkout_intents WHERE id = i.id FOR UPDATE;
    PERFORM public.assert_canonical_checkout_scope_v1(o.id);
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.module_id),'[]'::jsonb)
      INTO items FROM public.checkout_order_items x WHERE x.order_id = o.id;
    RETURN jsonb_build_object('is_idempotent_replay',true,'intent_id',i.id,'order_id',o.id,
      'user_id',i.user_id,'program_id',i.program_id,'order_kind',i.order_kind,'tier_type',i.tier_type,
      'amount',i.amount,'currency',i.currency,'status',o.status,'scope_hash',i.scope_hash,'items',items);
  END IF;
  SELECT * INTO a FROM public.checkout_gateway_accounts
    WHERE id = p_gateway_account_id AND provider = 'duitku' AND is_active;
  IF NOT FOUND OR NOT COALESCE(channel = ANY(a.allowed_channels),false) OR
    EXISTS(SELECT 1 FROM unnest(a.allowed_channels) c WHERE c IS NULL OR c !~ '^[A-Z0-9]{2,8}$') OR
    a.merchant_code IS DISTINCT FROM btrim(a.merchant_code)
  THEN RAISE EXCEPTION 'Account/channel not ready'; END IF;
  SELECT * INTO p FROM public.marketing_programs WHERE id = p_program_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program unavailable'; END IF;
  IF p_order_kind = 'modular' THEN
    SELECT count(*),sum(m.price_idr),COALESCE(jsonb_agg(jsonb_build_object(
      'module_id',m.id,'program_id',m.program_id,'title',m.title,'price_idr',m.price_idr,
      'sort_order',m.sort_order) ORDER BY m.id),'[]'::jsonb) INTO n,v_total_amount,items
      FROM public.course_modules m WHERE m.id = ANY(ids) AND m.program_id = p_program_id AND m.is_published;
    IF n <> cardinality(ids) THEN RAISE EXCEPTION 'Invalid/unpublished module selection'; END IF;
    label := 'Paket Belajar Mandiri';
  ELSE
    SELECT * INTO t FROM public.marketing_program_tiers
      WHERE program_id = p_program_id AND tier_type = p_tier_type AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tier unavailable'; END IF;
    v_total_amount := t.price; label := t.label;
  END IF;
  IF v_total_amount IS NULL OR v_total_amount <= 0 OR v_total_amount > 9007199254740991
  THEN RAISE EXCEPTION 'Positive safe integer total required'; END IF;
  h := public.compute_canonical_checkout_scope_v1(v_buyer_id,p_program_id,p_order_kind,p_tier_type,
    a.id,a.merchant_code,a.environment,channel,a.allowed_channels,v_total_amount::bigint,'IDR',p_payment_method,p.name,label,items);
  v_new_intent_id := extensions.uuid_generate_v4(); v_new_order_id := extensions.uuid_generate_v4();
  INSERT INTO public.checkout_intents(id,user_id,program_id,order_kind,tier_type,item_module_ids,
    idempotency_key,expected_order_id,gateway_account_id,merchant_code,environment,payment_method,
    channel_code,allowed_channels_snapshot,scope_hash,amount,currency,status,active_basket_key)
  VALUES(v_new_intent_id,v_buyer_id,p_program_id,p_order_kind,p_tier_type,ids,request_key,v_new_order_id,
    a.id,a.merchant_code,a.environment,p_payment_method,channel,a.allowed_channels,h,v_total_amount,'IDR','created',basket);
  INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key) VALUES(v_new_intent_id,v_buyer_id,request_key);
  INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,
    payment_method,status,order_kind,scope_hash,intent_id)
  VALUES(v_new_order_id,v_buyer_id,p_program_id::text,p.name,p_tier_type,label,v_total_amount,p_payment_method,'pending',p_order_kind,h,v_new_intent_id);
  INSERT INTO public.checkout_order_items(order_id,module_id,program_id,title,price_idr,sort_order)
  SELECT v_new_order_id,(x->>'module_id')::uuid,p_program_id,x->>'title',(x->>'price_idr')::bigint,
    (x->>'sort_order')::integer FROM jsonb_array_elements(items) x;
  PERFORM public.assert_canonical_checkout_scope_v1(v_new_order_id);
  RETURN jsonb_build_object('is_idempotent_replay',false,'intent_id',v_new_intent_id,'order_id',v_new_order_id,
    'user_id',v_buyer_id,'program_id',p_program_id,'order_kind',p_order_kind,'tier_type',p_tier_type,
    'amount',v_total_amount,'currency','IDR','status','pending','scope_hash',h,'items',items);
END;
$function$
;
ALTER FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) TO "service_role";
CREATE OR REPLACE FUNCTION public.duitku_invoice_binding_v1(p_invoice_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object('contract_version',v.contract_version,'id',v.id,
    'order_id',v.order_id,'user_id',v.user_id,'program_id',v.program_id,
    'merchant_order_id',v.merchant_order_id,'merchant_code',v.merchant_code,
    'environment',v.environment,'currency',v.currency,'amount',v.amount,
    'channel_code',v.channel_code,'scope_hash',v.scope_hash,
    'order_kind',v.order_kind,'tier_type',v.tier_type,'gateway_account_id',v.gateway_account_id,
    'expires_at',to_char(v.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'settlement_event_id',v.settlement_event_id,'outbox_event_id',v.outbox_event_id)
  FROM public.payment_invoices v WHERE v.id = p_invoice_id;
$function$
;
ALTER FUNCTION public.duitku_invoice_binding_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.duitku_invoice_binding_v1(uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.duitku_invoice_binding_v1(uuid) TO "postgres";
CREATE OR REPLACE FUNCTION public.ensure_marketing_profile()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: Autentikasi diperlukan'
      USING ERRCODE = '42501';
  END IF;

  SELECT email,
         COALESCE(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', split_part(email, '@', 1)),
         COALESCE(raw_user_meta_data->>'avatar_url', raw_user_meta_data->>'picture')
  INTO v_email, v_name, v_avatar
  FROM auth.users
  WHERE id = v_uid;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan di sistem autentikasi'
      USING ERRCODE = '42501';
  END IF;

  -- Buat profil di public.users jika belum ada (role dibiarkan NULL untuk calon pembeli)
  INSERT INTO public.users (id, email, full_name, avatar_url, role)
  VALUES (v_uid, v_email, v_name, v_avatar, NULL)
  ON CONFLICT (id) DO NOTHING;

  SELECT role::text INTO v_role FROM public.users WHERE id = v_uid;

  -- Prospek CRM hanya dicatat atau diperbarui untuk calon pembeli (role IS NULL)
  IF v_role IS NULL THEN
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (v_name, v_email, 'web_register', 'new', now())
    ON CONFLICT (email) DO UPDATE SET
      last_activity = now();
  END IF;

  RETURN COALESCE(v_role, 'guest');
END;
$function$
;
ALTER FUNCTION public.ensure_marketing_profile() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ensure_marketing_profile() TO "postgres";
GRANT EXECUTE ON FUNCTION public.ensure_marketing_profile() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.ensure_marketing_profile() TO "service_role";
CREATE OR REPLACE FUNCTION public.get_checkout_gateway_readiness_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_accounts jsonb := '[]'::jsonb;
  v_rec record;
  v_channels text[];
  v_known_channels text[] := ARRAY['BC','M2','VA','I1','B1','BT','A1','AG','NC','BR','S1','DM','BV','SP','NQ','SQ']::text[];
  t record;
  r record;
  f oid;
  role_name text;
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  -- 1. Canonical backend presence, RLS/force, and zero direct mutation privileges on all 12 tables
  FOR t IN SELECT * FROM (VALUES
    ('course_modules'),
    ('course_module_lessons'),
    ('checkout_gateway_accounts'),
    ('checkout_intents'),
    ('checkout_intent_keys'),
    ('checkout_order_items'),
    ('payment_invoices'),
    ('module_access_grants'),
    ('checkout_bundle_grants'),
    ('checkout_settlement_events'),
    ('notification_outbox'),
    ('checkout_gateway_activation')
  ) AS rel(relname) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
      WHERE s.nspname = 'public'
        AND c.relname = t.relname
        AND c.relkind = 'r'
        AND c.relrowsecurity
        AND c.relforcerowsecurity
        AND pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
    ) THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;

    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF pg_catalog.has_table_privilege(role_name, 'public.' || t.relname, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
         pg_catalog.has_any_column_privilege(role_name, 'public.' || t.relname, 'INSERT,UPDATE,REFERENCES') OR
         (t.relname = 'checkout_gateway_activation' AND
           pg_catalog.has_any_column_privilege(role_name, 'public.' || t.relname, 'SELECT')) THEN
        RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
      END IF;
    END LOOP;
  END LOOP;

  -- 2. Safe lesson video_url column: SELECT denied to anon and authenticated
  IF pg_catalog.has_column_privilege('anon', 'public.course_module_lessons', 'video_url', 'SELECT') OR
     pg_catalog.has_column_privilege('authenticated', 'public.course_module_lessons', 'video_url', 'SELECT') THEN
    RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
  END IF;

  -- 3. Comprehensive procedure check: signatures, owners, search_path, single overload, and effective EXECUTE ACL
  FOR r IN SELECT * FROM (VALUES
    ('lock_checkout_buyer_v1', 'uuid', 'private'),
    ('compute_canonical_checkout_scope_v1', 'uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb', 'private'),
    ('assert_canonical_checkout_scope_v1', 'uuid', 'private'),
    ('duitku_invoice_binding_v1', 'uuid', 'private'),
    ('create_checkout_intent_v1', 'uuid,text,text,uuid[],text,text,text,uuid', 'buyer'),
    ('prepare_duitku_invoice_v1', 'uuid,text,text,uuid,timestamptz', 'service'),
    ('record_duitku_invoice_result_v1', 'uuid,jsonb,text,text,jsonb', 'service'),
    ('settle_duitku_invoice_v1', 'uuid,uuid,text,text,bigint,text,text,text,text,text', 'service'),
    ('cancel_checkout_intent_v1', 'uuid,text', 'authenticated_only'),
    ('get_checkout_gateway_readiness_v1', '', 'service'),
    ('guard_canonical_checkout_order_insert', '', 'private'),
    ('guard_canonical_checkout_order_update', '', 'private'),
    ('guard_canonical_checkout_order_delete', '', 'private'),
    ('guard_video_access_canonical_order', '', 'private'),
    ('guard_enrollments_canonical_order', '', 'private'),
    ('guard_course_module_lesson_publication', '', 'private'),
    ('guard_checkout_order_items_immutability', '', 'private'),
    ('guard_checkout_intents_immutability', '', 'private'),
    ('guard_checkout_intent_keys_immutability', '', 'private'),
    ('guard_payment_invoices_immutability', '', 'private'),
    ('guard_module_access_grants_integrity', '', 'private'),
    ('guard_checkout_settlement_events_immutability', '', 'private'),
    ('guard_checkout_gateway_accounts_immutability', '', 'private'),
    ('guard_checkout_gateway_activation_immutability', '', 'private')
  ) AS x(name, args, authority) LOOP
    f := pg_catalog.to_regprocedure('public.' || r.name || '(' || r.args || ')');
    IF f IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid = f
        AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
        AND p.proconfig = ARRAY['search_path=""']
        AND p.prosecdef = (r.name IN (
          'lock_checkout_buyer_v1','assert_canonical_checkout_scope_v1','duitku_invoice_binding_v1',
          'create_checkout_intent_v1','prepare_duitku_invoice_v1','record_duitku_invoice_result_v1',
          'settle_duitku_invoice_v1','cancel_checkout_intent_v1','get_checkout_gateway_readiness_v1',
          'guard_video_access_canonical_order','guard_enrollments_canonical_order'))
        AND p.prorettype = CASE
          WHEN r.name LIKE 'guard_%' THEN 'pg_catalog.trigger'::regtype
          WHEN r.name = 'lock_checkout_buyer_v1' THEN 'pg_catalog.void'::regtype
          WHEN r.name = 'compute_canonical_checkout_scope_v1' THEN 'pg_catalog.text'::regtype
          ELSE 'pg_catalog.jsonb'::regtype END
    ) OR (
      SELECT count(*) FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = r.name
    ) <> 1 THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;

    IF pg_catalog.has_function_privilege('anon', f, 'EXECUTE') OR
       pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer', 'authenticated_only')) OR
       pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer', 'service')) OR
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_proc p,
         LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
         WHERE p.oid = f AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
       ) THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;
  END LOOP;

  -- 4. Eligible operator activation records joined with active gateway accounts
  FOR v_rec IN
    SELECT
      act.id AS activation_id,
      act.gateway_account_id,
      act.merchant_code,
      act.environment,
      act.allowed_channels AS act_channels,
      act.approval_expires_at,
      acc.allowed_channels AS acc_channels
    FROM public.checkout_gateway_activation act
    JOIN public.checkout_gateway_accounts acc ON acc.id = act.gateway_account_id
    WHERE act.enabled IS TRUE
      AND act.approval_expires_at > pg_catalog.clock_timestamp()
      AND pg_catalog.isfinite(act.approval_expires_at)
      AND pg_catalog.isfinite(act.created_at)
      AND length(pg_catalog.btrim(act.operator_evidence)) > 0
      AND length(pg_catalog.btrim(act.engine_evidence)) > 0
      AND length(pg_catalog.btrim(act.browser_evidence)) > 0
      AND length(pg_catalog.btrim(act.provider_evidence)) > 0
      AND acc.provider = 'duitku'
      AND acc.is_active IS TRUE
      AND acc.merchant_code = act.merchant_code
      AND acc.environment = act.environment
    ORDER BY act.created_at ASC, act.id ASC
  LOOP
    -- Ensure channels are non-empty, unique without duplicates, subset of known VA/QRIS codes, and allowed by the gateway account
    IF v_rec.act_channels IS NOT NULL AND cardinality(v_rec.act_channels) > 0
       AND cardinality(v_rec.act_channels) = (SELECT count(DISTINCT c) FROM unnest(v_rec.act_channels) c)
       AND v_rec.act_channels <@ v_known_channels
       AND v_rec.act_channels <@ v_rec.acc_channels THEN
      SELECT array_agg(DISTINCT c ORDER BY c)
      INTO v_channels
      FROM unnest(v_rec.act_channels) c;

      IF v_channels IS NOT NULL AND cardinality(v_channels) > 0 THEN
        v_accounts := v_accounts || jsonb_build_array(jsonb_build_object(
          'gateway_account_id', v_rec.gateway_account_id,
          'merchant_code', v_rec.merchant_code,
          'environment', v_rec.environment,
          'allowed_channels', to_jsonb(v_channels),
          'activation_id', v_rec.activation_id,
          'approval_expires_at', to_char(v_rec.approval_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        ));
      END IF;
    END IF;
  END LOOP;

  IF jsonb_array_length(v_accounts) = 0 THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'ready', false,
      'supported_order_kinds', jsonb_build_array('modular'),
      'accounts', '[]'::jsonb
    );
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'ready', true,
    'supported_order_kinds', jsonb_build_array('modular'),
    'accounts', v_accounts
  );
END;
$function$
;
ALTER FUNCTION public.get_checkout_gateway_readiness_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_checkout_gateway_readiness_v1() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_checkout_gateway_readiness_v1() TO "postgres";
GRANT EXECUTE ON FUNCTION public.get_checkout_gateway_readiness_v1() TO "service_role";
CREATE OR REPLACE FUNCTION public.guard_canonical_checkout_order_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF OLD.order_kind IS NOT NULL OR OLD.intent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Canonical checkout order % cannot be deleted', OLD.id;
  END IF;
  RETURN OLD;
END;
$function$
;
ALTER FUNCTION public.guard_canonical_checkout_order_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_delete() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_delete() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_canonical_checkout_order_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_intent public.checkout_intents%ROWTYPE;
BEGIN
  -- If this is an attempt to create a canonical order
  IF NEW.order_kind IS NOT NULL OR NEW.scope_hash IS NOT NULL OR NEW.intent_id IS NOT NULL THEN
    -- 1. All three canonical identifiers must be present
    IF NEW.order_kind IS NULL OR NEW.scope_hash IS NULL OR NEW.intent_id IS NULL THEN
      RAISE EXCEPTION 'Incomplete canonical order specification: order_kind, scope_hash, and intent_id are required';
    END IF;

    -- 2. Verify matching checkout_intents row
    SELECT * INTO v_intent
    FROM public.checkout_intents
    WHERE id = NEW.intent_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Canonical order references non-existent checkout intent %', NEW.intent_id;
    END IF;

    -- 3. Mutual expected-order link verification
    IF v_intent.expected_order_id IS DISTINCT FROM NEW.id THEN
      RAISE EXCEPTION 'Canonical order id % does not match intent expected_order_id %', NEW.id, v_intent.expected_order_id;
    END IF;

    -- 4. Null-safe equality verification across all core attributes
    IF NEW.user_id IS DISTINCT FROM v_intent.user_id OR
       NEW.program_id IS DISTINCT FROM v_intent.program_id::text OR
       NEW.order_kind IS DISTINCT FROM v_intent.order_kind OR
       NEW.tier_type IS DISTINCT FROM v_intent.tier_type OR
       NEW.amount IS DISTINCT FROM v_intent.amount OR
       NEW.payment_method IS DISTINCT FROM v_intent.payment_method OR
       NEW.scope_hash IS DISTINCT FROM v_intent.scope_hash OR
       NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Canonical order attributes do not match immutable checkout intent snapshot';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_canonical_checkout_order_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_insert() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_insert() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_canonical_checkout_order_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- 1. Prevent legacy-to-canonical promotion
  IF (OLD.order_kind IS NULL AND OLD.intent_id IS NULL) THEN
    IF NEW.order_kind IS NOT NULL OR NEW.scope_hash IS NOT NULL OR NEW.intent_id IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot promote legacy order % to canonical order', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  -- 2. For canonical orders: core attributes are unconditionally immutable (null-safe)
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.program_name IS DISTINCT FROM OLD.program_name OR
     NEW.tier_label IS DISTINCT FROM OLD.tier_label OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.intent_id IS DISTINCT FROM OLD.intent_id OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
    RAISE EXCEPTION 'Cannot mutate immutable canonical order core attributes (id: %)', OLD.id;
  END IF;

  -- 3. Block legacy confirm_checkout_order helper
  IF NEW.status = 'confirmed' OR NEW.confirmed_by IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy confirm_checkout_order cannot confirm canonical order %; use canonical settlement or review', OLD.id;
  END IF;

  -- Mirror is an output of canonical payment/grant/event state, never buyer flags.
  IF NEW.status = 'paid' OR NEW.access_granted IS TRUE THEN
    IF NEW.status IS DISTINCT FROM 'paid' OR NEW.access_granted IS DISTINCT FROM true OR
      NOT EXISTS (SELECT 1 FROM public.payment_invoices v
        JOIN public.checkout_settlement_events e ON e.id = v.settlement_event_id AND e.invoice_id = v.id
        WHERE v.order_id = OLD.id AND v.user_id = OLD.user_id AND v.program_id::text = OLD.program_id
          AND v.scope_hash = OLD.scope_hash AND v.payment_recorded AND v.status = 'paid'
          AND v.fulfillment_status = 'fulfilled' AND e.fulfillment_status = 'fulfilled' AND e.grants_complete
          AND NEW.access_granted_at = v.payment_recorded_at) OR
      EXISTS (SELECT 1 FROM public.checkout_order_items x LEFT JOIN public.module_access_grants g
        ON g.checkout_order_id = x.order_id AND g.module_id = x.module_id
        WHERE x.order_id = OLD.id AND (g.id IS NULL OR g.user_id IS DISTINCT FROM OLD.user_id OR
          g.program_id::text IS DISTINCT FROM OLD.program_id OR NOT g.is_active OR g.expires_at IS NOT NULL))
    THEN RAISE EXCEPTION 'Canonical paid mirror requires exact durable payment/grants/event'; END IF;
  ELSIF NEW.access_granted IS DISTINCT FROM false OR NEW.access_granted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Incomplete canonical payment cannot claim access';
  END IF;

  -- 4. Status transition validation
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'pending' THEN
      IF NEW.status NOT IN ('paid', 'needs_review', 'cancelled', 'expired') THEN
        RAISE EXCEPTION 'Invalid status transition for canonical order %: from pending to %', OLD.id, NEW.status;
      END IF;

      -- Transition to paid requires a complete fulfilled settlement event with verified grants
      IF NEW.status = 'paid' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.checkout_settlement_events
          WHERE order_id = OLD.id AND fulfillment_status = 'fulfilled' AND grants_complete = true
        ) THEN
          RAISE EXCEPTION 'Canonical order % cannot transition to paid without fulfilled canonical settlement event', OLD.id;
        END IF;
      END IF;

      -- Transition to needs_review requires recorded payment or invoice in needs_review
      IF NEW.status = 'needs_review' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.payment_invoices
          WHERE order_id = OLD.id AND (status = 'needs_review' OR fulfillment_status = 'needs_review')
        ) THEN
          RAISE EXCEPTION 'Canonical order % cannot transition to needs_review without verified review invoice record', OLD.id;
        END IF;
      END IF;
    ELSIF OLD.status IN ('paid', 'needs_review') THEN
      RAISE EXCEPTION 'Cannot alter canonical order % status from settled % to %', OLD.id, OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_canonical_checkout_order_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_update() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_update() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_checkout_gateway_accounts_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.checkout_intents WHERE gateway_account_id = OLD.id LIMIT 1) OR
       EXISTS (SELECT 1 FROM public.payment_invoices WHERE gateway_account_id = OLD.id LIMIT 1) THEN
      RAISE EXCEPTION 'checkout_gateway_accounts % cannot be deleted while referenced by active intents or invoices', OLD.id;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.provider IS DISTINCT FROM OLD.provider OR
       NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
       NEW.environment IS DISTINCT FROM OLD.environment OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable checkout gateway account core attributes (id: %)', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.guard_checkout_gateway_accounts_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_gateway_accounts_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_gateway_accounts_immutability() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_checkout_gateway_activation_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_gateway_activation rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- Apply to new approvals too: an invalid immutable enabled row cannot later
  -- be corrected/deleted, so reject duplicates before initial persistence.
  IF cardinality(NEW.allowed_channels) IS DISTINCT FROM (SELECT count(DISTINCT c) FROM unnest(NEW.allowed_channels) c) THEN
    RAISE EXCEPTION 'Duplicate channel code in allowed_channels';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
       NEW.contract_version IS DISTINCT FROM OLD.contract_version OR
       NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
       NEW.environment IS DISTINCT FROM OLD.environment OR
       NEW.allowed_channels IS DISTINCT FROM OLD.allowed_channels OR
       NEW.operator_evidence IS DISTINCT FROM OLD.operator_evidence OR
       NEW.engine_evidence IS DISTINCT FROM OLD.engine_evidence OR
       NEW.browser_evidence IS DISTINCT FROM OLD.browser_evidence OR
       NEW.provider_evidence IS DISTINCT FROM OLD.provider_evidence OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable gateway activation approval binding (id: %)', OLD.id;
    END IF;

    -- Finite expiry cannot be extended on an existing approval record; new approval record required
    IF NEW.approval_expires_at > OLD.approval_expires_at THEN
      RAISE EXCEPTION 'Cannot extend approval expiry on existing record %; new approval record required', OLD.id;
    END IF;

    NEW.updated_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_checkout_gateway_activation_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_gateway_activation_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_gateway_activation_immutability() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_checkout_intent_keys_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_intent_keys rows cannot be deleted (id: %)', OLD.id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_intent_keys rows are strictly immutable (id: %)', OLD.id;
  END IF;
  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.guard_checkout_intent_keys_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_intent_keys_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_intent_keys_immutability() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_checkout_intents_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_intents rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- On UPDATE: core attributes are strictly immutable
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.item_module_ids IS DISTINCT FROM OLD.item_module_ids OR
     NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key OR
     NEW.expected_order_id IS DISTINCT FROM OLD.expected_order_id OR
     NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
     NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
     NEW.environment IS DISTINCT FROM OLD.environment OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method OR
     NEW.channel_code IS DISTINCT FROM OLD.channel_code OR
     NEW.allowed_channels_snapshot IS DISTINCT FROM OLD.allowed_channels_snapshot OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.currency IS DISTINCT FROM OLD.currency OR
     NEW.active_basket_key IS DISTINCT FROM OLD.active_basket_key OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot mutate immutable checkout intent core attributes (id: %)', OLD.id;
  END IF;

  -- Monotonic status transitions only
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('completed', 'cancelled', 'expired') THEN
      RAISE EXCEPTION 'Cannot alter checkout intent % status from terminal state % to %', OLD.id, OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_checkout_intents_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_intents_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_intents_immutability() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_checkout_order_items_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_order_items rows cannot be deleted (order_id: %)', OLD.order_id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_order_items rows are strictly immutable (order_id: %)', OLD.order_id;
  END IF;
  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.guard_checkout_order_items_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_order_items_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_order_items_immutability() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_checkout_settlement_events_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_settlement_events rows cannot be deleted (id: %)', OLD.id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_settlement_events rows are strictly immutable (id: %)', OLD.id;
  END IF;
  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.guard_checkout_settlement_events_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_settlement_events_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_settlement_events_immutability() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_course_module_lesson_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_mod public.course_modules%ROWTYPE;
BEGIN
  SELECT * INTO v_mod
  FROM public.course_modules
  WHERE id = NEW.module_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced course module % not found', NEW.module_id;
  END IF;

  IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
    RAISE EXCEPTION 'Lesson program_id % does not match module program_id %', NEW.program_id, v_mod.program_id;
  END IF;

  IF NEW.is_published = true AND v_mod.is_published = false THEN
    RAISE EXCEPTION 'Cannot publish lesson under unpublished course module %', NEW.module_id;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_course_module_lesson_publication() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_course_module_lesson_publication() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_course_module_lesson_publication() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.checkout_order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.checkout_order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot delete enrollment record bound to canonical order %', OLD.checkout_order_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.checkout_order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.checkout_orders WHERE id = NEW.checkout_order_id;
    IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Canonical checkout orders cannot be linked to LMS batch enrollments; automated batch enrollment is disabled until Task4 explicit benefit authorization (order_id: %)', NEW.checkout_order_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.checkout_order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.checkout_order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot update enrollment record bound to canonical order %', OLD.checkout_order_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_enrollments_canonical_order() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_enrollments_canonical_order() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_enrollments_canonical_order() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_module_access_grants_integrity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
  v_mod public.course_modules%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'module_access_grants rows cannot be deleted (id: %)', OLD.id;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Verify parent order
    SELECT * INTO v_order
    FROM public.checkout_orders
    WHERE id = NEW.checkout_order_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Grant references non-existent checkout order %', NEW.checkout_order_id;
    END IF;

    IF v_order.order_kind IS DISTINCT FROM 'modular' THEN
      RAISE EXCEPTION 'module_access_grants requires order_kind modular (order_id: %)', NEW.checkout_order_id;
    END IF;

    IF v_order.user_id IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'Grant user_id does not match order user_id';
    END IF;

    IF v_order.program_id IS DISTINCT FROM NEW.program_id::text THEN
      RAISE EXCEPTION 'Grant program_id does not match order program_id';
    END IF;

    -- Verify course module and composite program consistency
    SELECT * INTO v_mod
    FROM public.course_modules
    WHERE id = NEW.module_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Grant references non-existent course module %', NEW.module_id;
    END IF;

    IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
      RAISE EXCEPTION 'Grant program_id does not match module program_id';
    END IF;

    -- Verify payment invoice is recorded as paid
    IF NOT EXISTS (
      SELECT 1 FROM public.payment_invoices
      WHERE order_id = NEW.checkout_order_id AND status = 'paid' AND payment_recorded = true
    ) THEN
      RAISE EXCEPTION 'Cannot grant module access: payment is not recorded as paid on invoice for order %', NEW.checkout_order_id;
    END IF;

    -- Verify module was part of the order snapshot
    IF NOT EXISTS (
      SELECT 1 FROM public.checkout_order_items
      WHERE order_id = NEW.checkout_order_id AND module_id = NEW.module_id
    ) THEN
      RAISE EXCEPTION 'Module % was not purchased in checkout order %', NEW.module_id, NEW.checkout_order_id;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.user_id IS DISTINCT FROM OLD.user_id OR
       NEW.program_id IS DISTINCT FROM OLD.program_id OR
       NEW.module_id IS DISTINCT FROM OLD.module_id OR
       NEW.checkout_order_id IS DISTINCT FROM OLD.checkout_order_id OR
       NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable module access grant core attributes (id: %)', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.guard_module_access_grants_integrity() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_module_access_grants_integrity() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_module_access_grants_integrity() TO "postgres";
CREATE OR REPLACE FUNCTION public.guard_payment_invoices_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_invoices rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- Core invoice attributes are strictly immutable
  IF NEW.contract_version IS DISTINCT FROM OLD.contract_version OR
     NEW.id IS DISTINCT FROM OLD.id OR
     NEW.order_id IS DISTINCT FROM OLD.order_id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.merchant_order_id IS DISTINCT FROM OLD.merchant_order_id OR
     NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
     NEW.environment IS DISTINCT FROM OLD.environment OR
     NEW.currency IS DISTINCT FROM OLD.currency OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.channel_code IS DISTINCT FROM OLD.channel_code OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method OR
     NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
     NEW.settlement_event_id IS DISTINCT FROM OLD.settlement_event_id OR
     NEW.outbox_event_id IS DISTINCT FROM OLD.outbox_event_id OR
     NEW.expires_at IS DISTINCT FROM OLD.expires_at OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot mutate immutable payment invoice core attributes (id: %)', OLD.id;
  END IF;

  -- One-time provider_reference binding: once set, can never be altered
  IF OLD.provider_reference IS NOT NULL AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference THEN
    RAISE EXCEPTION 'Cannot mutate established provider_reference (id: %)', OLD.id;
  END IF;

  -- Monotonic payment_recorded: once true, cannot be set to false
  IF OLD.payment_recorded = true AND NEW.payment_recorded = false THEN
    RAISE EXCEPTION 'Cannot un-record recorded payment on invoice %', OLD.id;
  END IF;

  -- Monotonic paid status protection: once paid, status can never be un-paid
  IF OLD.status = 'paid' AND NEW.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Cannot alter settled invoice paid status (id: %)', OLD.id;
  END IF;

  IF NEW.paid_at IS DISTINCT FROM OLD.paid_at THEN
    RAISE EXCEPTION 'No fabricated provider paid timestamp';
  END IF;
  IF OLD.payment_recorded AND (NEW.payment_recorded_at IS DISTINCT FROM OLD.payment_recorded_at OR
    NEW.review_reason IS DISTINCT FROM OLD.review_reason) THEN
    RAISE EXCEPTION 'Recorded payment provenance is immutable';
  END IF;

  -- Terminal fulfillment status immutability
  IF OLD.fulfillment_status IN ('fulfilled', 'needs_review') AND NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    RAISE EXCEPTION 'Cannot alter terminal fulfillment status % on invoice %', OLD.fulfillment_status, OLD.id;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_payment_invoices_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_payment_invoices_immutability() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_payment_invoices_immutability() TO "postgres";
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
ALTER FUNCTION public.guard_users_role() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_users_role() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_users_role() TO "postgres";
GRANT EXECUTE ON FUNCTION public.guard_users_role() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.guard_users_role() TO "service_role";
CREATE OR REPLACE FUNCTION public.guard_video_access_canonical_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot delete video_access record bound to canonical order %', OLD.order_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.checkout_orders WHERE id = NEW.order_id;
    IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Canonical checkout orders cannot be linked to program-wide video_access; automated video_access grant is disabled until Task4 explicit benefit authorization (order_id: %)', NEW.order_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot update video_access record bound to canonical order %', OLD.order_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.guard_video_access_canonical_order() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_video_access_canonical_order() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.guard_video_access_canonical_order() TO "postgres";
CREATE OR REPLACE FUNCTION public.handle_marketing_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.raw_user_meta_data->>'signup_source' = 'marketing' THEN
    -- 1. Buat profil di public.users jika belum ada (role dibiarkan NULL)
    INSERT INTO public.users (id, email, full_name, role)
    VALUES (
      NEW.id,
      NEW.email,
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
      NULL
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. Catat atau perbarui aktivitas prospek CRM marketing dengan source sah
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
      NEW.email,
      'web_register',
      'new',
      now()
    )
    ON CONFLICT (email) DO UPDATE SET
      last_activity = now();
  END IF;
  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.handle_marketing_signup() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.handle_marketing_signup() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.handle_marketing_signup() TO "postgres";
GRANT EXECUTE ON FUNCTION public.handle_marketing_signup() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.handle_marketing_signup() TO "service_role";
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.users (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NULL
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.handle_new_user() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO "postgres";
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO "service_role";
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
$function$
;
ALTER FUNCTION public.lock_checkout_buyer_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.lock_checkout_buyer_v1(uuid) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.lock_checkout_buyer_v1(uuid) TO "postgres";
CREATE OR REPLACE FUNCTION public.prepare_duitku_invoice_v1(p_order_id uuid, p_merchant_order_id text, p_channel_code text, p_gateway_account_id uuid, p_expires_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  buyer uuid;
  o public.checkout_orders%ROWTYPE;
  v_intent public.checkout_intents%ROWTYPE;
  v public.payment_invoices%ROWTYPE;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT user_id INTO buyer FROM public.checkout_orders WHERE id = p_order_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  SELECT * INTO STRICT v_intent FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  PERFORM public.assert_canonical_checkout_scope_v1(o.id);
  IF p_gateway_account_id IS DISTINCT FROM v_intent.gateway_account_id OR
    p_channel_code IS DISTINCT FROM v_intent.channel_code OR p_merchant_order_id IS NULL OR
    p_merchant_order_id IS DISTINCT FROM btrim(p_merchant_order_id) OR length(p_merchant_order_id) NOT BETWEEN 1 AND 50
  THEN RAISE EXCEPTION 'Contradictory invoice request binding'; END IF;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id = o.id FOR UPDATE;
  IF FOUND THEN
    IF p_merchant_order_id IS DISTINCT FROM v.merchant_order_id OR p_expires_at IS DISTINCT FROM v.expires_at
    THEN RAISE EXCEPTION 'Existing/UNKNOWN attempt must reconcile, never mint another charge'; END IF;
    RETURN to_jsonb(v) || jsonb_build_object('created_now', false,'binding',public.duitku_invoice_binding_v1(v.id));
  END IF;
  IF o.status IS DISTINCT FROM 'pending' OR v_intent.status IS DISTINCT FROM 'created' OR
    v_intent.payment_method IS DISTINCT FROM 'duitku' OR p_expires_at IS NULL OR
    p_expires_at <= clock_timestamp() OR p_expires_at > clock_timestamp() + interval '24 hours' OR
    NOT EXISTS(SELECT 1 FROM public.checkout_gateway_accounts a WHERE a.id = v_intent.gateway_account_id
      AND a.is_active AND COALESCE(p_channel_code = ANY(a.allowed_channels),false))
  THEN RAISE EXCEPTION 'Order/account not ready for a new provider attempt'; END IF;
  INSERT INTO public.payment_invoices(order_id,user_id,program_id,merchant_order_id,merchant_code,environment,
    amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,expires_at,status)
  VALUES(o.id,o.user_id,v_intent.program_id,p_merchant_order_id,v_intent.merchant_code,v_intent.environment,
    v_intent.amount,v_intent.channel_code,v_intent.scope_hash,v_intent.order_kind,v_intent.tier_type,
    v_intent.gateway_account_id,p_expires_at,'prepared') RETURNING * INTO v;
  UPDATE public.checkout_intents SET status = 'invoice_prepared',updated_at = clock_timestamp() WHERE id = v_intent.id;
  RETURN to_jsonb(v) || jsonb_build_object('created_now', true,'binding',public.duitku_invoice_binding_v1(v.id));
END;
$function$
;
ALTER FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamp with time zone) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamp with time zone) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamp with time zone) TO "postgres";
GRANT EXECUTE ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamp with time zone) TO "service_role";
CREATE OR REPLACE FUNCTION public.record_duitku_invoice_result_v1(p_invoice_id uuid, p_binding jsonb, p_provider_reference text, p_status text, p_instructions jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.payment_invoices%ROWTYPE;
  buyer uuid;
  oid uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('pending','unknown','failed','needs_review')
  THEN RAISE EXCEPTION 'Invoice creation cannot mark paid or accept an unknown state'; END IF;
  IF p_instructions IS NULL OR jsonb_typeof(p_instructions) IS DISTINCT FROM 'object' OR
    (p_instructions - ARRAY['payment_url','va_number','qr_string']) <> '{}'::jsonb OR
    EXISTS(SELECT 1 FROM jsonb_each(p_instructions) x WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'string'
      OR length(x.value #>> '{}') > 8192)
  THEN RAISE EXCEPTION 'Invalid bounded instruction envelope'; END IF;
  IF p_provider_reference IS NOT NULL AND (p_provider_reference IS DISTINCT FROM btrim(p_provider_reference)
    OR length(p_provider_reference) NOT BETWEEN 1 AND 256)
  THEN RAISE EXCEPTION 'Invalid provider reference'; END IF;
  IF p_status = 'pending' AND p_provider_reference IS NULL
  THEN RAISE EXCEPTION 'Acknowledged provider creation requires verified reference'; END IF;
  SELECT user_id,order_id INTO buyer,oid FROM public.payment_invoices WHERE id = p_invoice_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  PERFORM 1 FROM public.checkout_orders WHERE id = oid FOR UPDATE;
  PERFORM 1 FROM public.checkout_intents WHERE expected_order_id = oid FOR UPDATE;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF p_binding IS DISTINCT FROM public.duitku_invoice_binding_v1(p_invoice_id)
  THEN RAISE EXCEPTION 'Provider result does not bind actual persisted attempt'; END IF;
  PERFORM public.assert_canonical_checkout_scope_v1(oid);
  IF v.provider_reference IS NOT NULL AND p_provider_reference IS NOT NULL AND
    v.provider_reference IS DISTINCT FROM p_provider_reference
  THEN RAISE EXCEPTION 'Contradictory provider reference'; END IF;
  IF v.payment_recorded OR v.status IN ('paid','cancelled','expired','needs_review','failed') THEN
    RETURN to_jsonb(v) || jsonb_build_object('ignored_terminal_result',true,'binding',p_binding);
  END IF;
  UPDATE public.payment_invoices SET provider_reference = COALESCE(provider_reference,p_provider_reference),
    payment_url = COALESCE(p_instructions->>'payment_url',payment_url),
    va_number = COALESCE(p_instructions->>'va_number',va_number),qr_string = COALESCE(p_instructions->>'qr_string',qr_string),
    status = p_status,updated_at = clock_timestamp() WHERE id = p_invoice_id RETURNING * INTO v;
  RETURN to_jsonb(v) || jsonb_build_object('ignored_terminal_result',false,'binding',p_binding);
END;
$function$
;
ALTER FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) TO "postgres";
GRANT EXECUTE ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) TO "service_role";
CREATE OR REPLACE FUNCTION public.settle_duitku_invoice_v1(p_invoice_id uuid, p_order_id uuid, p_merchant_order_id text, p_reference text, p_amount bigint, p_currency text, p_merchant_code text, p_environment text, p_scope_hash text, p_status_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  buyer uuid;
  oid uuid;
  v_invoice public.payment_invoices%ROWTYPE;
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  e public.checkout_settlement_events%ROWTYPE;
  b public.notification_outbox%ROWTYPE;
  x record;
  v_replayed boolean;
  outcome text;
  reason text;
  recorded_at timestamptz;
  expected_payload jsonb;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_status_code IS DISTINCT FROM '00' OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 9007199254740991 OR
    p_invoice_id IS NULL OR p_order_id IS NULL OR p_reference IS NULL OR
    p_reference IS DISTINCT FROM btrim(p_reference) OR length(p_reference) NOT BETWEEN 1 AND 256
  THEN RAISE EXCEPTION 'Strict authoritative success binding required'; END IF;
  SELECT user_id,order_id INTO buyer,oid FROM public.payment_invoices WHERE id = p_invoice_id;
  IF oid IS DISTINCT FROM p_order_id THEN RAISE EXCEPTION 'Invoice/order mismatch'; END IF;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = oid FOR UPDATE;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  SELECT * INTO STRICT v_invoice FROM public.payment_invoices WHERE id = p_invoice_id FOR UPDATE;
  PERFORM public.assert_canonical_checkout_scope_v1(oid);
  IF v_invoice.contract_version IS DISTINCT FROM 1 OR
    v_invoice.user_id IS DISTINCT FROM i.user_id OR v_invoice.program_id IS DISTINCT FROM i.program_id OR
    v_invoice.order_kind IS DISTINCT FROM i.order_kind OR v_invoice.tier_type IS DISTINCT FROM i.tier_type OR
    v_invoice.gateway_account_id IS DISTINCT FROM i.gateway_account_id OR v_invoice.channel_code IS DISTINCT FROM i.channel_code OR
    v_invoice.currency IS DISTINCT FROM i.currency OR v_invoice.amount IS DISTINCT FROM i.amount OR
    v_invoice.merchant_code IS DISTINCT FROM i.merchant_code OR v_invoice.environment IS DISTINCT FROM i.environment OR
    v_invoice.scope_hash IS DISTINCT FROM i.scope_hash OR v_invoice.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR
    v_invoice.amount IS DISTINCT FROM p_amount OR v_invoice.currency IS DISTINCT FROM p_currency OR
    v_invoice.merchant_code IS DISTINCT FROM p_merchant_code OR v_invoice.environment IS DISTINCT FROM p_environment OR
    v_invoice.scope_hash IS DISTINCT FROM p_scope_hash OR
    (v_invoice.provider_reference IS NOT NULL AND v_invoice.provider_reference IS DISTINCT FROM p_reference)
  THEN RAISE EXCEPTION 'Provider payment contradicts persisted invoice scope'; END IF;
  v_replayed := v_invoice.payment_recorded;
  IF v_replayed THEN
    outcome := v_invoice.fulfillment_status; reason := v_invoice.review_reason;
    recorded_at := v_invoice.payment_recorded_at;
    IF outcome NOT IN ('fulfilled','needs_review') OR recorded_at IS NULL
    THEN RAISE EXCEPTION 'Contradictory durable payment provenance'; END IF;
  ELSE
    recorded_at := clock_timestamp();
    outcome := 'fulfilled'; reason := NULL;
    IF i.order_kind = 'bundle' THEN outcome := 'needs_review'; reason := 'explicit_bundle_benefit_authorization_required'; END IF;
    IF v_invoice.status IN ('cancelled','expired','needs_review','failed') OR
      o.status IN ('cancelled','expired','rejected','needs_review') OR i.status IN ('cancelled','expired') OR
      v_invoice.expires_at IS NULL OR v_invoice.expires_at <= recorded_at
    THEN outcome := 'needs_review'; reason := 'late_cancelled_or_review_payment'; END IF;
    UPDATE public.payment_invoices SET provider_reference = COALESCE(provider_reference,p_reference),
      status = 'paid',payment_recorded = true,payment_recorded_at = recorded_at,
      fulfillment_status = outcome,review_reason = reason,updated_at = recorded_at
      WHERE id = p_invoice_id RETURNING * INTO v_invoice;
  END IF;
  IF outcome = 'fulfilled' THEN
    IF i.order_kind IS DISTINCT FROM 'modular' THEN RAISE EXCEPTION 'Invalid fulfilled benefit scope'; END IF;
    FOR x IN SELECT module_id FROM public.checkout_order_items WHERE order_id = oid ORDER BY module_id LOOP
      IF EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id = oid AND g.module_id = x.module_id
        AND (g.user_id IS DISTINCT FROM i.user_id OR g.program_id IS DISTINCT FROM i.program_id OR g.granted_at IS DISTINCT FROM recorded_at))
      THEN RAISE EXCEPTION 'Contradictory grant provenance'; END IF;
      INSERT INTO public.module_access_grants(user_id,program_id,module_id,checkout_order_id,is_active,granted_at,expires_at)
        VALUES(i.user_id,i.program_id,x.module_id,oid,true,recorded_at,NULL)
        ON CONFLICT (checkout_order_id, module_id) DO UPDATE SET is_active = true, expires_at = NULL;
    END LOOP;
    IF EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id = oid AND
      (g.user_id IS DISTINCT FROM i.user_id OR g.program_id IS DISTINCT FROM i.program_id OR NOT g.is_active OR g.expires_at IS NOT NULL OR
      NOT EXISTS(SELECT 1 FROM public.checkout_order_items t WHERE t.order_id = oid AND t.module_id = g.module_id))) OR
      (SELECT count(*) FROM public.module_access_grants WHERE checkout_order_id = oid) IS DISTINCT FROM
      (SELECT count(*) FROM public.checkout_order_items WHERE order_id = oid)
    THEN RAISE EXCEPTION 'Exact grants incomplete'; END IF;
  ELSE
    IF EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id = oid)
    THEN RAISE EXCEPTION 'Review payment has contradictory grants'; END IF;
  END IF;
  -- Stable identities originate in the immutable invoice, so missing local event
  -- and outbox can be rebuilt without inventing another payment or send identity.
  INSERT INTO public.checkout_settlement_events(id,invoice_id,order_id,user_id,program_id,merchant_order_id,reference,
    amount,currency,merchant_code,environment,scope_hash,order_kind,tier_type,fulfillment_status,grants_complete,settled_at)
  VALUES(v_invoice.settlement_event_id,p_invoice_id,oid,i.user_id,i.program_id,p_merchant_order_id,p_reference,
    p_amount,p_currency,p_merchant_code,p_environment,p_scope_hash,i.order_kind,i.tier_type,outcome,outcome='fulfilled',recorded_at)
  ON CONFLICT (invoice_id) DO NOTHING;
  SELECT * INTO STRICT e FROM public.checkout_settlement_events WHERE invoice_id = p_invoice_id;
  IF e.id IS DISTINCT FROM v_invoice.settlement_event_id OR e.order_id IS DISTINCT FROM oid OR e.user_id IS DISTINCT FROM i.user_id OR
    e.program_id IS DISTINCT FROM i.program_id OR e.reference IS DISTINCT FROM p_reference OR e.amount IS DISTINCT FROM p_amount OR
    e.currency IS DISTINCT FROM p_currency OR e.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR e.scope_hash IS DISTINCT FROM p_scope_hash OR
    e.merchant_code IS DISTINCT FROM p_merchant_code OR e.environment IS DISTINCT FROM p_environment OR
    e.order_kind IS DISTINCT FROM i.order_kind OR e.tier_type IS DISTINCT FROM i.tier_type OR
    e.fulfillment_status IS DISTINCT FROM outcome OR e.grants_complete IS DISTINCT FROM (outcome='fulfilled') OR e.settled_at IS DISTINCT FROM recorded_at
  THEN RAISE EXCEPTION 'Contradictory settlement event'; END IF;
  expected_payload := jsonb_build_object('invoice_id',p_invoice_id,'order_id',oid,'fulfillment_status',outcome);
  INSERT INTO public.notification_outbox(id,event_type,event_key,user_id,order_id,invoice_id,channel,recipient,template_key,payload)
  VALUES(v_invoice.outbox_event_id,'payment_settled','settlement:'||p_invoice_id::text,i.user_id,oid,p_invoice_id,
    'in_app',i.user_id::text,'payment_settled_v1',expected_payload)
  ON CONFLICT (event_key) DO NOTHING;
  SELECT * INTO STRICT b FROM public.notification_outbox WHERE event_key = 'settlement:'||p_invoice_id::text;
  IF b.id IS DISTINCT FROM v_invoice.outbox_event_id OR b.user_id IS DISTINCT FROM i.user_id OR b.order_id IS DISTINCT FROM oid OR
    b.invoice_id IS DISTINCT FROM p_invoice_id OR b.event_type IS DISTINCT FROM 'payment_settled' OR b.channel IS DISTINCT FROM 'in_app' OR
    b.recipient IS DISTINCT FROM i.user_id::text OR b.template_key IS DISTINCT FROM 'payment_settled_v1' OR b.payload IS DISTINCT FROM expected_payload
  THEN RAISE EXCEPTION 'Contradictory outbox provenance'; END IF;
  UPDATE public.checkout_orders SET status = CASE WHEN outcome='fulfilled' THEN 'paid' ELSE 'needs_review' END,
    access_granted = outcome='fulfilled',access_granted_at = CASE WHEN outcome='fulfilled' THEN recorded_at ELSE NULL END,
    updated_at = clock_timestamp() WHERE id = oid;
  IF i.status IN ('created','invoice_prepared') THEN
    UPDATE public.checkout_intents SET status = 'completed',updated_at = clock_timestamp() WHERE id = i.id;
  END IF;
  RETURN jsonb_build_object('contract_version',1,'invoice_id',p_invoice_id,'order_id',oid,'user_id',i.user_id,'program_id',i.program_id,
    'merchant_order_id',p_merchant_order_id,'reference',p_reference,'amount',p_amount,'currency',p_currency,
    'merchant_code',p_merchant_code,'environment',p_environment,'scope_hash',p_scope_hash,'order_kind',i.order_kind,'tier_type',i.tier_type,
    'payment_recorded',true,'fulfillment_status',outcome,'grants_complete',outcome='fulfilled','replayed',v_replayed,
    'settlement_event_id',v_invoice.settlement_event_id,'outbox_event_id',v_invoice.outbox_event_id);
END;
$function$
;
ALTER FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) TO "postgres";
GRANT EXECUTE ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) TO "service_role";
CREATE OR REPLACE FUNCTION public.sync_program_session_to_marketing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  UPDATE public.marketing_program_curriculum
  SET
    title = NEW.title,
    description = COALESCE(NEW.description, description),
    duration = COALESCE(NEW.duration, duration),
    video_url = COALESCE(NEW.video_url, video_url),
    preview_video_url = COALESCE(NEW.preview_video_url, preview_video_url),
    sort_order = NEW.order_number,
    updated_at = now()
  WHERE program_session_id = NEW.id;

  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.sync_program_session_to_marketing() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sync_program_session_to_marketing() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sync_program_session_to_marketing() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_program_session_to_marketing() TO "postgres";
GRANT EXECUTE ON FUNCTION public.sync_program_session_to_marketing() TO "anon";
GRANT EXECUTE ON FUNCTION public.sync_program_session_to_marketing() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.sync_program_session_to_marketing() TO "service_role";
CREATE OR REPLACE FUNCTION public.update_marketing_leads_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.update_marketing_leads_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_marketing_leads_updated_at() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.update_marketing_leads_updated_at() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_marketing_leads_updated_at() TO "postgres";
GRANT EXECUTE ON FUNCTION public.update_marketing_leads_updated_at() TO "anon";
GRANT EXECUTE ON FUNCTION public.update_marketing_leads_updated_at() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.update_marketing_leads_updated_at() TO "service_role";
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.update_updated_at_column() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO "postgres";
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO "anon";
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO "service_role";
CREATE OR REPLACE FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid DEFAULT NULL::uuid, p_admin_notes text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.checkout_orders;
  v_lms uuid;
  v_enroll uuid := NULL;
  v_old_tier text;
  v_old_rank int;
  v_new_rank int;
  v_video_tier text;
BEGIN
  -- 1. Validasi akses admin
  IF NOT public.app_is_admin() THEN 
    RAISE EXCEPTION 'Akses ditolak: hanya admin'; 
  END IF;

  -- 2. Ambil data order dan kunci baris untuk transaksi aman (FOR UPDATE)
  SELECT * INTO v_order 
  FROM public.checkout_orders 
  WHERE id = p_order_id 
  FOR UPDATE;

  IF NOT FOUND THEN 
    RAISE EXCEPTION 'Pesanan tidak ditemukan'; 
  END IF;
  IF v_order.status <> 'pending' THEN 
    RAISE EXCEPTION 'Pesanan sudah diproses'; 
  END IF;
  IF v_order.user_id IS NULL THEN 
    RAISE EXCEPTION 'Pesanan tidak memiliki user'; 
  END IF;
  IF v_order.payment_proof_url IS NULL THEN 
    RAISE EXCEPTION 'Bukti bayar belum diunggah'; 
  END IF;

  -- 3. Validasi tier_type pesanan
  IF v_order.tier_type IS NULL OR v_order.tier_type NOT IN ('junior', 'expert', 'complete', 'bootcamp') THEN
    RAISE EXCEPTION 'Tipe tier tidak valid'; 
  END IF;

  -- 4. Penanganan Alur Mentoring / Bootcamp vs Junior (Self Paced)
  IF v_order.tier_type IN ('expert', 'complete', 'bootcamp') THEN
    -- Wajib menyertakan batch_id untuk paket live mentoring
    IF p_batch_id IS NULL THEN
      RAISE EXCEPTION 'Batch kelas harus dipilih untuk paket %', v_order.tier_type;
    END IF;

    -- Validasi pemetaan program marketing ke LMS
    SELECT lms_program_id INTO v_lms 
    FROM public.marketing_programs
    WHERE id::text = v_order.program_id;

    IF v_lms IS NULL THEN 
      RAISE EXCEPTION 'Paket belum dipetakan ke program LMS'; 
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.batches WHERE id = p_batch_id AND program_id = v_lms) THEN
      RAISE EXCEPTION 'Batch tidak sesuai dengan program yang dibeli';
    END IF;

    -- Update role user menjadi 'siswa' jika sebelumnya belum memiliki role
    UPDATE public.users 
    SET role = 'siswa'
    WHERE id = v_order.user_id AND role IS NULL;

    -- Cek apakah user sudah terdaftar di batch ini sebelumnya
    SELECT id, tier INTO v_enroll, v_old_tier 
    FROM public.enrollments
    WHERE user_id = v_order.user_id AND batch_id = p_batch_id;

    IF v_enroll IS NULL THEN
      -- Belum terdaftar: Buat enrollment baru
      INSERT INTO public.enrollments (
        user_id, batch_id, status, enrollment_source, checkout_order_id, tier
      ) VALUES (
        v_order.user_id, p_batch_id, 'aktif', 'marketing', p_order_id, v_order.tier_type
      )
      RETURNING id INTO v_enroll;
    ELSE
      -- Sudah terdaftar: Cek upgrade tier berdasarkan rank
      v_new_rank := CASE v_order.tier_type
                      WHEN 'expert' THEN 2
                      WHEN 'complete' THEN 3
                      WHEN 'bootcamp' THEN 4
                      ELSE 1
                    END;
      v_old_rank := CASE v_old_tier
                      WHEN 'expert' THEN 2
                      WHEN 'complete' THEN 3
                      WHEN 'bootcamp' THEN 4
                      ELSE 1
                    END;

      IF v_new_rank > v_old_rank THEN
        UPDATE public.enrollments
        SET tier = v_order.tier_type
        WHERE id = v_enroll;

        INSERT INTO public.audit_logs (
          user_id, action_type, entity_type, entity_id, old_values, new_values
        ) VALUES (
          auth.uid(),
          'tier_upgrade',
          'enrollment',
          v_enroll,
          jsonb_build_object('tier', v_old_tier),
          jsonb_build_object('tier', v_order.tier_type, 'order_id', p_order_id)
        );
      END IF;
    END IF;

    v_video_tier := 'expert';
  ELSE
    -- Paket Junior (Self Paced): Murni akses video, TIDAK membutuhkan batch atau enrollment LMS
    v_enroll := NULL;
    v_video_tier := 'junior';
  END IF;

  -- 5. Berikan Hak Akses Video di public.video_access (Berlaku untuk SEMUA paket)
  INSERT INTO public.video_access (
    user_id,
    program_id,
    tier,
    order_id,
    granted_by,
    granted_at,
    is_active,
    notes,
    expires_at
  ) VALUES (
    v_order.user_id,
    v_order.program_id,
    v_video_tier,
    p_order_id,
    auth.uid(),
    now(),
    true,
    'Akses otomatis saat konfirmasi pesanan (' || v_order.tier_type || ')',
    p_expires_at
  )
  ON CONFLICT (user_id, program_id) DO UPDATE SET
    tier = CASE 
      WHEN EXCLUDED.tier = 'expert' THEN 'expert' 
      ELSE public.video_access.tier 
    END,
    order_id = EXCLUDED.order_id,
    granted_by = EXCLUDED.granted_by,
    granted_at = now(),
    is_active = true,
    expires_at = COALESCE(EXCLUDED.expires_at, public.video_access.expires_at),
    notes = EXCLUDED.notes;

  -- 6. Update status order menjadi confirmed dan tandai access_granted = true
  UPDATE public.checkout_orders
  SET status = 'confirmed',
      confirmed_by = auth.uid(),
      confirmed_at = now(),
      admin_notes = p_admin_notes,
      access_granted = true,
      access_granted_at = now(),
      updated_at = now()
  WHERE id = p_order_id;

  -- 7. Update status marketing lead jika ada
  IF v_order.lead_id IS NOT NULL THEN
    UPDATE public.marketing_leads
    SET status = 'converted',
        converted_user_id = v_order.user_id,
        converted_at = now(),
        updated_at = now()
    WHERE id = v_order.lead_id;
  END IF;

  -- 8. Kirim notifikasi in-app sesuai tier pesanan
  IF v_order.tier_type = 'junior' THEN
    INSERT INTO public.in_app_notifications (user_id, title, message, action_url)
    VALUES (
      v_order.user_id,
      'Pembayaran Dikonfirmasi!',
      'Akses materi video pembelajaran Anda sudah aktif. Selamat belajar!',
      '/pembeli/kelas-saya'
    );
  ELSE
    INSERT INTO public.in_app_notifications (user_id, title, message, action_url)
    VALUES (
      v_order.user_id,
      'Pembayaran Dikonfirmasi & Batch Aktif',
      'Akun LMS Anda sudah aktif. Silakan masuk ke portal kelas untuk melihat jadwal sesi mentoring.',
      '/siswa'
    );
  END IF;

  -- 9. Catat ke audit_logs
  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, new_values)
  VALUES (
    auth.uid(),
    'confirm',
    'checkout_order',
    p_order_id,
    jsonb_build_object(
      'batch_id', p_batch_id,
      'enrollment_id', v_enroll,
      'tier', v_order.tier_type,
      'video_tier', v_video_tier,
      'expires_at', p_expires_at
    )
  );

  RETURN v_enroll;
END $function$
;
ALTER FUNCTION public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone) FROM PUBLIC,postgres,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone) TO "postgres";
GRANT EXECUTE ON FUNCTION public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone) TO "service_role";
REVOKE ALL ON public."audit_logs" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."audit_logs" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."audit_logs" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."audit_logs" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."audit_logs" TO "service_role";
ALTER TABLE public."audit_logs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."batches" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."batches" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."batches" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."batches" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."batches" TO "service_role";
ALTER TABLE public."batches" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_bundle_grants" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_bundle_grants" TO "postgres";
GRANT SELECT ON TABLE public."checkout_bundle_grants" TO "service_role";
GRANT SELECT ON TABLE public."checkout_bundle_grants" TO "authenticated";
ALTER TABLE public."checkout_bundle_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_bundle_grants" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_gateway_accounts" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_gateway_accounts" TO "postgres";
GRANT SELECT ON TABLE public."checkout_gateway_accounts" TO "service_role";
GRANT SELECT ON TABLE public."checkout_gateway_accounts" TO "authenticated";
ALTER TABLE public."checkout_gateway_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_gateway_accounts" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_gateway_activation" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_gateway_activation" TO "postgres";
ALTER TABLE public."checkout_gateway_activation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_gateway_activation" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_intent_keys" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_intent_keys" TO "postgres";
GRANT SELECT ON TABLE public."checkout_intent_keys" TO "service_role";
GRANT SELECT ON TABLE public."checkout_intent_keys" TO "authenticated";
ALTER TABLE public."checkout_intent_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_intent_keys" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_intents" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_intents" TO "postgres";
GRANT SELECT ON TABLE public."checkout_intents" TO "service_role";
GRANT SELECT ON TABLE public."checkout_intents" TO "authenticated";
ALTER TABLE public."checkout_intents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_intents" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_order_items" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_order_items" TO "postgres";
GRANT SELECT ON TABLE public."checkout_order_items" TO "service_role";
GRANT SELECT ON TABLE public."checkout_order_items" TO "authenticated";
ALTER TABLE public."checkout_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_order_items" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_orders" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_orders" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_orders" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_orders" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_orders" TO "service_role";
ALTER TABLE public."checkout_orders" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."checkout_settlement_events" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."checkout_settlement_events" TO "postgres";
GRANT SELECT ON TABLE public."checkout_settlement_events" TO "service_role";
GRANT SELECT ON TABLE public."checkout_settlement_events" TO "authenticated";
ALTER TABLE public."checkout_settlement_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."checkout_settlement_events" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."course_module_lessons" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."course_module_lessons" TO "postgres";
GRANT SELECT ON TABLE public."course_module_lessons" TO "service_role";
ALTER TABLE public."course_module_lessons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."course_module_lessons" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."course_modules" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."course_modules" TO "postgres";
GRANT SELECT ON TABLE public."course_modules" TO "service_role";
ALTER TABLE public."course_modules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."course_modules" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."enrollments" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."enrollments" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."enrollments" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."enrollments" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."enrollments" TO "service_role";
ALTER TABLE public."enrollments" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."in_app_notifications" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."in_app_notifications" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."in_app_notifications" TO "service_role";
GRANT SELECT ON TABLE public."in_app_notifications" TO "authenticated";
ALTER TABLE public."in_app_notifications" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."marketing_leads" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_leads" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_leads" TO "service_role";
GRANT SELECT,UPDATE,DELETE ON TABLE public."marketing_leads" TO "authenticated";
ALTER TABLE public."marketing_leads" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."marketing_page_views" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_page_views" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_page_views" TO "service_role";
GRANT INSERT ON TABLE public."marketing_page_views" TO "anon";
GRANT INSERT,SELECT ON TABLE public."marketing_page_views" TO "authenticated";
ALTER TABLE public."marketing_page_views" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."marketing_program_curriculum" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_program_curriculum" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_program_curriculum" TO "service_role";
GRANT INSERT,UPDATE,DELETE ON TABLE public."marketing_program_curriculum" TO "authenticated";
ALTER TABLE public."marketing_program_curriculum" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."marketing_program_tiers" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_program_tiers" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_program_tiers" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_program_tiers" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_program_tiers" TO "service_role";
ALTER TABLE public."marketing_program_tiers" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."marketing_programs" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_programs" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_programs" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_programs" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."marketing_programs" TO "service_role";
ALTER TABLE public."marketing_programs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."module_access_grants" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."module_access_grants" TO "postgres";
GRANT SELECT ON TABLE public."module_access_grants" TO "service_role";
GRANT SELECT ON TABLE public."module_access_grants" TO "authenticated";
ALTER TABLE public."module_access_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."module_access_grants" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."notification_outbox" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."notification_outbox" TO "postgres";
GRANT SELECT ON TABLE public."notification_outbox" TO "service_role";
GRANT SELECT ON TABLE public."notification_outbox" TO "authenticated";
ALTER TABLE public."notification_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_outbox" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."payment_accounts" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."payment_accounts" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."payment_accounts" TO "service_role";
GRANT SELECT ON TABLE public."payment_accounts" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE ON TABLE public."payment_accounts" TO "authenticated";
ALTER TABLE public."payment_accounts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."payment_invoices" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."payment_invoices" TO "postgres";
GRANT SELECT ON TABLE public."payment_invoices" TO "service_role";
GRANT SELECT ON TABLE public."payment_invoices" TO "authenticated";
ALTER TABLE public."payment_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_invoices" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public."program_sessions" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."program_sessions" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."program_sessions" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."program_sessions" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."program_sessions" TO "service_role";
ALTER TABLE public."program_sessions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."programs" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."programs" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."programs" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."programs" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."programs" TO "service_role";
ALTER TABLE public."programs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."users" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."users" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."users" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."users" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."users" TO "service_role";
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."video_access" FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."video_access" TO "postgres";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."video_access" TO "anon";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."video_access" TO "authenticated";
GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE public."video_access" TO "service_role";
ALTER TABLE public."video_access" ENABLE ROW LEVEL SECURITY;
GRANT SELECT ("id") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("id") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("module_id") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("module_id") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("program_id") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("program_id") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("title") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("title") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("description") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("description") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("sort_order") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("sort_order") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("is_published") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("is_published") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("created_at") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("created_at") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("updated_at") ON TABLE public."course_module_lessons" TO "anon";
GRANT SELECT ("updated_at") ON TABLE public."course_module_lessons" TO "authenticated";
GRANT SELECT ("id") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("id") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("program_id") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("program_id") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("title") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("title") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("description") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("description") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("price_idr") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("price_idr") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("sort_order") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("sort_order") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("is_published") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("is_published") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("created_at") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("created_at") ON TABLE public."course_modules" TO "authenticated";
GRANT SELECT ("updated_at") ON TABLE public."course_modules" TO "anon";
GRANT SELECT ("updated_at") ON TABLE public."course_modules" TO "authenticated";
GRANT UPDATE ("is_read") ON TABLE public."in_app_notifications" TO "authenticated";
GRANT INSERT ("full_name") ON TABLE public."marketing_leads" TO "anon";
GRANT INSERT ("full_name") ON TABLE public."marketing_leads" TO "authenticated";
GRANT INSERT ("email") ON TABLE public."marketing_leads" TO "anon";
GRANT INSERT ("email") ON TABLE public."marketing_leads" TO "authenticated";
GRANT INSERT ("phone") ON TABLE public."marketing_leads" TO "anon";
GRANT INSERT ("phone") ON TABLE public."marketing_leads" TO "authenticated";
GRANT INSERT ("program_interest") ON TABLE public."marketing_leads" TO "anon";
GRANT INSERT ("program_interest") ON TABLE public."marketing_leads" TO "authenticated";
GRANT INSERT ("source") ON TABLE public."marketing_leads" TO "anon";
GRANT INSERT ("source") ON TABLE public."marketing_leads" TO "authenticated";
GRANT SELECT ("id") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("id") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("program_id") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("program_id") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("title") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("title") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("description") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("description") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("duration") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("duration") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("sort_order") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("sort_order") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("created_at") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("created_at") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("updated_at") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("updated_at") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("preview_video_url") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("preview_video_url") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("access_tiers") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("access_tiers") ON TABLE public."marketing_program_curriculum" TO "authenticated";
GRANT SELECT ("program_session_id") ON TABLE public."marketing_program_curriculum" TO "anon";
GRANT SELECT ("program_session_id") ON TABLE public."marketing_program_curriculum" TO "authenticated";
CREATE POLICY "Allow delete for authenticated users" ON public."audit_logs" AS PERMISSIVE FOR DELETE TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public."audit_logs" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public."audit_logs" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public."audit_logs" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public."batches" AS PERMISSIVE FOR DELETE TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public."batches" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public."batches" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public."batches" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "checkout_bundle_grants_admin_all" ON public."checkout_bundle_grants" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "checkout_bundle_grants_read_own" ON public."checkout_bundle_grants" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "gateway_accounts_admin_read" ON public."checkout_gateway_accounts" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_admin());
CREATE POLICY "checkout_intent_keys_admin_all" ON public."checkout_intent_keys" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "checkout_intent_keys_read_own" ON public."checkout_intent_keys" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "checkout_intents_admin_all" ON public."checkout_intents" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "checkout_intents_read_own" ON public."checkout_intents" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "checkout_order_items_admin_all" ON public."checkout_order_items" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "checkout_order_items_read_own" ON public."checkout_order_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM checkout_orders o
  WHERE ((o.id = checkout_order_items.order_id) AND (o.user_id = auth.uid())))));
CREATE POLICY "orders_admin_all" ON public."checkout_orders" AS PERMISSIVE FOR ALL TO PUBLIC USING ((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role)))));
CREATE POLICY "orders_user_insert" ON public."checkout_orders" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (((user_id = auth.uid()) AND (status = 'pending'::text) AND (confirmed_by IS NULL)));
CREATE POLICY "orders_user_read_own" ON public."checkout_orders" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((user_id = auth.uid()));
CREATE POLICY "orders_user_update_pending" ON public."checkout_orders" AS PERMISSIVE FOR UPDATE TO PUBLIC USING (((user_id = auth.uid()) AND (status = 'pending'::text))) WITH CHECK (((user_id = auth.uid()) AND (status = 'pending'::text) AND (confirmed_by IS NULL)));
CREATE POLICY "settlement_events_admin_read" ON public."checkout_settlement_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_admin());
CREATE POLICY "course_module_lessons_admin_all" ON public."course_module_lessons" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "course_module_lessons_public_read" ON public."course_module_lessons" AS PERMISSIVE FOR SELECT TO PUBLIC USING (((is_published = true) AND (EXISTS ( SELECT 1
   FROM course_modules m
  WHERE ((m.id = course_module_lessons.module_id) AND (m.program_id = course_module_lessons.program_id) AND (m.is_published = true))))));
CREATE POLICY "course_modules_admin_all" ON public."course_modules" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "course_modules_public_read" ON public."course_modules" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((is_published = true));
CREATE POLICY "Allow delete for authenticated users" ON public."enrollments" AS PERMISSIVE FOR DELETE TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public."enrollments" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public."enrollments" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public."enrollments" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "batch1_notifications_read" ON public."in_app_notifications" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "batch1_notifications_read_state" ON public."in_app_notifications" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));
CREATE POLICY "batch1_leads_admin" ON public."marketing_leads" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "batch1_leads_intake" ON public."marketing_leads" AS PERMISSIVE FOR INSERT TO "anon","authenticated" WITH CHECK (true);
CREATE POLICY "batch1_analytics_insert" ON public."marketing_page_views" AS PERMISSIVE FOR INSERT TO "anon","authenticated" WITH CHECK (true);
CREATE POLICY "batch1_analytics_read" ON public."marketing_page_views" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_admin());
CREATE POLICY "batch1_catalog" ON public."marketing_program_curriculum" AS PERMISSIVE FOR SELECT TO "anon","authenticated" USING (true);
CREATE POLICY "batch1_curriculum_admin" ON public."marketing_program_curriculum" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "admin_kelola_marketing_tiers" ON public."marketing_program_tiers" AS PERMISSIVE FOR ALL TO PUBLIC USING ((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role)))));
CREATE POLICY "publik_baca_marketing_tiers" ON public."marketing_program_tiers" AS PERMISSIVE FOR SELECT TO PUBLIC USING (true);
CREATE POLICY "admin_kelola_marketing_programs" ON public."marketing_programs" AS PERMISSIVE FOR ALL TO PUBLIC USING ((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role)))));
CREATE POLICY "publik_baca_marketing_programs" ON public."marketing_programs" AS PERMISSIVE FOR SELECT TO PUBLIC USING (true);
CREATE POLICY "module_access_grants_admin_all" ON public."module_access_grants" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "module_access_grants_read_own" ON public."module_access_grants" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "notification_outbox_admin_read" ON public."notification_outbox" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_admin());
CREATE POLICY "batch1_accounts_admin" ON public."payment_accounts" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "batch1_accounts_read" ON public."payment_accounts" AS PERMISSIVE FOR SELECT TO "anon","authenticated" USING (is_active);
CREATE POLICY "payment_invoices_admin_all" ON public."payment_invoices" AS PERMISSIVE FOR ALL TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "payment_invoices_read_own" ON public."payment_invoices" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "Allow delete for authenticated users" ON public."program_sessions" AS PERMISSIVE FOR DELETE TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public."program_sessions" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public."program_sessions" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public."program_sessions" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public."programs" AS PERMISSIVE FOR DELETE TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public."programs" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public."programs" AS PERMISSIVE FOR SELECT TO "authenticated" USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public."programs" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "users_delete_admin" ON public."users" AS PERMISSIVE FOR DELETE TO "authenticated" USING (app_is_admin());
CREATE POLICY "users_insert_own_or_admin" ON public."users" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((app_is_admin() OR ((id = auth.uid()) AND (role IS NULL))));
CREATE POLICY "users_select_own" ON public."users" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((id = auth.uid()));
CREATE POLICY "users_select_staff" ON public."users" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((app_my_role() = ANY (ARRAY['admin'::user_role, 'mentor'::user_role])));
CREATE POLICY "users_update_admin" ON public."users" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY "users_update_own" ON public."users" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((id = auth.uid())) WITH CHECK (((id = auth.uid()) AND (NOT (role IS DISTINCT FROM app_my_role()))));
CREATE POLICY "Users can read own video access" ON public."video_access" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));
CREATE TRIGGER trg_guard_checkout_gateway_accounts_immutability BEFORE DELETE OR UPDATE ON public.checkout_gateway_accounts FOR EACH ROW EXECUTE FUNCTION guard_checkout_gateway_accounts_immutability();
CREATE TRIGGER trg_guard_checkout_gateway_activation_immutability BEFORE INSERT OR DELETE OR UPDATE ON public.checkout_gateway_activation FOR EACH ROW EXECUTE FUNCTION guard_checkout_gateway_activation_immutability();
CREATE TRIGGER trg_guard_checkout_intent_keys_immutability BEFORE DELETE OR UPDATE ON public.checkout_intent_keys FOR EACH ROW EXECUTE FUNCTION guard_checkout_intent_keys_immutability();
CREATE TRIGGER trg_guard_checkout_intents_immutability BEFORE DELETE OR UPDATE ON public.checkout_intents FOR EACH ROW EXECUTE FUNCTION guard_checkout_intents_immutability();
CREATE TRIGGER trg_guard_checkout_order_items_immutability BEFORE DELETE OR UPDATE ON public.checkout_order_items FOR EACH ROW EXECUTE FUNCTION guard_checkout_order_items_immutability();
CREATE TRIGGER trg_guard_canonical_checkout_order_delete BEFORE DELETE ON public.checkout_orders FOR EACH ROW EXECUTE FUNCTION guard_canonical_checkout_order_delete();
CREATE TRIGGER trg_guard_canonical_checkout_order_insert BEFORE INSERT ON public.checkout_orders FOR EACH ROW EXECUTE FUNCTION guard_canonical_checkout_order_insert();
CREATE TRIGGER trg_guard_canonical_checkout_order_update BEFORE UPDATE ON public.checkout_orders FOR EACH ROW EXECUTE FUNCTION guard_canonical_checkout_order_update();
CREATE TRIGGER update_checkout_orders_updated_at BEFORE UPDATE ON public.checkout_orders FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_guard_checkout_settlement_events_immutability BEFORE DELETE OR UPDATE ON public.checkout_settlement_events FOR EACH ROW EXECUTE FUNCTION guard_checkout_settlement_events_immutability();
CREATE TRIGGER trg_guard_course_module_lesson_publication BEFORE INSERT OR UPDATE ON public.course_module_lessons FOR EACH ROW EXECUTE FUNCTION guard_course_module_lesson_publication();
CREATE TRIGGER trg_guard_enrollments_canonical_order BEFORE INSERT OR DELETE OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION guard_enrollments_canonical_order();
CREATE TRIGGER trg_marketing_leads_updated_at BEFORE UPDATE ON public.marketing_leads FOR EACH ROW EXECUTE FUNCTION update_marketing_leads_updated_at();
CREATE TRIGGER trg_guard_module_access_grants_integrity BEFORE INSERT OR DELETE OR UPDATE ON public.module_access_grants FOR EACH ROW EXECUTE FUNCTION guard_module_access_grants_integrity();
CREATE TRIGGER trg_guard_payment_invoices_immutability BEFORE DELETE OR UPDATE ON public.payment_invoices FOR EACH ROW EXECUTE FUNCTION guard_payment_invoices_immutability();
CREATE TRIGGER trg_sync_program_session_to_marketing AFTER UPDATE OF title, description, order_number, video_url, preview_video_url, duration ON public.program_sessions FOR EACH ROW EXECUTE FUNCTION sync_program_session_to_marketing();
CREATE TRIGGER guard_users_role_trg BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION guard_users_role();
CREATE TRIGGER trg_guard_video_access_canonical_order BEFORE INSERT OR DELETE OR UPDATE ON public.video_access FOR EACH ROW EXECUTE FUNCTION guard_video_access_canonical_order();
