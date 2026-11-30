CREATE OR REPLACE FUNCTION public.midtrans_placement_valid_v2(p_order uuid, p_enrollment uuid, p_user uuid, p_batch uuid, p_tier text, p_original uuid, p_source text)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$ SELECT true $$;
