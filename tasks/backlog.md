# CashSplitter 3 — Implementation backlog

**Status:** 54 tasks total: 51 `DONE` (CS3-00–CS3-17, CS3-19–CS3-51), 0 `IN_PROGRESS`, 2 `READY` (CS3-52, CS3-53), and 1 `BLOCKED` (CS3-18). CS3-18 is blocked pending a compatible upstream deploy-pages release. CS3-20 and CS3-21 ran sequentially because they shared the shell UI and styles. Task status and detailed scope live in each linked task file.

## Workflow

- Deliver one slice at a time. Each task must deliver visible value through the UI, domain logic, and persistence or platform integration where needed—not a horizontal layer-only task.
- Keep a task small enough to implement, test, and ship in one short iteration. Split it before implementation if it grows too large.
- Every slice gets readable unit tests for its domain rules, integration tests for its composition/storage boundary, and a browser E2E scenario as appropriate. Do not monkey-patch dependencies; inject them at real boundaries.
- Every meaningful app operation registers a schema-defined WebMCP tool under the NFR in `AGENTS.md`/`docs/technical-design.md`; pure presentation changes do not need a tool.
- Run the scenario after checks pass. This project follows continuous delivery: mark a slice `DONE` once it is merged and `main` is green, then proceed to the next one. The owner reviews what is deployed and reports issues as feedback or bug reports.
- Keep at most one task `IN_PROGRESS` per worktree. Update status and commit/PR reference in that task's file. Git history is the progress log.
- `DONE` requires passing tests and a green `main` pipeline.

## Status meanings

| Status | Meaning |
|---|---|
| `READY` | Scoped and waiting to start. |
| `IN_PROGRESS` | Current active slice. |
| `DONE` | Merged with checks passing; commit/PR reference recorded. |
| `BLOCKED` | Cannot proceed; reason recorded in the task file. |

## 0. First installable release

- [CS3-00 — Installable shell, CI, and Pages delivery](CS3-00.md)

## 1. Groups and expense basics

- [CS3-01 — Create a group and add its people](CS3-01.md)
- [CS3-14 — Pin Node 26 LTS and remove Actions runtime warnings](CS3-14.md)
- [CS3-15 — Check for and apply application updates](CS3-15.md)
- [CS3-17 — Migrate from npm to pnpm](CS3-17.md)
- [CS3-18 — Remove punycode and glob deprecation warnings](CS3-18.md)
- [CS3-16 — Default new groups to EUR](CS3-16.md)
- [CS3-19 — Use the favicon artwork for the PWA icon](CS3-19.md)
- [CS3-20 — Collapse the welcome hero while scrolling](CS3-20.md)
- [CS3-21 — Return home from the CashSplitter title](CS3-21.md)
- [CS3-22 — Register WebMCP tools for existing features](CS3-22.md)
- [CS3-02 — Record an equal-split expense and see balances](CS3-02.md)
- [CS3-03 — Split equally among selected people](CS3-03.md)
- [CS3-04 — Split by ratio](CS3-04.md)
- [CS3-05 — Enter custom shares](CS3-05.md)

## 2. Ledger lifecycle and group maintenance

- [CS3-06 — Support multiple payers for an expense](CS3-06.md)
- [CS3-07 — Record a settlement](CS3-07.md)
- [CS3-08 — Correct an expense without editing history](CS3-08.md)
- [CS3-09 — Archive a group member](CS3-09.md)

## 3. Portable group exchange

- [CS3-10 — Export and share a group bundle](CS3-10.md)
- [CS3-11 — Import a new group with preview](CS3-11.md)
- [CS3-12 — Merge a same-group bundle with preview](CS3-12.md)
- [CS3-13 — Receive a group bundle from Android share sheet](CS3-13.md)

## 4. Interface density and navigation (owner feedback)

- [CS3-23 — Compact workspace layout and control sizing](CS3-23.md)
- [CS3-24 — Hash-route navigation shell and app menu](CS3-24.md)
- [CS3-25 — Manage group page with import and export](CS3-25.md)
- [CS3-26 — Move the update check into the app menu with an attention dot](CS3-26.md)
- [CS3-27 — People management inside Manage group](CS3-27.md)
- [CS3-28 — Move "Record a settlement" to its own page](CS3-28.md)
- [CS3-29 — Correct an expense from its ledger entry](CS3-29.md)
- [CS3-30 — Show owed/due beside each member name](CS3-30.md)

## 5. Presentation polish and credits (owner feedback)

- [CS3-31 — Align and color the owed/due amounts in the People list](CS3-31.md)
- [CS3-32 — Right-align archive/restore in the Manage group people list](CS3-32.md)
- [CS3-33 — Show the welcome hero only on the home page](CS3-33.md)
- [CS3-34 — Show each group's total expense on the home page](CS3-34.md)
- [CS3-35 — DiceBear avatars for groups and people](CS3-35.md)
- [CS3-36 — Credits: licenses, blog link, and copyright](CS3-36.md)
- [CS3-37 — Show DiceBear avatars for payers and settlements in the ledger](CS3-37.md)
- [CS3-38 — Show the group avatar centered at the top of the group page](CS3-38.md)
- [CS3-39 — Load test with 20 groups of 110 ledger entries](CS3-39.md)
- [CS3-40 — Delete a group](CS3-40.md)
- [CS3-41 — Import a Splitwise CSV export as a new group](CS3-41.md)
- [CS3-42 — Receive a Splitwise CSV from the Android share sheet](CS3-42.md)
- [CS3-43 — Three-line group rows on the home page](CS3-43.md)
- [CS3-44 — Cache generated avatars](CS3-44.md)
- [CS3-45 — Guard the license list against drift](CS3-45.md)
- [CS3-46 — Remove repeated work from the group list and ledger rows](CS3-46.md)
- [CS3-47 — Ledger history as an aligned table view](CS3-47.md)
- [CS3-48 — Normalize settlement and correction entries with expenses](CS3-48.md)
- [CS3-49 — Align the shares inside a ledger entry](CS3-49.md)
- [CS3-50 — Keep the header and menu button visible while scrolling](CS3-50.md)
- [CS3-51 — One button style, 20% smaller than Create group](CS3-51.md)
- [CS3-52 — Reverse a settlement](CS3-52.md)
- [CS3-53 — Group statistics block](CS3-53.md)
