-- Rollback. WARNING: DROP COLUMN permanently deletes all saved location values
-- (location_type/name/maps_url). Not safe once the app has stored locations you need.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.sessions
  DROP CONSTRAINT sessions_location_maps_url_check,
  DROP CONSTRAINT sessions_location_shape_check,
  DROP CONSTRAINT sessions_location_offline_only_check,
  DROP CONSTRAINT sessions_location_type_check,
  DROP COLUMN location_maps_url,
  DROP COLUMN location_name,
  DROP COLUMN location_type;
COMMIT;
