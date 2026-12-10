# CashSplitter 3 — Decision records to answer

**Status:** All records are `Proposed — awaiting owner decision`. Recommendations are not accepted decisions. Reply with the record ID and option (for example, `ADR-001 A; ADR-002 A; PDR-001 10 MiB/all-or-nothing`). Add a note wherever the recommendation needs changing.

## ADR-001 — Ledger account model and sign convention

**Question:** How should balanced journal postings represent member balances?

- **A — Member subledger accounts (recommended):** Post beneficiary shares as debits to member accounts and payer contributions as credits to member accounts. Define net position as `credits - debits`; positive means the group owes that member. Example: Alice pays 100 and shares 40, Bob shares 60 → debit Alice 40, debit Bob 60, credit Alice 100. Alice is owed 60; Bob owes 60. A Bob-to-Alice settlement debits Alice 60 and credits Bob 60.
- **B — Explicit clearing accounts:** Record the expense against expense/clearing accounts, then add member receivable/payable legs. This provides more accounting categories but adds legs and projection rules.

**Recommendation rationale:** A is the smallest model that keeps the ledger balanced and directly derives each member's net position. It still requires invariant tests and a clear UI explanation that balances are obligations, not bank-account balances.

**Owner answer:** ___A___

## ADR-002 — App/build stack

**Question:** Which stack should the implementation use?

- **A — Deno + TypeScript + Preact (recommended):** Reuse the original project's toolchain, UI framework, and domain separation; keep static build output for GitHub Pages.
- **B — Node + TypeScript + Preact/Vite:** Larger mainstream ecosystem and common browser tooling, but changes the existing project conventions and build setup.
- **C — Vanilla JavaScript/no framework:** Fewer framework dependencies, but UI/state complexity and typed financial boundaries become harder to maintain.

**Recommendation rationale:** A is the smallest change from the strongest existing domain-oriented codebase. Browser E2E tooling can still run through the selected test runner independently of the app build tool.

**Owner answer:** ___B___

## ADR-003 — Cross-device record metadata and deterministic replay

**Question:** Which fields establish record identity and order after imports from multiple devices?

- **A — Timestamp order:** Sort by recorded timestamp, then stable ID. Simple, but device clock skew can misrepresent actual order.
- **B — Order-independent ledger (recommended):** Stable record IDs define identity; timestamps are audit/display metadata only. Ledger totals are derived commutatively, while reversals and other dependencies refer to explicit record IDs. Use a stable ID tie-break for display only.
- **C — Causal metadata:** Add explicit parent/causal references or per-device sequence metadata and define a merge order. Stronger history ordering, with more schema and merge complexity.

**Recommendation rationale:** B avoids trusting clocks or maintaining a distributed sequence for a local-first app with manual file exchange. User-entered expense date, recorded timestamp, and record ID should be retained in exports; none should be treated as proof of authorship.

**Owner answer:** ___B___

## PDR-001 — Import size limit and conflict behavior

**Question:** What is the maximum bundle size, and should any conflict block the whole import?

- **A — 10 MiB or 10,000 records per file, whichever comes first; all-or-nothing import (recommended):** Show file size and conflict details in preview. Any invalid or conflicting record blocks the batch, leaving storage unchanged.
- **B — Larger limit; partial acceptance:** Choose a higher file/record cap and import non-conflicting records while skipping conflicts. More flexible, but the result is harder for people to reason about and can leave a group partially merged.
- **C — No explicit limit:** Simplest product rule, but large files can cause slow parsing or memory exhaustion on phones.

**Recommendation rationale:** A bounds phone resource use and matches the current validation language that conflicts block a merge.

**Owner answer:** ___C___

## PDR-002 — Removing a member

**Question:** Can a participant be removed from a group, and what happens to their history/balance?

- **A — No removal in the first version:** Members remain in the group. Simplest semantics, but mistakes cannot be corrected and unused members remain selectable.
- **B — Archive member (recommended):** Append a member-archived record; keep all historical references. Archived members cannot be included in new expenses but remain visible and can settle an outstanding balance.
- **C — Remove from active group, preserve a history-only identity:** Similar to B but with a stronger separation between active membership and ledger identity; more UI states and merge rules.

**Recommendation rationale:** B preserves the ledger and supports normal group cleanup without invalidating old expenses. A re-add should restore the same member ID, not create ambiguous duplicates.

**Owner answer:** ___B___

## ADR-004 — Android install/share-target support boundary

**Question:** Which Android browsers are part of the supported acceptance target for installation and receiving a bundle from the system share sheet?

- **A — Current stable Chrome on Android (recommended):** Verify install, share-target file delivery, preview, confirm/cancel, and offline reload on a real device. Other browsers retain the in-app file-picker fallback but are not promised share-target support.
- **B — Any Android browser that supports PWA file share targets:** Broader goal, but requires a browser/version compatibility matrix and more device testing.
- **C — Android install only; file picker for import:** Drops OS share-sheet receipt and does not meet the requested share-target requirement; included only as a fallback if platform constraints make the target infeasible.

**Recommendation rationale:** A provides a testable launch target while preserving fallback imports elsewhere. Web Share Target and install prompts vary by browser/version, so the support promise should be explicit.

**Owner answer:** ___A + support file picker for import___

## Decision status

No option is accepted yet. After the owner answers, update each record with the selected decision, date, and any implementation consequences, then revise `docs/technical-design.md` and `docs/functional-spec.md` if needed.
