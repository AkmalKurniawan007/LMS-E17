\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'mentoring_admin_synthetic' OR current_setting('listen_addresses') <> '' THEN
    RAISE EXCEPTION 'REFUSED: fixture requires its socket-only disposable database';
  END IF;
END
$$;
SET TIME ZONE 'UTC';
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TYPE public.user_role AS ENUM ('admin', 'mentor', 'siswa');
CREATE TYPE public.enrollment_status AS ENUM ('aktif', 'nonaktif', 'lulus', 'tidak_lulus', 'mengundurkan_diri');
CREATE TABLE public.users (id uuid PRIMARY KEY, role public.user_role);
CREATE TABLE public.programs (id uuid PRIMARY KEY);
CREATE TABLE public.marketing_programs (lms_program_id uuid REFERENCES public.programs (id));
CREATE TABLE public.batches (
  id uuid PRIMARY KEY, program_id uuid REFERENCES public.programs (id), start_date date,
  end_date date, timezone varchar DEFAULT 'WIB', status varchar NOT NULL DEFAULT 'akan_datang'
);
CREATE TABLE public.batch_mentors (
  batch_id uuid REFERENCES public.batches (id), mentor_id uuid REFERENCES public.users (id),
  PRIMARY KEY (batch_id, mentor_id)
);
CREATE TABLE public.sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, batch_id uuid REFERENCES public.batches (id),
  order_number integer NOT NULL CHECK (order_number BETWEEN 1 AND 10), title varchar NOT NULL,
  session_type varchar DEFAULT 'offline', status text DEFAULT 'not_started', scheduled_at timestamptz,
  start_time time, end_time time, meeting_link text, meeting_link_status varchar DEFAULT 'pending',
  started_at timestamptz, ended_at timestamptz
);
CREATE TABLE public.enrollments (batch_id uuid REFERENCES public.batches (id), status public.enrollment_status);
-- Exercise explicit ACLs even on an installation with Supabase-style default grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, anon, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated, anon, service_role;

INSERT INTO public.users VALUES
  ('00000000-0000-0000-0000-000000000001', 'admin'),
  ('00000000-0000-0000-0000-000000000002', 'mentor'),
  ('00000000-0000-0000-0000-000000000003', 'siswa');
INSERT INTO public.programs VALUES ('10000000-0000-0000-0000-000000000001');
INSERT INTO public.batches (id, program_id, start_date, end_date, timezone) VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', current_date, current_date + 8, 'WITA'),
  ('20000000-0000-0000-0000-000000000002', null, null, null, 'WIB');
INSERT INTO public.marketing_programs VALUES ('10000000-0000-0000-0000-000000000001');
INSERT INTO public.batch_mentors VALUES ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
INSERT INTO public.sessions (batch_id, order_number, title, session_type, scheduled_at, start_time, end_time, meeting_link, meeting_link_status)
SELECT '20000000-0000-0000-0000-000000000001', n, 'Sesi ' || n, 'online',
  (current_date + n)::timestamp AT TIME ZONE 'UTC', '10:00', '11:00', 'https://meet.example.test/synthetic', 'approved'
FROM generate_series(1, 4) AS n;
INSERT INTO public.sessions (batch_id, order_number, title, session_type, status) VALUES
  ('20000000-0000-0000-0000-000000000001', 5, 'Materi', 'offline', 'not_started'),
  ('20000000-0000-0000-0000-000000000001', 6, 'Proyek Akhir [Sistem]', 'online', 'not_started'),
  ('20000000-0000-0000-0000-000000000001', 7, 'Batal', 'online', 'cancelled');
INSERT INTO public.enrollments VALUES
  ('20000000-0000-0000-0000-000000000001', 'aktif'),
  ('20000000-0000-0000-0000-000000000001', 'aktif'),
  ('20000000-0000-0000-0000-000000000001', 'nonaktif');
