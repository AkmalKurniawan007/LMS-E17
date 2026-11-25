-- DESTRUCTIVE DUMMY DATABASE ONLY. Invoked exclusively by local-test.cjs safeguards.
DROP SCHEMA IF EXISTS public CASCADE;
DROP SCHEMA IF EXISTS storage CASCADE;
DROP SCHEMA IF EXISTS auth CASCADE;
CREATE SCHEMA public;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='supabase_storage_admin') THEN CREATE ROLE supabase_storage_admin NOLOGIN; END IF;
END $$;
ALTER ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public,auth,storage TO anon,authenticated,service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TYPE public.user_role AS ENUM ('admin','mentor','siswa');
CREATE TABLE public.users(id uuid PRIMARY KEY,role public.user_role);
CREATE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT FROM public.users WHERE id=auth.uid() AND role='admin') $$;
-- Match the actual production helper ACL, not PostgreSQL's PUBLIC EXECUTE default.
REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO authenticated,service_role;
CREATE FUNCTION public.app_is_lms_member() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE public.marketing_programs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),slug text,name text,lms_program_id uuid,sessions_count int,updated_at timestamptz);
CREATE TABLE public.program_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),program_id uuid,order_number int,title text,description text,format text,video_url text,preview_video_url text,duration text);
CREATE TABLE public.marketing_program_curriculum(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),program_id uuid,title text,description text,duration text,sort_order int,created_at timestamptz DEFAULT now(),updated_at timestamptz,video_url text,preview_video_url text,access_tiers text[],program_session_id uuid);
CREATE TABLE public.marketing_leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),full_name text,email text UNIQUE,phone text,program_interest text,source text,status text DEFAULT 'new',notes text,converted_user_id uuid,converted_at timestamptz,last_activity timestamptz DEFAULT now(),created_at timestamptz DEFAULT now(),updated_at timestamptz);
CREATE TABLE public.checkout_orders(id uuid PRIMARY KEY,user_id uuid,lead_id uuid,program_id text,tier_type text,order_kind text,amount numeric,status text,payment_proof_url text,created_at timestamptz);
CREATE VIEW public.marketing_leads_crm AS SELECT l.*,o.amount FROM public.marketing_leads l LEFT JOIN public.checkout_orders o ON o.lead_id=l.id;
CREATE TABLE public.payment_accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_number text,is_active boolean);
CREATE TABLE public.marketing_page_views(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),path text,user_id uuid,session_id text);
CREATE TABLE public.in_app_notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,title text,message text,action_url text,is_read boolean DEFAULT false,created_at timestamptz DEFAULT now());
CREATE TABLE storage.buckets(id text PRIMARY KEY,public boolean);
INSERT INTO storage.buckets VALUES ('payment-proofs',false),('materials',true);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,owner uuid);
ALTER TABLE public.marketing_program_curriculum ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_page_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.in_app_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
-- The pinned runner creates all 40 policies from the coordinator's exact
-- production-policy-metadata.json (read-only catalog data, no customer rows).
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon,authenticated,service_role;
-- Actual storage owner and client DML grants differ from public tables.
ALTER TABLE storage.objects OWNER TO supabase_storage_admin;
GRANT ALL ON storage.objects TO postgres WITH GRANT OPTION;
GRANT ALL ON storage.objects TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated;
-- The runner supplies the real historical sync body, without its guard.
