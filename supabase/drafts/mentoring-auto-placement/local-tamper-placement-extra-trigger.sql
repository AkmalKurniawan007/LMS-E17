CREATE TRIGGER zz_extra BEFORE INSERT ON public.checkout_bundle_placements_v2 FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2();
