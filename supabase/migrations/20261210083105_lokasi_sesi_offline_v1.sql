-- Adds offline-session location columns. Nullable, no default: existing rows stay NULL (valid).
-- No grant/policy changes: table-level grants and RLS already cover new columns.
-- Second run fails cleanly: ADD COLUMN (no IF NOT EXISTS) errors and the transaction rolls back.
-- Maps URL regex (POSIX ARE), https only, allowed hosts, optional path/query without whitespace:
--   ^https://(maps\.app\.goo\.gl|goo\.gl/maps|maps\.google\.com|(www\.)?google\.com/maps)([/?][^[:space:]]*)?$
BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.sessions
  ADD COLUMN location_type text,
  ADD COLUMN location_name text,
  ADD COLUMN location_maps_url text;

ALTER TABLE public.sessions
  ADD CONSTRAINT sessions_location_type_check
    CHECK (location_type IS NULL OR location_type IN ('kantor','luar')),
  ADD CONSTRAINT sessions_location_offline_only_check
    CHECK ((location_type IS NULL AND location_name IS NULL AND location_maps_url IS NULL)
           OR COALESCE(session_type = 'offline', false)),
  ADD CONSTRAINT sessions_location_shape_check
    CHECK ((location_type IS NULL AND location_name IS NULL AND location_maps_url IS NULL)
        OR (location_type = 'kantor' AND location_name IS NULL AND location_maps_url IS NULL)
        OR (location_type = 'luar'
            AND location_name IS NOT NULL AND char_length(location_name) <= 200 AND btrim(location_name) <> ''
            AND location_maps_url IS NOT NULL)),
  ADD CONSTRAINT sessions_location_maps_url_check
    CHECK (location_maps_url IS NULL
        OR (char_length(location_maps_url) <= 2048
            AND location_maps_url ~ '^https://(maps\.app\.goo\.gl|goo\.gl/maps|maps\.google\.com|(www\.)?google\.com/maps)([/?][^[:space:]]*)?$'));
COMMIT;
