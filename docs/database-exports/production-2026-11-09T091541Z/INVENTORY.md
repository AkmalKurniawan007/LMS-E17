# Database Schema Inventory

> **REFERENCE EXPORT ONLY**
> Non-executable production catalog reference export.
> Captured at: `2026-11-09T09:18:50.173562` | Server: `17.6` | Reader: `supabase_read_only_user` | Scope: `public schema and storage policies; catalog metadata only; not pg_dump`

## Status
**COMPLETE** within the collected sections: no routine definitions were withheld. This is not a complete database dump; see the scope limitations and README.md.

## Capture Scope & Limitations
- **Included**: `public` application schema catalog objects, Storage RLS policies (`storage.objects`), and Storage table RLS flags.
- **Excluded**:
  - `auth` schema internal definitions, triggers, and accounts.
  - Storage objects / bucket file contents and binary row data.
  - Database-wide system objects, cluster settings, and server credentials.
  - All application business data rows (strictly zero table data rows captured).
- **Execution Notice**: This catalog export is purely for structural auditing and documentation. All definitions in `schema-reference.sql` are rendered as inert SQL comments and are NOT executable as migrations or restore scripts.

## Collector Summary Verification
| Section / Metric | Export Count | Collector Stated Count | Status |
|:---|---:|---:|:---:|
| Tables | 46 | 46 | ✓ Match |
| Table Columns | 387 | 387 | ✓ Match |
| Table Constraints | 142 | — | Count only |
| Indexes | 92 | — | Count only |
| Routines (Functions/Procedures) | 14 | 14 | ✓ Match |
| Triggers (Public non-internal) | 5 | — | Count only |
| Views | 1 | — | Count only |
| Enums | 9 | — | Count only |
| Domains | 0 | — | Count only |
| Sequences | 0 | — | Count only |
| RLS Policies (Public) | 155 | 155 | ✓ Match |
| RLS Policies (Storage) | 28 | 28 | ✓ Match |
| RLS Policies (Total) | 183 | — | Count only |
| Storage RLS Objects | 10 | — | Count only |
| Grants | 1573 | — | Count only |
| Default Privileges | 96 | — | Count only |
| Extensions | 5 | — | Count only |
| External Dependencies | 1 | — | Count only |

