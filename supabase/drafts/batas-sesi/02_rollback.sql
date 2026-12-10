-- Hanya aman jika belum ada nomor urut > 10; jika ada, ALTER gagal dan tidak ada perubahan.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.sessions DROP CONSTRAINT sessions_order_number_check,
  ADD CONSTRAINT sessions_order_number_check CHECK (order_number >= 1 AND order_number <= 10);
ALTER TABLE public.program_sessions DROP CONSTRAINT program_sessions_order_number_check,
  ADD CONSTRAINT program_sessions_order_number_check CHECK (order_number >= 1 AND order_number <= 10);
COMMIT;
