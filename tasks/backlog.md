# CashSplitter 3 — Implementation backlog

**Status:** planning only. All slices are `READY`; no application code has started.

## How to use this backlog

- Deliver one slice at a time. Each slice must give a user-visible outcome through UI, domain logic, and persistence or platform integration where needed—not a horizontal layer-only task.
- Keep each slice small enough to implement, test, and demo in one short iteration. Split a slice before implementation if it grows beyond that.
- Every slice gets readable unit tests for its domain rules, integration tests for its composition/storage boundary, and a browser E2E scenario for the user flow as appropriate. Do not monkey-patch dependencies; inject dependencies at real boundaries.
- Run the app and demonstrate the scenario after checks pass. Use `DEMO_READY` while the demo awaits owner review; move to `DONE` after the demo is accepted.
- Keep one slice `IN_PROGRESS` at a time. Update its status and commit/PR reference in this file as progress changes. The Git history is the progress log; do not maintain a second manual log.
- A slice is not `DONE` until its tests pass and the user-visible demo has been shown and accepted.

### Status meanings

| Status | Meaning |
|---|---|
| `READY` | Scoped and waiting to start. |
| `IN_PROGRESS` | Current active slice. |
| `DEMO_READY` | Implementation and checks are complete; demo awaits owner review. |
| `DONE` | Demo accepted; commit/PR reference recorded. |
| `BLOCKED` | Cannot proceed; reason recorded on the slice. |

## 0. First installable release

### CS3-00 — Installable shell, CI, and Pages delivery — `READY`

- **User value:** Visit the public URL, install CashSplitter on current stable Chrome for Android, and reopen the cached app shell offline.
- **Thin slice:** Node + TypeScript `>7.0.0` + Preact + Vite `>8.0.0`; Biome formatting/linting; themed app shell, manifest, icons, service-worker shell cache, base-path-safe route, and GitHub Actions test/build/deploy workflow. Put the theme in `src/ui/styles.css`; keep markup semantic with minimal class hooks. Theme: light warm page, subtle purple/blue horizontal rules, flat components, readable sans-serif typography.
- **Checks:** Typecheck, Biome, production build, readable browser smoke test, phone-sized contrast/readability check, Pages base-path test, and Android install/offline smoke check.
- **Demo:** Open the deployed Pages URL and verify the light ruled-paper theme is readable; install it in Chrome on Android, launch once online, then reopen with the device offline.
- **Depends on:** none.
- **Progress:** No implementation. Commit/PR: —

## 1. Groups and expense basics

### CS3-01 — Create a group and add its people — `READY`

- **User value:** Create a named, single-currency group, add participants, and see it after reload.
- **Thin slice:** Group/member form → validation and stable IDs → IndexedDB append-only records → group list/detail UI.
- **Checks:** Unit tests for group/member validation; IndexedDB integration test for atomic persistence and reload; E2E create-group/add-members/reload scenario.
- **Demo:** Create “Weekend trip” with three people, reload, and open the saved group.
- **Depends on:** CS3-00.
- **Progress:** No implementation. Commit/PR: —

### CS3-02 — Record one equal-split expense and see balances — `READY`

- **User value:** Record one member paying for an expense shared equally by all active group members; immediately see who is owed.
- **Thin slice:** Expense form → integer-minor-unit equal allocation → balanced member-subledger posting → IndexedDB transaction → balances/expense history UI.
- **Checks:** Unit tests for remainder allocation, balanced debits/credits, and zero-sum balances; integration test for atomic write and projection; E2E add/reload/view-balances scenario, including offline use after installation.
- **Demo:** Add a 10.00 expense for three people; show the exact minor-unit allocation and resulting balances.
- **Depends on:** CS3-01.
- **Progress:** No implementation. Commit/PR: —

### CS3-03 — Split equally among selected people — `READY`

- **User value:** Exclude group members who did not share a particular expense.
- **Thin slice:** Select beneficiaries in the expense form → validate they are active members of this group → post only their equal shares → display the resulting balances.
- **Checks:** Unit tests for subset validation and exact remainders; integration test for member references in postings; E2E select-subset/add-expense/balance scenario.
- **Demo:** Add a meal shared by two of three participants and show the third participant has no new share.
- **Depends on:** CS3-02.
- **Progress:** No implementation. Commit/PR: —

### CS3-04 — Split by ratio — `READY`

- **User value:** Allocate an expense using weights such as 2:1:1.
- **Thin slice:** Enter positive integer shares in the UI → calculate deterministic minor-unit allocations → post a balanced transaction → show per-person shares before confirmation and balances after.
- **Checks:** Unit tests for weight validation, rounding, remainders, and balanced journal; E2E add-ratio-expense scenario.
- **Demo:** Enter a 2:1:1 split and verify the preview and ledger balances.
- **Depends on:** CS3-02.
- **Progress:** No implementation. Commit/PR: —

### CS3-05 — Enter custom shares — `READY`

- **User value:** Set exact amounts for each beneficiary.
- **Thin slice:** Enter per-person amounts → require their sum to equal the total → preview exact allocations → post and display the balanced result.
- **Checks:** Unit tests for exact totals, invalid/negative values, and no silent remainder adjustment; integration no-write test for invalid input; E2E valid and rejected-custom-split scenarios.
- **Demo:** Post one exact custom split, then show that a one-cent mismatch is rejected without changing balances.
- **Depends on:** CS3-02.
- **Progress:** No implementation. Commit/PR: —

## 2. Ledger lifecycle and group maintenance

### CS3-06 — Support multiple payers for an expense — `READY`

