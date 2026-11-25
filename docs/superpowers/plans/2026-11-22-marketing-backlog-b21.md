# B21 Parent Directory Sync — Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans and TDD on dummy mirrors only.

**Goal:** Explicitly sync the containing directory after creating a nested directory entry. A sync failure must fail preparation without reporting success, cleaning up evidence, or reusing the partial mirror.

**Design:** In `copyEntry`, after successful descriptor-relative mkdir, sync the open parent before descending. Skip the extra sync for an existing directory; keep existing no-follow/owner/mode checks and file and marker sync. Do not catch fsync errors in the mkdir `EEXIST` handler. This proves call order, not persistence through a real crash.

**Scope:** `scripts/midtrans-sandbox/{setup-runtime.cjs,SETUP.md}` and `tests/midtrans-sandbox-setup-runtime.test.cjs`. B20 is the inherited baseline. No private/runtime mirror access, deployment, database or provider calls; no commit, new worktree, or subagents.

- [x] Inject a descriptor-relative event trace on a nested file and empty directory; demonstrate missing parent sync. Inject parent `fsync` failure and prove preparation fails without a marker or reuse.
- [x] Add parent sync after new mkdir, without changing file or marker sync.
- [x] Check the scoped diff and run the setup/runtime/proxy/native-fixture suites; document limits. Sync only B21 if evidence passes. See [B21 audit](../../audit/2026-11-22-marketing-backlog-b21.md).