## Tables Inventory
| Table Name | Kind | Columns | Constraints | Indexes | Triggers | Policies | RLS Enabled | Force RLS |
|:---|:---|---:|---:|---:|---:|---:|:---:|:---:|
| `public._bak_users_policies_20260930` | r | 9 | 0 | 0 | 0 | 0 | YES | NO |
| `public.attendance_tokens` | r | 5 | 4 | 4 | 0 | 4 | YES | NO |
| `public.attendances` | r | 6 | 5 | 3 | 0 | 4 | YES | NO |
| `public.audit_logs` | r | 8 | 2 | 2 | 0 | 4 | YES | NO |
| `public.batch_mentors` | r | 2 | 3 | 2 | 0 | 4 | YES | NO |
| `public.batch_weight_requests` | r | 10 | 4 | 1 | 0 | 4 | YES | NO |
| `public.batches` | r | 11 | 2 | 1 | 0 | 4 | YES | NO |
| `public.broadcasts` | r | 6 | 2 | 1 | 0 | 2 | YES | NO |
| `public.bulk_import_jobs` | r | 6 | 3 | 1 | 0 | 4 | YES | NO |
| `public.certificates` | r | 11 | 6 | 6 | 0 | 4 | YES | NO |
| `public.chat_participants` | r | 4 | 3 | 1 | 0 | 3 | YES | NO |
| `public.chat_rooms` | r | 5 | 2 | 1 | 0 | 2 | YES | NO |
| `public.checkout_orders` | r | 20 | 4 | 1 | 1 | 4 | YES | NO |
| `public.enrollments` | r | 10 | 6 | 5 | 0 | 4 | YES | NO |
| `public.global_settings` | r | 3 | 2 | 1 | 0 | 2 | YES | NO |
| `public.helpdesk_messages` | r | 6 | 3 | 1 | 0 | 3 | YES | NO |
| `public.helpdesk_tickets` | r | 6 | 3 | 1 | 0 | 4 | YES | NO |
| `public.in_app_notifications` | r | 7 | 2 | 2 | 0 | 4 | YES | NO |
| `public.manual_grades` | r | 8 | 4 | 2 | 0 | 4 | YES | NO |
| `public.marketing_content` | r | 6 | 3 | 2 | 1 | 2 | YES | NO |
| `public.marketing_leads` | r | 13 | 5 | 6 | 1 | 2 | YES | NO |
| `public.marketing_page_views` | r | 5 | 1 | 1 | 0 | 2 | YES | NO |
| `public.marketing_program_curriculum` | r | 12 | 3 | 3 | 0 | 2 | YES | NO |
| `public.marketing_program_tiers` | r | 13 | 4 | 3 | 0 | 2 | YES | NO |
| `public.marketing_programs` | r | 17 | 4 | 4 | 0 | 2 | YES | NO |
| `public.material_progress` | r | 5 | 4 | 3 | 0 | 4 | YES | NO |
| `public.materials` | r | 7 | 2 | 2 | 0 | 4 | YES | NO |
| `public.messages` | r | 5 | 3 | 1 | 0 | 2 | YES | NO |
| `public.payment_accounts` | r | 11 | 3 | 1 | 0 | 2 | YES | NO |
| `public.portfolio_projects` | r | 14 | 4 | 1 | 0 | 4 | YES | NO |
| `public.portfolios` | r | 6 | 4 | 4 | 0 | 4 | YES | NO |
| `public.program_materials` | r | 7 | 2 | 1 | 0 | 4 | YES | NO |
| `public.program_quiz_questions` | r | 7 | 2 | 1 | 0 | 4 | YES | NO |
| `public.program_quizzes` | r | 7 | 2 | 1 | 0 | 4 | YES | NO |
| `public.program_sessions` | r | 11 | 3 | 1 | 1 | 4 | YES | NO |
| `public.program_tasks` | r | 6 | 2 | 1 | 0 | 4 | YES | NO |
| `public.programs` | r | 5 | 1 | 1 | 0 | 4 | YES | NO |
| `public.quiz_attempts` | r | 7 | 3 | 2 | 0 | 4 | YES | NO |
| `public.quiz_questions` | r | 7 | 2 | 2 | 0 | 4 | YES | NO |
| `public.quizzes` | r | 8 | 2 | 2 | 0 | 4 | YES | NO |
| `public.session_unlocks` | r | 7 | 5 | 1 | 0 | 4 | YES | NO |
| `public.sessions` | r | 17 | 3 | 2 | 0 | 4 | YES | NO |
| `public.task_submissions` | r | 9 | 5 | 3 | 0 | 4 | YES | NO |
| `public.tasks` | r | 8 | 2 | 2 | 0 | 4 | YES | NO |
| `public.users` | r | 14 | 3 | 3 | 1 | 6 | YES | NO |
| `public.video_access` | r | 10 | 5 | 2 | 0 | 1 | YES | NO |

## Views Inventory
| View Name | Kind | Owner | Columns |
|:---|:---|:---|---:|
| `public.marketing_leads_crm` | v | `postgres` | 19 |

## Sequences Inventory
| Sequence Name | Type | Owner | Owned By Column | Cycle |
|:---|:---|:---|:---|:---:|
| *(none - sequence state excluded)* | — | — | — | — |

## Enums Inventory
| Enum Name | Labels Count | Labels |
|:---|---:|:---|
| `public.attendance_source` | 5 | `qr`, `manual`, `qr_scan`, `manual_override`, `roll_call_online` |
| `public.certificate_status` | 2 | `valid`, `revoked` |
| `public.chat_room_type` | 2 | `direct`, `group` |
| `public.enrollment_status` | 7 | `aktif`, `lulus`, `tidak lulus`, `mengundurkan diri`, `tidak_lulus`, `mengundurkan_diri`, `nonaktif` |
| `public.material_type` | 8 | `video`, `pdf`, `link`, `slide`, `image`, `video_embed`, `zip`, `youtube` |
| `public.question_type` | 3 | `multiple_choice`, `true_false`, `short_answer` |
| `public.session_format` | 2 | `online`, `offline` |
| `public.user_role` | 3 | `admin`, `mentor`, `siswa` |
| `public.weight_request_status` | 3 | `pending`, `approved`, `rejected` |

