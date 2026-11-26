-- Kuis reguler dinilai di server.
-- Kode: src/app/(lms)/(dashboard)/siswa/quiz/quiz-actions.ts (getRegularQuizQuestions, submitQuizAttempt)
-- membaca kunci jawaban dan menulis quiz_attempts memakai service role. Migrasi ini menutup jalur
-- langsung dari browser: siswa tidak lagi bisa SELECT quiz_questions.correct_answer atau
-- INSERT/UPDATE/DELETE quiz_attempts sendiri.
--
-- Catatan: kuis BNSP (bnsp-actions.ts) juga memakai service role, jadi tidak terdampak.
-- Pembuat soal mentor (quiz-builder-client.tsx) tetap jalan karena mentor masih boleh CRUD soal.
-- BELUM diterapkan ke database mana pun. Uji di staging dulu.

begin;

-- 1. Dua submit bersamaan tidak boleh memakai nomor percobaan yang sama.
--    Server action menghitung attempt_number = jumlah percobaan + 1; indeks ini membuat
--    submit kedua gagal (23505) sehingga max_retries tidak bisa dilewati lewat race.
create unique index if not exists quiz_attempts_quiz_user_attempt_key
  on public.quiz_attempts (quiz_id, user_id, attempt_number);

-- 2. quiz_questions: hanya admin & mentor yang membaca/menulis langsung.
drop policy if exists "Allow select for authenticated users" on public.quiz_questions;
drop policy if exists "Allow insert for authenticated users" on public.quiz_questions;
drop policy if exists "Allow update for authenticated users" on public.quiz_questions;
drop policy if exists "Allow delete for authenticated users" on public.quiz_questions;

create policy quiz_questions_staff_select on public.quiz_questions
  for select to authenticated
  using (public.app_my_role() in ('admin', 'mentor'));
create policy quiz_questions_staff_insert on public.quiz_questions
  for insert to authenticated
  with check (public.app_my_role() in ('admin', 'mentor'));
create policy quiz_questions_staff_update on public.quiz_questions
  for update to authenticated
  using (public.app_my_role() in ('admin', 'mentor'))
  with check (public.app_my_role() in ('admin', 'mentor'));
create policy quiz_questions_staff_delete on public.quiz_questions
  for delete to authenticated
  using (public.app_my_role() in ('admin', 'mentor'));

-- 3. quiz_attempts: siswa hanya membaca miliknya sendiri; penulisan hanya lewat server (service role)
--    atau admin.
drop policy if exists "Allow select for authenticated users" on public.quiz_attempts;
drop policy if exists "Allow insert for authenticated users" on public.quiz_attempts;
drop policy if exists "Allow update for authenticated users" on public.quiz_attempts;
drop policy if exists "Allow delete for authenticated users" on public.quiz_attempts;

create policy quiz_attempts_read on public.quiz_attempts
  for select to authenticated
  using (user_id = auth.uid() or public.app_my_role() in ('admin', 'mentor'));
create policy quiz_attempts_admin_insert on public.quiz_attempts
  for insert to authenticated
  with check (public.app_is_admin());
create policy quiz_attempts_admin_update on public.quiz_attempts
  for update to authenticated
  using (public.app_is_admin())
  with check (public.app_is_admin());
create policy quiz_attempts_admin_delete on public.quiz_attempts
  for delete to authenticated
  using (public.app_is_admin());

commit;
