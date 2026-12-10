# CashSplitter 3

A planned mobile-first, offline-first PWA for recording and sharing a trusted group's expenses. Each group has an immutable double-entry ledger; exported group bundles can be previewed and merged on another device.

**Current status: 23 tasks total — 0 `DONE`, 1 `IN_PROGRESS` (CS3-22), 9 `DEMO_READY` (CS3-00, CS3-01, CS3-14, CS3-15, CS3-16, CS3-17, CS3-19, CS3-20, CS3-21), 12 `READY` (CS3-02–CS3-13), and 1 `BLOCKED` (CS3-18).** CS3-18 is blocked pending a compatible upstream deploy-pages release. CS3-22 is being implemented locally and will not be pushed until the parent verifies the `d8a41fe` pipeline is green. CS3-20 and CS3-21 run sequentially because they share the shell UI and styles. Implementation continues without waiting for demo feedback; keep completed tasks `DEMO_READY` until their demos are accepted.

**Live demo:** [Open CashSplitter](https://carlo-colombo.github.io/cashsplitter-3/)

## Planning documents

- [Functional specification](docs/functional-spec.md) — product behavior, acceptance criteria, privacy, and scope.
- [Technical design](docs/technical-design.md) — proposed data model, offline architecture, import/merge, testing, and CI/CD.
- [Decision records](docs/decision-records.md) — accepted ADR/PDR outcomes and implementation consequences.
- [Prior-art review](docs/prior-art.md) — findings from `CashSplitter`, `cashsplitter-2`, and `cashsplitter-htmx-sw`.
- [Implementation backlog](tasks/backlog.md) — prioritized, demoable vertical slices with test criteria and Git-based progress status.
- [Agent guide](AGENTS.md) — project constraints and working agreements.

## Core constraints

- All people, expenses, and ledger postings remain within one group.
- Posted financial records are immutable; corrections append reversals.
- Amounts use integer minor units and every journal transaction balances.
- Importing a same-group bundle always shows a preview before any write.
- Core functionality works offline after the app is installed/loaded.
- Visual direction: light warm notebook-paper background, subtle purple/blue rules, flat UI, readable non-cursive fonts; styling lives in a dedicated CSS file.
- Toolchain baseline: TypeScript `>7.0.0`, Vite `>8.0.0`, and Biome for formatting/linting (OXC is an allowed speed-oriented alternative).

## Local development

Use Node.js `26.15.0` from `.nvmrc` (for example, run `nvm install`). Node.js 26 does not include Corepack, so install the pinned pnpm once with `npm install --global pnpm@12.28.0`. Then run `pnpm install --frozen-lockfile` and `pnpm dev`.

Implement one backlog slice at a time. Continue to the next slice after checks pass; keep each slice `DEMO_READY` until the owner accepts its demo.