## Row Level Security Policies Inventory
### Application / Public Policies (155)
| Policy Name | Table | Command | Permissive | Roles |
|:---|:---|:---|:---|:---|
| `Allow delete for authenticated users` | `attendance_tokens` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `attendance_tokens` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `attendance_tokens` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `attendance_tokens` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `attendances` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `attendances` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `attendances` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `attendances` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `audit_logs` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `audit_logs` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `audit_logs` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `audit_logs` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `batch_mentors` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `batch_mentors` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `batch_mentors` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `batch_mentors` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `batch_weight_requests` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `batch_weight_requests` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `batch_weight_requests` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `batch_weight_requests` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `batches` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `batches` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `batches` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `batches` | UPDATE | YES | authenticated |
| `Admins can insert broadcasts` | `broadcasts` | INSERT | YES | PUBLIC |
| `Admins can view broadcasts` | `broadcasts` | SELECT | YES | PUBLIC |
| `Allow delete for authenticated users` | `bulk_import_jobs` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `bulk_import_jobs` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `bulk_import_jobs` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `bulk_import_jobs` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `certificates` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `certificates` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `certificates` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `certificates` | UPDATE | YES | authenticated |
| `Users can add themselves to rooms (via server)` | `chat_participants` | INSERT | YES | PUBLIC |
| `Users can update their own last_read_at` | `chat_participants` | UPDATE | YES | PUBLIC |
| `Users can view all participants` | `chat_participants` | SELECT | YES | PUBLIC |
| `Users can create rooms` | `chat_rooms` | INSERT | YES | PUBLIC |
| `Users can view rooms they are in` | `chat_rooms` | SELECT | YES | PUBLIC |
| `orders_admin_all` | `checkout_orders` | ALL | YES | PUBLIC |
| `orders_user_insert` | `checkout_orders` | INSERT | YES | PUBLIC |
| `orders_user_read_own` | `checkout_orders` | SELECT | YES | PUBLIC |
| `orders_user_update_pending` | `checkout_orders` | UPDATE | YES | PUBLIC |
| `Allow delete for authenticated users` | `enrollments` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `enrollments` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `enrollments` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `enrollments` | UPDATE | YES | authenticated |
| `Admins can update global settings` | `global_settings` | UPDATE | YES | PUBLIC |
| `Authenticated users can read global settings` | `global_settings` | SELECT | YES | PUBLIC |
| `Admins have full access to messages` | `helpdesk_messages` | ALL | YES | PUBLIC |
| `Users can create messages for their tickets` | `helpdesk_messages` | INSERT | YES | PUBLIC |
| `Users can view messages for their tickets` | `helpdesk_messages` | SELECT | YES | PUBLIC |
| `Admins have full access to tickets` | `helpdesk_tickets` | ALL | YES | PUBLIC |
| `Users can create tickets` | `helpdesk_tickets` | INSERT | YES | PUBLIC |
| `Users can update their own tickets` | `helpdesk_tickets` | UPDATE | YES | PUBLIC |
| `Users can view their own tickets` | `helpdesk_tickets` | SELECT | YES | PUBLIC |
| `Allow delete for authenticated users` | `in_app_notifications` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `in_app_notifications` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `in_app_notifications` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `in_app_notifications` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `manual_grades` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `manual_grades` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `manual_grades` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `manual_grades` | UPDATE | YES | authenticated |
| `marketing_content_admin_write` | `marketing_content` | ALL | YES | PUBLIC |
| `marketing_content_public_read` | `marketing_content` | SELECT | YES | PUBLIC |
| `admin_full_access_marketing_leads` | `marketing_leads` | ALL | YES | authenticated |
| `public_insert_marketing_leads` | `marketing_leads` | INSERT | YES | anon, authenticated |
| `Allow admin to select page views` | `marketing_page_views` | SELECT | YES | PUBLIC |
| `Allow anon insert page views` | `marketing_page_views` | INSERT | YES | PUBLIC |
| `admin_kelola_marketing_curriculum` | `marketing_program_curriculum` | ALL | YES | PUBLIC |
| `publik_baca_marketing_curriculum` | `marketing_program_curriculum` | SELECT | YES | PUBLIC |
| `admin_kelola_marketing_tiers` | `marketing_program_tiers` | ALL | YES | PUBLIC |
| `publik_baca_marketing_tiers` | `marketing_program_tiers` | SELECT | YES | PUBLIC |
| `admin_kelola_marketing_programs` | `marketing_programs` | ALL | YES | PUBLIC |
| `publik_baca_marketing_programs` | `marketing_programs` | SELECT | YES | PUBLIC |
| `Allow delete for authenticated users` | `material_progress` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `material_progress` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `material_progress` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `material_progress` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `materials` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `materials` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `materials` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `materials` | UPDATE | YES | authenticated |
| `Users can read messages in their rooms` | `messages` | SELECT | YES | PUBLIC |
| `Users can send messages to their rooms` | `messages` | INSERT | YES | PUBLIC |
| `Enable all access for authenticated users` | `payment_accounts` | ALL | YES | authenticated |
| `Enable read access for all` | `payment_accounts` | SELECT | YES | PUBLIC |
| `Users can create their own portfolio_projects` | `portfolio_projects` | INSERT | YES | PUBLIC |
| `Users can delete their draft portfolio_projects` | `portfolio_projects` | DELETE | YES | PUBLIC |
| `Users can update their portfolio_projects` | `portfolio_projects` | UPDATE | YES | PUBLIC |
| `Users can view portfolio_projects` | `portfolio_projects` | SELECT | YES | PUBLIC |
| `Allow delete for authenticated users` | `portfolios` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `portfolios` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `portfolios` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `portfolios` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `program_materials` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `program_materials` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `program_materials` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `program_materials` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `program_quiz_questions` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `program_quiz_questions` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `program_quiz_questions` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `program_quiz_questions` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `program_quizzes` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `program_quizzes` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `program_quizzes` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `program_quizzes` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `program_sessions` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `program_sessions` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `program_sessions` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `program_sessions` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `program_tasks` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `program_tasks` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `program_tasks` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `program_tasks` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `programs` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `programs` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `programs` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `programs` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `quiz_attempts` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `quiz_attempts` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `quiz_attempts` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `quiz_attempts` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `quiz_questions` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `quiz_questions` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `quiz_questions` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `quiz_questions` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `quizzes` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `quizzes` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `quizzes` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `quizzes` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `session_unlocks` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `session_unlocks` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `session_unlocks` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `session_unlocks` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `sessions` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `sessions` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `sessions` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `sessions` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `task_submissions` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `task_submissions` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `task_submissions` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `task_submissions` | UPDATE | YES | authenticated |
| `Allow delete for authenticated users` | `tasks` | DELETE | YES | authenticated |
| `Allow insert for authenticated users` | `tasks` | INSERT | YES | authenticated |
| `Allow select for authenticated users` | `tasks` | SELECT | YES | authenticated |
| `Allow update for authenticated users` | `tasks` | UPDATE | YES | authenticated |
| `users_delete_admin` | `users` | DELETE | YES | authenticated |
| `users_insert_own_or_admin` | `users` | INSERT | YES | authenticated |
| `users_select_own` | `users` | SELECT | YES | authenticated |
| `users_select_staff` | `users` | SELECT | YES | authenticated |
| `users_update_admin` | `users` | UPDATE | YES | authenticated |
| `users_update_own` | `users` | UPDATE | YES | authenticated |
| `Users can read own video access` | `video_access` | SELECT | YES | authenticated |

