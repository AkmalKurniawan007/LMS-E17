# Produksi — baseline chat (baca-saja koordinator, 3 Des 2026)

Tidak ada: `app_can_access_chat_room(uuid,boolean)`, `get_or_create_direct_chat_room(uuid)`, fungsi lain bernama *chat*/*room*. Tidak ada trigger pada batches, batch_mentors, chat_rooms, chat_participants. enrollments punya 1 trigger: `trg_guard_enrollments_canonical_order` → `guard_enrollments_canonical_order()` (definisi di bawah).

## Tabel (owner postgres, RLS ON ketiganya)
- `chat_rooms(id uuid PK default gen_random_uuid(), type public.chat_room_type NOT NULL [direct,group], name text, batch_id uuid FK batches(id) ON DELETE CASCADE, created_at timestamptz default now())`
- `chat_participants(room_id uuid NOT NULL FK chat_rooms ON DELETE CASCADE, user_id uuid NOT NULL FK users ON DELETE CASCADE, joined_at timestamptz default now(), last_read_at timestamptz default now(); PK(room_id,user_id))`
- `messages(id uuid PK default gen_random_uuid(), room_id uuid FK chat_rooms ON DELETE CASCADE, sender_id uuid FK users ON DELETE CASCADE, content text NOT NULL, created_at timestamptz default now())`
- Indeks: hanya PK.
- ACL tabel (ketiganya): `{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}`; tidak ada ACL kolom.
- batches/batch_mentors/enrollments ACL: `{postgres=arwdDxtm/postgres,anon=arwdm/postgres,authenticated=arwdm/postgres,service_role=arwdDxtm/postgres}`.
- `batch_mentors(batch_id uuid, mentor_id uuid; PK(batch_id,mentor_id); FK batches, users)`; kebijakan: `lms_scope_admin` ALL app_is_admin(); `lms_scope_batch_read` SELECT app_can_view_batch(batch_id).
- `batches` kolom: id, program_id, name varchar, start_date, end_date, timezone varchar, quiz_weight, task_weight, created_at, status varchar, certificate_template_url.
- `enrollments` kolom: id, user_id, batch_id, status public.enrollment_status [aktif, lulus, tidak lulus, mengundurkan diri, tidak_lulus, mengundurkan_diri, nonaktif], status_reason, final_grade, attendance_percentage, created_at, enrollment_source, checkout_order_id, tier text.
- `public.user_role` enum: admin, mentor, siswa (users.role boleh NULL).

## Kebijakan chat persis (semua role `{public}`, PERMISSIVE)
| tabel | nama | cmd | USING | WITH CHECK |
|---|---|---|---|---|
| chat_participants | Users can add themselves to rooms (via server) | INSERT | NULL | `(auth.uid() IS NOT NULL)` |
| chat_participants | Users can update their own last_read_at | UPDATE | `(user_id = auth.uid())` | NULL |
| chat_participants | Users can view all participants | SELECT | `true` | NULL |
| chat_rooms | Users can create rooms | INSERT | NULL | `(auth.uid() IS NOT NULL)` |
| chat_rooms | Users can view rooms they are in | SELECT | `(EXISTS ( SELECT 1\n   FROM chat_participants\n  WHERE ((chat_participants.room_id = chat_rooms.id) AND (chat_participants.user_id = auth.uid()))))` | NULL |
| messages | Users can read messages in their rooms | SELECT | `(EXISTS ( SELECT 1\n   FROM chat_participants\n  WHERE ((chat_participants.room_id = messages.room_id) AND (chat_participants.user_id = auth.uid()))))` | NULL |
| messages | Users can send messages to their rooms | INSERT | NULL | `((sender_id = auth.uid()) AND (EXISTS ( SELECT 1\n   FROM chat_participants\n  WHERE ((chat_participants.room_id = messages.room_id) AND (chat_participants.user_id = auth.uid())))))` |

## Realtime
Publication `supabase_realtime` ada (puballtables=false, insert=true) dan **tidak memuat tabel apa pun** saat ini (tidak ada `public.messages`).

## Data
11 batch; 4 tanpa ruang grup; tidak ada grup ganda per batch; semua grup punya batch_id; tidak ada ruang direct dengan batch_id. Ruang: 4 direct (6 pesan), 7 group (7 pesan); pesan terakhir 8 Okt 2026.

## Helper (semua owner postgres, ACL `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`)
```sql
CREATE OR REPLACE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
$function$;
CREATE OR REPLACE FUNCTION public.app_my_role() RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select u.role from public.users u where u.id = auth.uid()
$function$;
CREATE OR REPLACE FUNCTION public.app_is_active_student(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $function$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'aktif'
  );
$function$;
CREATE OR REPLACE FUNCTION public.app_is_graduated_student(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $function$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'lulus'
  );
$function$;
CREATE OR REPLACE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $function$
  SELECT public.app_my_role() = 'mentor' AND EXISTS (
    SELECT FROM public.batch_mentors m WHERE m.batch_id = p_batch_id AND m.mentor_id = auth.uid()
  );
$function$;
CREATE OR REPLACE FUNCTION public.app_can_manage_batch(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT public.app_is_admin() OR public.app_is_assigned_mentor(p_batch_id);
$function$;
CREATE OR REPLACE FUNCTION public.app_can_view_batch(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT public.app_can_manage_batch(p_batch_id) OR public.app_is_active_student(p_batch_id) OR public.app_is_graduated_student(p_batch_id);
$function$;
```

## guard_enrollments_canonical_order (ACL `{postgres=X/postgres}`, SECURITY DEFINER, search_path '')
Trigger BEFORE pada enrollments yang memverifikasi penempatan pembayaran (izin `mentoring_consume_placement_permit_v1`, `midtrans_placement_valid_v2`). Trigger chat baru harus AFTER, tidak mengubah baris enrollments, dan tidak boleh membuat INSERT/UPDATE enrollments gagal (bungkus dengan penanganan error yang aman atau buat sederhana dan pasti berhasil). Definisi lengkap: lihat `supabase/drafts/mentoring-auto-placement/prod-baseline/guard_enrollments_canonical_order.sql` (tidak perlu dimuat untuk tes chat bila fixture tidak memakai placement).

## Catatan tangkapan ulang `md5(prosrc)` (baca-saja, fix round 2)

Dua badan helper asli memakai CRLF sebelum dan sesudah baris `select`, walau blok Markdown di atas memakai LF. Koordinator mencatat `app_is_admin()` = `900fe66c6d1834ba4e84da55a3222be8` dan `app_my_role()` = `6e4f6dff524d133049614584659709d5`. Tiga hash helper lain tetap sama. Fixture memakai escape `\r\n` untuk menyimpan byte CRLF tanpa mengubah akhir baris file.
