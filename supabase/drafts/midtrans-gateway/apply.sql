-- UNAPPLIED; psql only. Explicit operator approval required for any non-dummy apply.
\set ON_ERROR_STOP on
BEGIN;
\ir 00_preflight.sql
\ir 01_schema.sql
\ir 02_checkout.sql
\ir 03_settlement.sql
\ir 04_lifecycle.sql
COMMIT;