### Storage Policies (28)
| Policy Name | Table | Command | Permissive | Roles |
|:---|:---|:---|:---|:---|
| `Allow authenticated delete from avatars` | `objects` | DELETE | YES | authenticated |
| `Allow authenticated delete from bulk-imports` | `objects` | DELETE | YES | authenticated |
| `Allow authenticated delete from certificates` | `objects` | DELETE | YES | authenticated |
| `Allow authenticated delete from materials` | `objects` | DELETE | YES | authenticated |
| `Allow authenticated delete from portfolio-assets` | `objects` | DELETE | YES | authenticated |
| `Allow authenticated delete from task-submissions` | `objects` | DELETE | YES | authenticated |
| `Allow authenticated read from avatars` | `objects` | SELECT | YES | authenticated |
| `Allow authenticated read from bulk-imports` | `objects` | SELECT | YES | authenticated |
| `Allow authenticated read from certificates` | `objects` | SELECT | YES | authenticated |
| `Allow authenticated read from materials` | `objects` | SELECT | YES | authenticated |
| `Allow authenticated read from portfolio-assets` | `objects` | SELECT | YES | authenticated |
| `Allow authenticated read from task-submissions` | `objects` | SELECT | YES | authenticated |
| `Allow authenticated update in avatars` | `objects` | UPDATE | YES | authenticated |
| `Allow authenticated update in certificates` | `objects` | UPDATE | YES | authenticated |
| `Allow authenticated update in materials` | `objects` | UPDATE | YES | authenticated |
| `Allow authenticated update in portfolio-assets` | `objects` | UPDATE | YES | authenticated |
| `Allow authenticated update in task-submissions` | `objects` | UPDATE | YES | authenticated |
| `Allow authenticated upload to avatars` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated upload to bulk-imports` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated upload to certificates` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated upload to materials` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated upload to portfolio-assets` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated upload to task-submissions` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated uploads` | `objects` | INSERT | YES | authenticated |
| `Allow authenticated view` | `objects` | SELECT | YES | authenticated |
| `Allow public read from avatars` | `objects` | SELECT | YES | anon |
| `Allow public read from certificates` | `objects` | SELECT | YES | anon |
| `Allow public read from portfolio-assets` | `objects` | SELECT | YES | anon |

