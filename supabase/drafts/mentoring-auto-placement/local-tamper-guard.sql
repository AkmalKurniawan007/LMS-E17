-- Simulates an installed guard that drifted from the captured baseline: the draft must fail closed.
CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $g$
BEGIN
  RETURN NEW; -- drifted
END $g$;