- **User value:** Record an expense paid by more than one group member while keeping its beneficiary allocation and balances correct.
- **Thin slice:** Enter payer contributions → require their total to match the expense → combine with the supported split strategies → post balanced member legs atomically.
- **Checks:** Unit tests across payer-sum validation and split allocation; integration test for one multi-payer journal transaction; E2E add-expense with two payers and verify balances.
- **Demo:** Record one 100.00 expense paid 60.00/40.00 by two people and show the beneficiaries' shares and resulting net positions.
- **Depends on:** CS3-02, CS3-03, CS3-04, CS3-05.
- **Progress:** No implementation. Commit/PR: —

### CS3-07 — Record a settlement — `READY`

- **User value:** Record that one member paid another member back and see the debt decrease.
- **Thin slice:** Choose debtor/creditor and amount → validate same-group membership and outstanding amount → append balanced settlement legs → refresh balances/history.
- **Checks:** Unit tests for settlement sign convention, bounds, and zero-sum invariant; IndexedDB integration test; E2E record-settlement/verify-balances scenario.
- **Demo:** Settle part or all of an outstanding balance and show the before/after amounts.
- **Depends on:** CS3-02.
- **Progress:** No implementation. Commit/PR: —

### CS3-08 — Correct an expense without editing history — `READY`

- **User value:** Fix a mistaken expense while keeping the original visible in the audit history.
- **Thin slice:** Select an expense → append one exact reversal referencing it → optionally post a replacement as a new record → show original, correction, and revised balances.
- **Checks:** Unit tests for inverse postings and duplicate-reversal rejection; integration replay test; E2E correct-expense/history-retained scenario.
- **Demo:** Correct an expense amount and show that the old event remains while balances reflect reversal plus replacement.
- **Depends on:** CS3-02, CS3-05.
- **Progress:** No implementation. Commit/PR: —

### CS3-09 — Archive a group member — `READY`

- **User value:** Stop selecting a person in new expenses without erasing their history or blocking final repayment.
- **Thin slice:** Archive action → append-only member status record → exclude from new expense selection → retain history and allow settlement until balance reaches zero; re-add restores the same ID.
- **Checks:** Unit tests for active/archive eligibility; integration test for historical replay; E2E archive/member-history/settlement scenario.
- **Demo:** Archive a member with an outstanding balance, settle it, and verify their prior expenses remain visible.
- **Depends on:** CS3-01, CS3-07.
- **Progress:** No implementation. Commit/PR: —

## 3. Portable group exchange

### CS3-10 — Export and share a group bundle — `READY`

- **User value:** Save or share a portable copy of a group's data.
- **Thin slice:** Serialize a versioned bundle → offer download → feature-detect file sharing and invoke Web Share after explicit user action → report fallback/errors clearly.
- **Checks:** Unit tests for serialization/schema version; integration round-trip decode test; E2E export/download and share-fallback scenario.
- **Demo:** Export a group and inspect/re-import the file; show the download fallback when Web Share is unavailable.
- **Depends on:** CS3-01, CS3-02.
- **Progress:** No implementation. Commit/PR: —

### CS3-11 — Import a new group with preview — `READY`

- **User value:** Import another person's group file as a local group after reviewing what it contains.
- **Thin slice:** File picker → validate untrusted versioned bundle → preview group, people, and records → confirm/cancel → write atomically only on confirm.
- **Checks:** Unit tests for schema/ledger validation; integration tests for atomic commit and cancel/no-write; E2E import-preview-confirm and cancel scenarios.
- **Demo:** Import a valid bundle, inspect the preview, cancel once without changes, then confirm and open the new group.
- **Depends on:** CS3-10.
- **Progress:** No implementation. Commit/PR: —

### CS3-12 — Merge a same-group bundle with preview — `READY`

- **User value:** Combine new expenses from another copy of the same group without duplicating or overwriting records.
- **Thin slice:** Match stable group ID → preview additions, identical duplicates, and ID/content conflicts → block the whole batch on invalid/conflicting records → confirm missing records atomically.
- **Checks:** Unit tests for idempotency and conflict classification; integration tests proving all-or-nothing behavior; E2E merge-preview-confirm, duplicate re-import, conflict, and cancel scenarios.
- **Demo:** Import an updated bundle for an existing group, show new and duplicate records, merge, then import it again and show no balance change.
- **Depends on:** CS3-10, CS3-11.
- **Progress:** No implementation. Commit/PR: —

### CS3-13 — Receive a group bundle from Android share sheet — `READY`

- **User value:** Select CashSplitter from Android's share sheet for a bundle and land directly on its import preview.
- **Thin slice:** Manifest Web Share Target → service-worker POST ingress → temporary IndexedDB inbox → existing import validation/preview → explicit confirm/cancel cleanup.
- **Checks:** Integration test for multipart POST/inbox lifecycle; E2E route/preview scenario; installed-PWA smoke test on current stable Chrome for Android from the system share sheet.
- **Demo:** On Android, share a valid bundle file to installed CashSplitter and show its preview; cancel and verify no group data changed.
- **Depends on:** CS3-00, CS3-11, CS3-12.
- **Progress:** No implementation. Commit/PR: —

## Progress snapshot

- `DONE`: 0
- `IN_PROGRESS`: 0
- `DEMO_READY`: 0
- `READY`: 14
- `BLOCKED`: 0

The backlog is intentionally sequenced from the earliest complete user value to richer sharing. Reorder only when a dependency or owner priority changes; keep every delivered slice vertical, tested, and demoable.