### Storage RLS Objects (10)
| Object Name | RLS Enabled | Force RLS |
|:---|:---:|:---:|
| `storage.bucket_lifecycle_states` | YES | NO |
| `storage.buckets` | YES | NO |
| `storage.buckets_analytics` | YES | NO |
| `storage.buckets_vectors` | YES | NO |
| `storage.lifecycle_abandoned_artifacts` | YES | NO |
| `storage.migrations` | YES | NO |
| `storage.objects` | YES | NO |
| `storage.s3_multipart_uploads` | YES | NO |
| `storage.s3_multipart_uploads_parts` | YES | NO |
| `storage.vector_indexes` | YES | NO |

## Routines Inventory (14)
| Routine Identity | Owner | Definition Status |
|:---|:---|:---|
| `public.app_is_admin()` | `postgres` | PRESENT |
| `public.app_is_lms_member()` | `postgres` | PRESENT |
| `public.app_my_role()` | `postgres` | PRESENT |
| `public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone)` | `postgres` | PRESENT |
| `public.ensure_marketing_profile()` | `postgres` | PRESENT |
| `public.generate_certificate_number(p_program_code character varying, p_batch_number integer)` | `postgres` | PRESENT |
| `public.get_user_role(user_id uuid)` | `postgres` | PRESENT |
| `public.guard_users_role()` | `postgres` | PRESENT |
| `public.handle_marketing_signup()` | `postgres` | PRESENT |
| `public.handle_new_user()` | `postgres` | PRESENT |
| `public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text)` | `postgres` | PRESENT |
| `public.sync_program_session_to_marketing()` | `postgres` | PRESENT |
| `public.update_marketing_leads_updated_at()` | `postgres` | PRESENT |
| `public.update_updated_at_column()` | `postgres` | PRESENT |

