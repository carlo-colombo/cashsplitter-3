# CashSplitter 3 — Prior-art review

**Method:** read-only source inspection of sibling projects under `/home/carlo/projects`. No tests or builds were run as part of this review. Findings describe inspected code and docs, which sometimes disagree.

## At a glance

| Project | Useful patterns | Gaps / cautions |
|---|---|---|
| `CashSplitter` | TypeScript + Preact SPA; domain logic separated from routes/UI; group-level operation model; split methods; tests for model/merge/components; Deno CI and Pages deployment | localStorage rather than IndexedDB; no service worker or manifest observed; Bulma loaded from CDN; docs call sharing/offline coming soon even though some sharing UI exists; operation model includes removals despite append-only documentation |
| `cashsplitter-2` | Static mobile-first PWA; IndexedDB append-only event store; explicit event replay; integer cents; expense/member validation; equal/shares/custom splits; settlements; unit + Playwright tests; Pages deploy gated by tests and deployed smoke test | in-memory sequence counter resets; no import/export; full replay on reads; data store/event logic needs more boundary/invariant coverage; event-based deletion hides history instead of preserving a visible correction experience |
| `cashsplitter-htmx-sw` | Local-first IndexedDB and event/projection model; PWA shell cache; group expenses and split variants; Playwright scenarios; explicit double-entry intent | one very large service worker owns UI, routing, storage, and accounting; external CDN bootstrap weakens cold offline; positional member IDs; 32-bit checksum is not security; weak validation and HTML escaping risks; source inspection found potential accounting/consistency issues; no evident production deployment workflow |

## 1. `CashSplitter` (original TypeScript project)

### Evidence

- `README.md` documents groups, participants, single/multiple payers, equal/subset/custom splits, balances, local persistence, conflict merge, and a stated append-only transaction policy.
- `src/model/Group.ts` and related operation modules separate group operations and transaction movements from UI. `src/model/operations/addTransaction.ts` handles integer remainder distribution; `src/model/Balance.ts` derives balances.
- `src/merge/merge.ts` checks group identity/member/transaction conflicts and combines deduplicated operation records. `src/model/GroupSerialization.ts` handles serialization and format checks.
- `src/storage/GroupStorage.ts` uses localStorage with a group index. Routes include group sharing UI, while README still lists sharing and full offline as coming soon.
- `.github/workflows/test-and-deploy.yml` runs format, lint, and Deno tests; the build deploys to Pages and also creates PR previews.

### Reuse as ideas

Keep domain logic separate from presentation, prefer explicit IDs and a well-defined group serialization, retain deterministic minor-unit split handling, and maintain model-level tests. Hash routing and the static build/deploy path are compatible with Pages.

### Do not assume

The existing serialized Group2/localStorage representation should not automatically become the v3 schema. Storage migration and operation compatibility would need explicit design. The code/docs have status and immutability inconsistencies, and the external CSS CDN means the inspected app shell is not reliably offline.

## 2. `cashsplitter-2`

### Evidence

- `AGENTS.md` describes a browser-only HTMX app where the service worker routes API-like requests and reads/writes IndexedDB.
- `src/db/store.js` stores event records in IndexedDB. `src/db/events.js` projects groups, members, expenses, payments, and balances from events. Split rules are in `src/lib/split.js`; expense handlers in `src/api/expenses.js` validate inputs and group membership.
- The domain includes expense and settlement events and integer-minor-unit balances. Tests include `tests/unit/events.test.mjs`, `tests/unit/split.test.mjs`, and Playwright E2E scenarios.
- `.github/workflows/deploy.yml` gates Pages deployment on `npm test` and runs production smoke tests. Pages path handling is centralized in `src/lib/config.js` and hash routes.

### Reuse as ideas

IndexedDB suits local-first data; event replay gives a clear source of truth; split and ledger logic deserve isolated tests; deployment should be gated by tests and include a live smoke check; no backend keeps operational complexity low.

### Do not assume

The event store's sequence counter is in memory and restarts, so ordering needs a durable deterministic rule. Imports/backups are absent. Projection rebuilding replays all events, which may be fine initially but should be measured before optimizing. Deletion events hide records; v3 should use visible reversals/corrections to align with immutable ledger semantics. A globally shared user model is not needed for the requested group-bound identity model.

## 3. `cashsplitter-htmx-sw`

### Evidence

- `README.md` documents a zero-build app using vanilla JS, HTMX, Bulma, Dexie, and a service worker. `sw.js` owns command handling, IndexedDB event/projection logic, generated HTML, and cache behavior.
- It includes expense splits, ledger postings, balances, and tests in `tests/`. `.github/workflows/playwright.yml` runs tests but no production Pages deployment workflow was evident in the inspected files.
- The app loads core libraries from external CDNs. Service-worker installation precaches these assets, but a failed `cache.addAll` can compromise installation and a cold first use is not guaranteed offline.
- Inspection found positional member IDs, a non-cryptographic checksum, and input/rendering paths that warrant stricter validation and escaping. The accounting/posting code and documentation need independent invariant tests before reuse.

### Reuse as ideas

A static shell, an IndexedDB event log, and local projections are viable for this product. Test initial install separately from offline reload; vendor critical dependencies; and test every ledger invariant directly.

### Do not reproduce

Avoid putting UI rendering, routing, persistence, split calculations, and accounting into one service worker. A worker should cache the shell; normal app modules should own domain/storage behavior. Treat local share/import as an explicit feature (with preview), not as an implied capability of having an event log.

## Cross-project conclusions

1. Keep the system serverless and local-first, but add an explicit, versioned export/import contract so participants can exchange updates.
2. Use stable IDs and group-scoped validation for every member reference. Do not allow cross-group postings.
3. Keep all financial arithmetic in integer minor units and make balanced journal invariants executable as tests.
4. Store financial history append-only; represent corrections as reversals and replacement records rather than silently hiding/deleting history.
5. Keep domain logic independent of UI and service-worker lifecycle. The service worker should own static asset caching only.
6. Offline readiness includes locally available dependencies, correct GitHub Pages subpath configuration, update behavior, and automated offline tests—not just an IndexedDB store.
7. CI should test and build PRs, deploy only a successful `main`, and smoke-test the deployed Pages site.
