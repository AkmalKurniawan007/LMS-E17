# Phase 1 — root password recovery

## Status and scope

Source/offline implementation accepted by the coordinator after independent review and one TDD correction; one non-blocking Minor remains deferred (see final checkpoint below). **NOT activated, NOT a live email/E2E result, NOT production-ready.** This does not apply the separately reviewed signup/profile SQL, deploy, switch application DB, configure Auth/SMTP, or complete checkout/Duitku/access/notifications/reporting.

Root `/forgot-password` and `/update-password` remain compatible LMS entrypoints. Marketing links infer context from the existing safe `next`, retaining id/en and every supported 1–50 UUID. Successful update returns a safe buyer-login URL (LMS: `/login`), not an unchecked checkout destination. Recovery verification establishes a normal Supabase session; this feature does not promise global session revocation or forced reauthentication at login. Existing authenticated-login middleware can resume a valid safe next. Unrelated account settings are unchanged.

## Source contract

- `src/lib/password-recovery.ts`: server-free route/context/input/DTO contracts; safe marketing helper reuse; reject ambiguous return parameters, untrusted redirects, repeated/File form fields; bounded email/password/proof input.
- `src/lib/password-recovery.server.ts`: session SSR client only. Request uses configured trusted `NEXT_PUBLIC_SITE_URL`; never request Host/Origin or localhost fallback. HTTPS except explicitly configured loopback in nonproduction. No admin client/profile write/metadata authority.
- Thin root actions ignore untrusted previous state, enforce one string per field, password confirmation and limits, then call DAL.
- A password POST always calls `verifyOtp({type:'recovery', token_hash})` once, requires strict same-user/session receipt, then fresh same-user `getUser`, then one `updateUser` with strict same-user receipt. Normal sessions, PKCE code, client type flags and previous action state are not proof. No proof consumption in GET/render.
- Missing/expired/consumed/malformed proof never falls back to normal session. Only recognized SDK password-policy rejections (weak/same password, status400/422 with the expected SDK error class name/code) establish a definite update rejection; wrapped network/decoding/infrastructure/unrecognized errors remain UNKNOWN, including `{data:{user:null},error}`. Explicit update rejection differs from ambiguous/malformed/wrong-user update. After potential proof consumption, failure is terminal/request-new-link, never an automatic retry. Browser-to-action transport loss is terminal UNKNOWN too.
- No raw email/password/proof/provider errors in returned DTOs/logs/recovery links. A proof exists only in the incoming URL and hidden POST field, not a custom cookie/localStorage/DB. Page metadata disables referrer sending and indexing. Provider `error_description` is never reflected. Operators must also redact proof-bearing URLs from access logs/analytics.
- Request response is conditional/non-enumerating, including known account-not-found codes. Accepted does not mean delivered. No invented 60-minute expiry. Upstream 429 gives a generic limited state; pending disables duplicate UI submission. **No application-wide/distributed limiter is claimed**: provider abuse/rate-limit/CAPTCHA readiness is an activation gate.

## Private operator activation gates — do not run against production as a test

1. Complete separate DB signup-role remediation/rehearsal and approved operator apply where applicable. This feature does not make vulnerable production signup safe. Do not run SQL fixtures on production.
2. In an isolated nonproduction app/project, privately verify Auth connection identity, HTTPS origin and SMTP/no-outbound isolation. Set the trusted site origin through your normal deployment configuration; this work did not read or change its value.
3. In Supabase Auth URL configuration, allow the exact trusted root `/update-password` redirect with supported context/query values. Do not use unrestricted cross-domain wildcards. Test default LMS and marketing id/en with the longest 50-module basket, rather than assume provider URL-length/allowlist behavior from mocks.
4. **Change the recovery email template privately before activating this source.** It must link directly to the application's `/update-password` using `{{ .TokenHash }}` and `type=recovery`, not `{{ .ConfirmationURL }}` (which consumes/exchanges through Auth GET). This implementation's `RedirectTo` always has a query (at least context and locale), so the HTML anchor shape is:
   ```html
   <a href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=recovery">Atur ulang kata sandi</a>
   ```
   Confirm Supabase's actual rendered/escaped link, allowlisted RedirectTo and template behavior in isolation. Do not paste real links/tokens/SMTP credentials into this repository or chat. Legacy PKCE/code links intentionally show request-new-link; there is no insecure code/session fallback.
