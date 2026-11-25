# Marketing backlog B13–B15 implementation plan

> For agentic workers: execute in the main session as previously requested. Track the steps below and in the backlog progress ledger. Do not commit, push, deploy, or apply DDL.

**Goal:** Synchronize B10–B12 in the existing Excel file, then run B13, B14 (conditional) and B15 in order.

**Scope:** The `Backlog` and `Checklist` sheets define acceptance; local fixtures only. Auditing a contract does not imply it is deployed. B14 changes only verified in-scope application gaps; do not activate a legacy RPC or widen privileges to make a test pass.

- [x] Excel: back up the current workbook, update B10–B12 checklist and evidence, preserve formulas and other cells, recompute formula caches, reopen the ZIP/XML and verify 12/26 tasks and 75/162 checklist items. No changes to the Nov 17 workbook.
- [x] B13: map the current UI/action/DB contracts for manual bundles and modular; run named, network-guarded suites and compare with historical findings. Record source/fixture evidence separately from database availability.
- [x] B14: where audit confirms an application gap, add one failing scoped test per behavior, make the minimal safe correction and run the suite. An environment/DDL dependency is recorded as such and is not automatically applied. Preserve canonical funds, buyer bindings and paid-vs-grant authority.
- [x] B15: run named offline suites proving NULL buyer role, independent enrollment, manual transfer and learning authorization, including absence of upgrade credit as a grant. Record both positive and negative cases and any blockers separately.
- [x] Reconcile Excel and ledger with verified results, retaining incomplete items and any separate approval gates. Final workbook: 15/26 tasks and 97/162 items.
