# Marketing Video Integration & Public Video Leak Closure Audit

## Executive Summary
Audit and integration documentation for closing structural public video leaks and securing marketing learner video playback in LMS E17 staging.

## 1. Vulnerability Root Causes
1. **Direct Browser Curriculum Wildcard Reads**: `ClientPage.tsx` executed client-side `supabase.from('marketing_program_curriculum').select('*')`, leaking private `video_url` columns directly into browser memory.
2. **Global Mentor & Arbitrary Enrollment Bypass**: `/kelas/[programId]/page.tsx` unconditionally granted access to any user with `role === 'mentor'` across all programs, and any student with an active enrollment in any unrelated program.
3. **Public Landing Video Fallback**: Public program detail page `/program/[slug]` and `ProgramCurriculumGallery.tsx` projected `curriculum(*)` and attempted to play `video_url` directly on the public marketing site.
4. **Additive Table Privileges in PostgreSQL**: Default table ACLs in Supabase grant ALL 8 PG17 table privileges to `PUBLIC`, `anon`, and `authenticated`. Combined with policy `publik_baca_marketing_curriculum` (`USING (true)`), direct `SELECT video_url` was structurally exposed.

## 2. Remediation Architecture

### 2.1 Server-Side Authorization (`src/lib/marketing-learning.server.ts`)
- **Strict Role Verification**: Canonical `role` resolved directly from `public.users` table (never `user_metadata`).
- **Admin Override**: `role === 'admin'` grants full administrative playback.
- **Role Null Buyers Supported**: Unassigned buyers (`role: null` or `'siswa'`) validated via purchase records.
- **Assigned Mentors Only**: Mentors verified against `batches.mentor_id` or `batch_mentors` for the specific marketing program's LMS blueprint. Unassigned mentors fail closed.
- **Program-Bound LMS Enrollments**: Students verified against active enrollments in batches matching `marketing_programs.lms_program_id`. Cross-program enrollments denied.
- **Legacy Video Access**: Valid unexpired `video_access` records and confirmed/paid `checkout_orders` respected (including legacy `junior` tier).
- **Modular Commerce Rights**: Active unexpired `module_access_grants` verified with composite binding against confirmed/paid parent checkout orders.
- **Archived Module Availability**: Module archival (`course_modules.is_published = false`) does not silently revoke access to published lessons for legitimate buyers.
- **Draft Lessons Gating**: Lessons with `is_published = false` are denied to ordinary buyers (admin only).
- **Access Tiers Enforcement**: Lower tiers (`junior`) strictly blocked from videos restricted to higher tiers (`['expert', 'complete']`).
- **Fail-Closed Receipts**: Corrupt, malformed, missing, or DB-error receipts on parent orders fail closed with status 500.

### 2.2 Learner Player & Actions
- **Safe Syllabus DTO**: `getMarketingLearnerSyllabus` emits `SafeLearnerModuleDTO` and `SafeLearnerCurriculumItemDTO` with zero `video_url` exposure.
- **Server Action Engine**: `fetchAuthorizedVideoAction` in `actions.ts` authoritatively authorizes playback on the server and returns a single private video URL for the exact requested lesson.
- **Player UI States (`ClientPage.tsx`)**: Distinct states for loading, locked, empty/preparing, error, and authorized playback. No raw preview fallback as paid proof.
- **Localized Redirects**: Anonymous access redirected to `/${locale}/pembeli/login?next=/kelas/${programId}`.

### 2.3 Buyer Class Management (`pembeli/kelas-saya/page.tsx`)
- Integrated `module_access_grants` query with strict parent `checkout_orders` status gating (`confirmed` or `paid`).
- Renders dedicated modular learning cards with module count badges.
- Pending orders strictly isolated to confirmation sections; never mistaken for active class access.

### 2.4 Controlled Public Projections
- `getActiveMarketingPrograms`: Explicit column projection on `marketing_programs` and `marketing_program_curriculum`, omitting `video_url`.
- `getAllMarketingPrograms`: Private admin reader migrated to controlled service client (`createAdminClient()`) after authoritative `verifyMarketingAdmin` check.
- `ProgramDetailPage`: Explicit safe column projection omitting `video_url`.

### 2.5 SQL Patch (`docs/staging/STAGING_MARKETING_VIDEO_READ_PATCH.sql`)
- **Status**: DRAFT ONLY - NOT APPLIED TO DATABASE.
- Narrowly revokes table-level `SELECT` from `PUBLIC`, `anon`, and `authenticated`.
- Grants column-level `SELECT` on safe catalog columns only (strictly excluding `video_url`).
- Preserves full table access for `service_role` and `postgres`.
- Preserves authenticated admin writes (`INSERT`, `UPDATE`, `DELETE`) under existing admin RLS policies.
- Includes pre-execution drift gate verifying table existence, ownership (`postgres`), and RLS state.

## 3. Verification & Test Results
- `tests/marketing-learning-access.test.cjs`: **24 passing tests** (pure helpers, role gates, modular rights, receipt validation, lesson playback).
- `tests/marketing-video-projection.test.cjs`: **11 passing tests** (safe action projections, catalog DTO sanitization, AST/static inspection, SQL draft validation).
- `tests/marketing-security.test.cjs`: **42 passing tests** (regression suite clean).
- Total new test coverage: **35 passing tests**.

## 4. Limitations & Remaining Database/Runtime Gates
1. **Unapplied SQL Patch**: `docs/staging/STAGING_MARKETING_VIDEO_READ_PATCH.sql` remains a draft awaiting coordinated staging maintenance. Application requires admin approval.
2. **Unrelated TS Baseline**: Pre-existing TypeScript error in `src/lib/payments/duitku-fulfillment.server.ts` left untouched for fulfillment engineer.
3. **Offline Test Nature**: Test suites run via Node.js test runner using transpiled server code and strict in-memory database mocks without live Supabase connection or secrets.
