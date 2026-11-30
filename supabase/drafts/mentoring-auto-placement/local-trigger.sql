-- Installed trigger name/events as in the repo midtrans-gateway fixture; attached after the baseline guard loads.
CREATE TRIGGER trg_guard_enrollments_canonical_order BEFORE INSERT OR DELETE OR UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_enrollments_canonical_order();
