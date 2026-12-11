# CashSplitter 3 — Agent Guide

## Project status

The owner authorized implementation of the full backlog. Work in dependency order, one vertical slice at a time; parallel slices run in separate worktrees with at most one slice `IN_PROGRESS` per worktree. Keep planning changes in `docs/` and keep this file current when project rules change.

## Product constraints

- CashSplitter is a private, local-first expense ledger for trusted groups; it is not a payment processor or a cloud-sync service.
- A group's members, expenses, ledger postings, balances, and imported records must remain scoped to that group. Never permit a posting that references a person outside its group.
- Financial history is append-only. Correct mistakes with reversing/corrective entries; do not mutate or erase posted financial records.
- Represent money as integer minor units (for example, cents). Every journal transaction must balance debits and credits exactly.
- Treat imported bundles as untrusted input. Validate schema, group identity, member references, amount bounds, duplicate IDs, and balanced postings before writing anything.
- A preview is mandatory before merging an imported bundle into an existing group. Preview must not modify storage.
- No account system or server-side trust is assumed. Exported group files contain private names and financial data; hashes detect accidental mismatch, not malicious tampering or authorship.
- Mobile-first, accessible operation and useful core behavior without a network connection are requirements, not later polish.
- The PWA must be installable on current stable Chrome for Android and accept CashSplitter bundle files from its share sheet through a Web Share Target; always retain an in-app file-picker fallback on other platforms.
- When WebMCP is available, expose a schema-defined tool for every meaningful app operation. Treat it as progressive enhancement so the manual UI works when the API is unavailable. Tools must call the same validated application/domain commands, preserve group scope, minimize private outputs, use read-only/consequential/untrusted-content hints appropriately, require explicit visible confirmation before writes, and remain same-origin by default.
- Use TypeScript `>7.0.0` and Vite `>8.0.0`. Use Biome for formatting/linting; OXC may replace it when speed is a demonstrated need. Pin and enforce tool versions in CI.
- Use the accepted subtle notebook-paper theme: very light warm yellow/off-white background, light purple/blue ruled lines, flat modern components, and readable non-cursive fonts. Do not use skeuomorphic decoration or faux handwriting.
- Put styling in `src/ui/styles.css`; keep HTML/Preact components semantic with minimal class hooks. Avoid inline styles, embedded style blocks, and CSS-in-JS for normal presentation.

## Working agreements

1. Read the relevant docs and existing code before changing a feature.
2. Keep changes small and focused; do not add options or abstractions without a product need.
3. Use three test layers: fast unit tests (Vitest, `pnpm test:unit`) for one function/object; integration tests for composed functions or a layer boundary such as IndexedDB; and end-to-end tests of the full app running in a browser (Playwright, `pnpm test:e2e`). Cover every user flow with readable scenarios.
4. Use dependency injection/inversion at real boundaries and wire production dependencies at the app composition root. Do not monkey-patch dependencies or globals in tests; inject small fakes for unit tests and use real adapters in integration/E2E tests where practical.
5. For implementation work, test money arithmetic, ledger invariants, import/merge edge cases, offline behavior, and mobile interaction. Run relevant tests and build before committing; do not claim checks passed unless they were run.
6. This project follows continuous delivery: once a task or subtask is complete, commit and push it to `main` promptly; never push unrelated files. The owner reviews what is deployed and reports issues as feedback or bug reports. The only blocker for pushing is a pipeline that is not green: if the latest `main` run is red or still running, wait for it (or fix `main` first) before the next push. Immediately after each push, start a subagent to watch the Actions and Pages deployment run through terminal green and to fix it if it fails; assign a new monitor after any fix push. The next slice may begin in its own worktree while that monitor runs.
7. Keep each vertical slice in its own `tasks/CS3-xx.md` file and list it in `tasks/backlog.md`; update its status and commit/PR reference. Use `READY` before work starts, `IN_PROGRESS` while it is being built, `DONE` once it is merged and `main` is green, and `BLOCKED` with a recorded reason when it cannot proceed.
8. Keep each ADR/PDR in its own `docs/decisions/<ID>.md` file and update `docs/decision-records.md` as the index when records change.
9. Do not modify the earlier CashSplitter repositories as part of this project unless explicitly asked.
10. Every new meaningful user operation registers a WebMCP tool and tests its schema, validation, group scope, confirmation, and unsupported-browser fallback. Purely visual changes do not need a tool.

## Validation bar

CI (`.github/workflows/pages.yml`) runs on pull requests and pushes to `main`: typecheck, Biome lint/format, Playwright tests, and the static PWA build. GitHub Pages deploys only after those checks pass on `main`. All three test layers (unit, integration, browser E2E) run through the single Playwright config in `tests/`. The functional acceptance criteria and proposed design are in `docs/functional-spec.md` and `docs/technical-design.md`; `docs/prior-art.md` records evidence and lessons from earlier versions.
