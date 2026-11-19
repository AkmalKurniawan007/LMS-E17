# Marketing Backlog Excel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. User already requests execution; project default delegation applies. No worktree/commit or repeated generic approval.

**Goal:** Deliver an editable Indonesian XLSX backlog with honest priorities, dependencies and proposed15weekday deadlines.
**Architecture:** Standalone Python stdlib OOXML generator and independent ZIP/XML validator, separated from application/runtime work.
**Tech Stack:** Python3 zipfile/xml.etree.ElementTree/datetime/unittest; no install.
**Spec:** docs/superpowers/specs/2026-11-17-marketing-backlog-excel-design.md

## Global Constraints
Only create docs/perencanaan/{Backlog_Web_Marketing_2026-11-17.xlsx,buat_backlog_marketing.py,verifikasi_backlog_marketing.py}. Never overwrite existing files without stopping. No app/package/config/SQL edits, credentials/env/privateprofile/student/vendor reads, native/DB/provider/Next/browser calls or nestedagents. Preserve user work. Dates17Nov–7Dec2026 inclusive,15Mon–Fri; all deadlines proposed/conditional. Planning is NOTimplementation authorization.

## Review Focus
- Already completed schema/copy/inactive account must not become incomplete duplicates.
- Unsupported whole-site80% and104unique-bug claims must not appear.
- Dependency dates refer validIDs and predecessor finishes no later than dependent start.
- Dates are numeric Excel dates withstyles, not ambiguous text; no weekends/out-of-horizon dates.
- XLSX package links/styles/sharedStrings(ifused)/worksheets all resolve; no macros/external links/secrets.

### Task 1: workbook artifact
**Create:** three exactfiles inconstraints.
**Consumes:** spec and safe publicsource notes in brief; no actual.env etc.
**Produces:** editable four-sheet workbook, repeatable generator, verification command.
- [ ] Write verifier first and run it expecting missing workbook (genuineRED forartifactabsence); testcalendar independently.
- [ ] Implement generator with explicitcuratedremainingbacklog, statuses anddependencies, fourreadablesheets, prioritysorted rows, filters/freeze/wrap/date styles andconditionalnotes. Main may refine content, but neverclaimunverifiedbugsconfirmed.
- [ ] Generate XLSX thenrun verifier expectedallassertionsPASS: ZIP integrity/allXML, OOXMLrelationships, sheetnames/nonemptydata, taskIDsuniqueness/P0first, dependencies, all15weekdaydates/horizon, correctdeadline serials, statuses andpermissiongates, no completedsetupbacklog, no external/macro parts. Avoid rerunning generator during verification if output bytes would change unreviewed.
- [ ] Report actualcommands/results, exactpaths, taskcounts, datebasis, limitations (no actualExcelGUI opened). No commit.

### Coordinator review
- [ ] Read generator/content, independently run verifier andparseXLSX toinspect alltaskrows/date/dependency/permissiontruthfulness.
- [ ] Check allowlist/source19 integrity and deliver clearWindows path pluslink. Explain7Dec isproposed, notpromised. Continue existingtechnicalwork separately, no backlog implementationstarted byrequest.
