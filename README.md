# CashSplitter 3

A planned mobile-first, offline-first PWA for recording and sharing a trusted group's expenses. Each group has an immutable double-entry ledger; exported group bundles can be previewed and merged on another device.

**Current status: planning only.** No application implementation has started.

## Planning documents

- [Functional specification](docs/functional-spec.md) — product behavior, acceptance criteria, privacy, and scope.
- [Technical design](docs/technical-design.md) — proposed data model, offline architecture, import/merge, testing, and CI/CD.
- [Decision records](docs/decision-records.md) — ADR/PDR questions and recommendations awaiting owner answers.
- [Prior-art review](docs/prior-art.md) — findings from `CashSplitter`, `cashsplitter-2`, and `cashsplitter-htmx-sw`.
- [Agent guide](AGENTS.md) — project constraints and working agreements.

## Core constraints

- All people, expenses, and ledger postings remain within one group.
- Posted financial records are immutable; corrections append reversals.
- Amounts use integer minor units and every journal transaction balances.
- Importing a same-group bundle always shows a preview before any write.
- Core functionality works offline after the app is installed/loaded.

Implementation should begin only after the user asks for it.