5. Privately verify provider rate limiting, abuse protection, delivery/expiry settings and SMTP readiness. This implementation neither bypasses CAPTCHA nor invents its configuration. If the project requires CAPTCHA, activation remains blocked until its reviewed UI/provider integration is supplied; no mock result proves otherwise.
6. After authorization, rehearse in an isolated browser with controlled synthetic accounts/mailbox: request missing/existing addresses, rate limit, successful update, wrong/expired/replayed link, scanner GET (must not consume proof), action transport loss, both locales and 50-ID basket. Confirm cookies, URL/referrer/log redaction, template and password policy. No such service/browser run occurred here.
7. Require explicit operator approval before production configuration/deploy/outbound tests. If rollout is interrupted, keep it unactivated; never revert to ordinary-session-only password reset just to accept legacy links.

## Verification evidence

Workspace `.superpowers/sdd/2026-11-04-marketing-account-auth-phase1/task-2-review/`:

- `green.log`: `node --test tests/marketing-password-recovery.test.cjs` — **64 PASS / 0 FAIL**. Executes real TS pure functions/actions/DAL with mocked Supabase boundaries and simulated React render/action-state handlers; **not browser/DOM lifecycle tests**.
- `transport-red.log`: 64 tests, **61 PASS / 3 FAIL** before adding referrer metadata and UI transport catches; genuine missing behavior. Initial `red.log`: 60 FAIL, including two JSX harness declaration failures; those two are not counted as product failures. Harness was repaired before the final executed UI assertions; initial state is not presented as 60 clean product regressions.
- `regression.log`: eight explicitly offline existing auth/account/landing/security files — **426 tests, 424 PASS / 2 known baseline FAIL**. Leaf: `module-landing-flow` **5.2 Modular tier order submission is strictly BLOCKED at handler and button level**, plus parent Suite5. No checkout/source assertion changed to hide it. Task1 covering subset separately **289 PASS**.
- `tsc.log`: `node node_modules/typescript/bin/tsc --noEmit --incremental false` — exit0.
- `lint.log`: scoped seven recovery runtime files, bounded90s — **timeout exit124**, no lint-pass claim.
- No `npm test` script exists. No blind global test discovery, build that loads `.env`, live Auth/email/browser/DB writes, dependency installs, commits or deploys performed.

### Final review correction and verification (supersedes checkpoint counts above)

Independent static report `task-2-review/reviewer-report.md` returned **CHANGES REQUIRED** for one Important (I1) and one Minor (M1), and confirmed both earlier Task1 findings corrected. Its original verdict is preserved, not relabelled as independent approval.

- OpenAI verified I1 against installed Auth SDK fetch/error/update implementation: the SDK wraps lost-response/JSON/infrastructure failures as Auth errors with user:null. Added real installed `AuthRetryableFetchError`, `AuthUnknownError`, `AuthApiError` and `AuthWeakPasswordError` offline cases, executing the actual UI action→DAL→render path.
- `final-fix/red.log`: **74 tests, 66 PASS / 8 FAIL** before the classification correction. `final-fix/green.log`: **74 PASS / 0 FAIL** afterward. Wrapped uncertain errors are terminal UNKNOWN with uncertainty guidance, no navigation/replay and exactly one verify/getUser/update call. Genuine weak/same-password policy errors still have a separate known-rejected state.
- `final-fix/verification.log`: all nine named offline recovery/auth/account/landing/security files — **500 tests, 498 PASS / 2 unchanged baseline FAIL** (the same checkout5.2 leaf and parent). This is not a green global suite.
- `final-fix/tsc.log`: first final120s attempt timed out/exit124. Fresh `final-fix/tsc-retry.log`: nonincremental project tsc **exit0**, bounded180s; no diagnostics. Scoped final DAL lint30s timed out/exit124; previous seven-file90s lint also timed out. No lint/build/browser/provider acceptance is claimed.
- **Deferred Minor M1:** starting from default-Indonesian buyer login without any next/query still generates bare `/forgot-password`, so recovery returns to LMS `/login` rather than buyer login. Basket-bearing links and English context work; no unsafe redirect or basket loss in this trace. Fixing that caller-context consistency remains follow-up, not silently claimed complete.
- Coordinator closes I1 using the direct RED→GREEN regression plus fresh verification, without another coder/re-review loop. Source acceptance with a deferred Minor is **not** independent reviewer APPROVED or production approval. Final candidate snapshot/hashes/diff are preserved under `final-fix/`; the original reviewed snapshot is unchanged.

All external gates above remain NOT RUN; source acceptance cannot substitute for them.
