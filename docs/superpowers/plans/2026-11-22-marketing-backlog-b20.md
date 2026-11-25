# B20 Empty Mirror Directories — Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for the approved inline change, with TDD on a dummy fixture only.

**Goal:** Preserve and verify the topology of allowlisted directories, including nested empty paths.

**Design:** Record relative directory names in the existing mirror marker, alongside (not in place of) file hashes and source identities. Reuse the descriptor-relative copy routine for directories. Verify the same list in source snapshots, the destination verifier, and the pinned pre-spawn scan. Markers without the list do not qualify for start; never rewrite retained mirrors.

**Scope:** `scripts/midtrans-sandbox/setup-runtime.cjs`, `tests/midtrans-sandbox-setup-runtime.test.cjs`, and the mirror contract in `scripts/midtrans-sandbox/SETUP.md`. Keep the source-only exclusions, path validation, permission checks, and file integrity checks. Do not handle parent-directory durability (B21) or change the private B18 runtime, database, provider, Next flags, or dependencies. No commit.

- [x] Reproduce missing empty directories and undetected additions/removals with temporary dummy trees; test missing marker list and the final pre-spawn check.
- [x] Add directory copy and comparisons; document that historical mirrors are retained, not upgraded in place.
- [x] Review the scoped diff and run the setup/runtime/proxy offline suite and syntax/whitespace checks.
- [x] Log evidence and sync only B20 in the Nov 19 workbook if verified. See [B20 audit](../../audit/2026-11-22-marketing-backlog-b20.md).
