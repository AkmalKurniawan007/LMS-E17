# Admin mentoring registration — stage 1 (offline draft)

`01_apply.sql` is a draft, not a migration. Do not apply it to a shared database without separate approval and schema/ACL review. Nothing here enrolls anyone or changes orders, rights, roles, batch schedules, or program mappings.

## Contract

- `get_mentoring_batch_registration_v1(p_batch_id uuid)` reads live readiness. Old batches return `configured_open: false` and `capacity: null` without inserting a row.
- `set_mentoring_batch_registration_v1(p_batch_id uuid, p_open boolean, p_capacity integer)` explicitly opts in on valid open. Close ignores capacity, preserves any previous capacity, and does not insert a row for an unconfigured batch. Close does not require current readiness.
- Both RPCs use the current persisted `public.users.role` for `auth.uid()`. Config has RLS without any client policy or grant. The functions return a short failure `code` alone, or `code: ok` with `capacity`, `configured_open`, `effective_open` and `readiness`. They do not expose roster details, mentor data, or meeting URLs.
- `configured_open` is the saved Admin choice. `effective_open` is that choice **and** current structural readiness. Revoked readiness blocks admission while it is invalid; repairing it makes a still opted-in batch ready again. A batch without opt-in, or one explicitly closed, never opens on schedule changes. Full batches can have an open setting: equal capacity and active enrollment count is valid config, not proof of a free seat.

## Schedule and capacity rules

Both Admin editors keep a `YYYY-MM-DD` calendar date separately from `start_time` and `end_time`, save it as `YYYY-MM-DDT00:00:00.000Z`, and display the UTC calendar date without shifting it to the browser's timezone. Combine that UTC date with each entered local time in `Asia/Jakarta` (WIB), `Asia/Makassar` (WITA), or `Asia/Jayapura` (WIT). The first actual start is the cut-off, inclusive: at or after that instant registration is not effective. This does not reinterpret arbitrary timestamps stored by out-of-band writers; review such schedules before opting in. Verify WITA/WIT consistency for Mentor agenda and reminders before a pilot; those readers are unchanged here.

In either Admin editor, replacing a meeting URL approves the new URL as Admin. Clearing it writes a null link with `pending` status. An unchanged URL leaves link, status and provider untouched, including pending mentor submissions. Registration still independently checks the approved link for valid HTTPS shape.

Only noncancelled `session_type = 'online'` sessions count. `Proyek Akhir [Sistem]` is the existing system project placeholder, not a live slot. The four live sessions need distinct order numbers in chronological, non-overlapping order, valid local times within the batch's inclusive start/end dates, `not_started` state with no recorded start/end, and approved conventional HTTPS meeting URLs. URL validation checks shape (DNS hostname, optional valid port, no userinfo); it neither probes reachability nor supports IP-literal links. The batch needs a current mentor assignment to a user with role `mentor`, a Marketing→LMS mapping to its program, and status `akan_datang` or `berjalan`. Capacity cannot be below the count of `aktif` enrollment rows, irrespective of tier.

The batch row lock serializes explicit registration changes; it does not implement atomic seat allocation or coordinate with every legacy schedule, mapping, and roster writer. Future placement must recheck eligibility, mapping, readiness, cut-off, and available capacity inside its enrollment transaction. The Admin card shows the last successful check; use **Periksa Ulang** to check concurrent changes or the passage of time without leaving the page.

## Disposable fixture

From the repo root, using a locally cached `docker.io/library/postgres:17` image:

```sh
bash supabase/drafts/mentoring-admin-foundation/run-isolated.sh --red-without-draft
bash supabase/drafts/mentoring-admin-foundation/run-isolated.sh
TZ=America/Los_Angeles node --test tests/{mentoring-admin-registration,mentoring-admin-schedule-editors}.test.cjs
```

The red switch intentionally omits the draft (expect undefined RPC). The runner uses rootless Podman, a fresh container with no network, no published port, a private Unix socket, no host/repo mount, and only synthetic fixture data. It takes no host, DSN or credential. The local UI test runs the actual component with a mocked RPC and hook harness; it is not a DOM or authenticated browser test.
