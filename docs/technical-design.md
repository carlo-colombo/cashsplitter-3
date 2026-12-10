# CashSplitter 3 — Proposed technical design

**Status:** planning document. Product/architecture choices recorded in [`decision-records.md`](./decision-records.md) are accepted; this is not application code.

## 1. Design goals

Keep the deployable app static and local-first, reuse the useful TypeScript/domain separation from the original CashSplitter, and avoid the large all-in-one service-worker runtime explored in later prototypes. The domain layer should be testable without a browser. The service worker should provide app-shell caching and a narrow Android share-target ingress bridge, not act as an API server or accounting engine.

## 2. Proposed architecture

```text
Mobile-first PWA UI
       │ commands / queries
       ▼
Group-scoped domain functions ─── pure split, validation, journal, merge logic
       │                              │
       ▼                              └── unit tests / invariant tests
IndexedDB repository (append-only records + schema version)
       │
Service worker (versioned shell cache + share-target file ingress)
       │
Static GitHub Pages deployment
```

Recommended project shape:

```text
src/
  domain/       groups, split allocation, ledger, balance projection, import validation
  storage/      IndexedDB schema, append/read operations, migrations
  share/        versioned export/import bundle codec and preview/merge planning
  ui/           screens, forms, accessible components, styles.css
  app/          routing and app composition
static/         HTML shell, manifest, icons, locally bundled assets
 tests/         domain tests, storage/import tests, browser end-to-end tests
 docs/          product and technical decisions
```

Use Node.js, TypeScript `>7.0.0`, Preact, and Vite `>8.0.0` for the static SPA. Use Biome for formatting and linting; OXC is an acceptable replacement if speed is a demonstrated need. Pin compatible versions in the lockfile and CI. Hash-based routes are compatible with GitHub Pages project paths. Keep domain logic separate from UI and storage; do not adopt HTMX/service-worker-as-server just because a prototype used it.

### Visual direction

Put authored visual styling in one dedicated file, `src/ui/styles.css`, imported once by the app. Components/HTML provide semantic structure with minimal class hooks; do not add inline style attributes, embedded `<style>` blocks, CSS-in-JS, or presentation logic to components. Use CSS custom properties for the theme.

Use a very light warm yellow/off-white page background with subtle horizontal ruled lines in a light purple/blue. Prefer a low-contrast repeating linear gradient; do not use aged-paper images, stains, faux texture, drop-shadow props, or other skeuomorphic decoration. Keep components flat and modern. Use a readable sans-serif/system font stack, comfortable line-height, and no cursive or fake handwriting fonts. Text, controls, focus rings, and validation messages must remain clear over the lines; check contrast at phone sizes.

## 3. Domain and ledger model

### Group scope

Every record has a `groupId`. Member IDs are stable opaque IDs scoped to a group. A domain command takes the group context and validates that all referenced payer, beneficiary, debtor, and creditor IDs belong to that same group. New expenses can use active members only; an archived member remains available for settling an outstanding balance. Do not model people as global users shared among groups; that caused unnecessary coupling in an earlier prototype and is not required by the product.

A group uses one currency initially. Keep currency metadata on the group and all monetary amounts in integer minor units. At group creation, validate the currency against the browser's supported ISO 4217 currency values and persist its standard fraction digits as immutable group metadata. Expense entry and arithmetic use that stored precision; never assume every currency has two fraction digits. Currency conversion and mixed-currency accounting are out of scope.

### Append-only records

Represent group setup and financial activity as immutable, uniquely identified records/events. A financial record includes a stable ID, group ID, event type, schema version, recorded timestamp, and canonical payload. Timestamps are for display/audit, not deduplication or trusted ordering. Stable IDs are generated with the platform crypto UUID API; imported IDs are preserved.

Suggested financial record types:

- `ExpensePosted`: description/date, payer contributions, split method/allocations, and balanced journal postings.
- `SettlementPosted`: payer/debtor, recipient/creditor, amount, and balanced postings.
- `TransactionReversed`: reference to the original record and inverse postings; optional replacement is a separate new expense/settlement.

Group creation, member addition, and member archival are also append-only records. Archiving preserves historical references; re-adding a person restores the same member ID.

### Double-entry rule

Each financial event is committed with its journal postings atomically. Use member subledger accounts. For an expense, debit each beneficiary's share and credit each payer's contribution; the sums must match the expense total. Define net position as `credits - debits`, where positive means the group owes the member. For a settlement from debtor to creditor, debit the creditor and credit the debtor by the same amount. Enforce:

```text
sum(debits) == sum(credits)
all amounts are safe non-negative integers
all account member IDs belong to the event's group
```

Derive each member's net position from the journal, with one documented sign convention. Verify that group member net positions sum to zero. Do not persist a second independently mutable balance source.

### Corrections

Never edit or delete committed journal legs. A reversal appends the exact inverse of the referenced transaction, once only; a replacement is a separate balanced transaction. UI views may present the original and correction together while preserving the audit trail.

## 4. Split calculation rules

Make allocation a pure domain function. Inputs are integer minor units, stable member IDs, and a strategy. It returns allocations that sum exactly to the total or a validation error. Equal splitting distributes remainder units in a deterministic order (stable member ID order is recommended). Ratio splitting uses integer weights and a deterministic remainder rule. Custom amounts must exactly equal the total; do not silently adjust the last beneficiary to hide invalid form data. Multiple payer contributions must also sum exactly to the expense total.

## 5. Local persistence and offline behavior

- Use IndexedDB for the append-only event/journal store; keep the storage adapter small and separate from domain rules.
- Write an event and all its postings as one database transaction. For import, validate the entire proposed batch and write the accepted records atomically.
- Use explicit database schema versions and tested migrations. If projections are added for performance, they are disposable/rebuildable from the immutable log.
- Cache only the static shell and locally bundled runtime dependencies in a versioned service-worker cache. Do not put mutable financial data in Cache Storage.
- Make first-load network requirements explicit. Test initial install, then offline reload and core actions. Avoid CDN dependencies for essential UI or logic.
- Provide an installable PWA manifest with app names, 192px/512px icons (including a maskable icon), standalone display, and `start_url`/`scope` under `/cashsplitter-3/`. Serve over HTTPS. Verify installation in current stable Chrome on Android; installation UX and eligibility can vary by version.
- Use hash routes or another GitHub Pages-safe route strategy; configure the correct `/cashsplitter-3/` base path in manifest, service-worker registration, and assets.

## 6. Portable share format and merge

Use a JSON bundle with an explicit media/type marker and schema version, e.g.:

```json
{
  "format": "cashsplitter.group",
  "version": 1,
  "groupId": "...",
  "exportedAt": "...",
  "group": { "name": "...", "currency": "..." },
  "records": []
}
```

The actual payload schema must be defined and validated during implementation. Do not rely on serialized object key order for identity. Canonicalize records before comparing content or use a well-defined content digest in addition to the stable record ID.

Import flow:

1. Parse and validate format, schema, group ID, record IDs, member references, integer amounts, and balanced postings. Do not impose a fixed file-size or record-count cap; if browser/device resources prevent parsing or preview, show a clear failure before any write.
2. Compare with local records for that group. Identical ID+content records are duplicates; missing records are candidates to append; same ID with different content or invalid dependency/order is a blocking conflict.
3. Display counts and relevant conflict details without changing IndexedDB.
4. On explicit confirmation, append the validated additions in one IndexedDB transaction. Cancel or any validation failure leaves storage unchanged.

Always show a Save/Download-to-file action for export on every platform; do not feature-detect to hide or gate it. Web Share can be an additional action after explicit user input, but it never replaces Save. Always show an in-app file picker for import on every platform; do not feature-detect to hide or disable it. Android share-target delivery is additive.

For current stable Chrome on Android, declare a Web Share Target in the web app manifest for CashSplitter JSON bundle files. For example:

```json
{
  "share_target": {
    "action": "/cashsplitter-3/share-target",
    "method": "POST",
    "enctype": "multipart/form-data",
    "params": {
      "files": [{ "name": "files", "accept": ["application/json", ".json"] }]
    }
  }
}
```

Keep the action inside the deployed app scope and adjust it with the Pages base path. GitHub Pages cannot process a dynamic POST itself, so the active service worker must intercept this one target request before it reaches the static host, persist the received file as a pending import in IndexedDB, then open the app's import-preview route. The page performs normal bundle validation and preview; the service worker must not apply ledger changes. Keep the pending file until the user confirms or cancels, then remove it; never put file contents in a URL. This is a narrow ingress exception to the shell-cache-only worker design. Verify this flow on an installed current stable Chrome on Android. The in-app picker remains the fallback on all platforms.

Do not put sensitive expense data into a public URL. Imported files are untrusted: escaping at UI boundaries and strict validation are mandatory.

## 7. Test strategy

Use three explicit layers; tests at one layer do not replace the others:

1. **Unit:** test one function or object at a time. Cover split allocation, rounding/remainders, membership validation, journal balancing, zero-sum balances, reversals, and import validation. Keep domain logic deterministic.
2. **Integration:** test a composition of functions or a boundary between layers using the real dependency where practical. Examples: repository + IndexedDB transaction atomicity/migrations; import validation + merge planning + IndexedDB commit; event projection + ledger functions. Verify persistence, rollback/no-write behavior, and append-only guarantees.
3. **End-to-end:** run the full application in a real browser with Playwright (recommended), Cypress, or an equivalent. Cover every user-visible flow: group and member management; each expense split method and multiple payers; settlements and corrections; export/share fallback; import preview, confirm, cancel, duplicates, and conflicts; Android share-target POST ingress; reload persistence; offline use after install; narrow viewport; and GitHub Pages base path. Add an installed-PWA smoke test on current stable Chrome for Android for manifest installation and receiving a bundle from the system share sheet; browser automation alone may not reproduce OS-level integration.

Use dependency injection and inversion of control at clear boundaries: pass storage, clock, ID generation, and platform capabilities into the domain/application composition rather than reading or replacing globals deep in logic. Wire production implementations once at the app composition root. Do not monkey-patch dependencies or globals in tests. Unit tests may supply small explicit fakes through injected interfaces; integration tests should use the real IndexedDB adapter, and end-to-end tests should exercise the running application rather than mock its internal layers. Add an abstraction only when it creates a real boundary, not just to satisfy a test.

Keep browser tests readable: name them as user scenarios, make setup and actions explicit, prefer accessible role/label/text locators over brittle CSS selectors, and keep helpers small and named for user actions. Use isolated test data/browser storage so scenarios are repeatable. Every primary flow should be understandable by reading the test without first reading application code.

Accessibility checks cover keyboard navigation, labels, focus, validation feedback, and accessible import/share dialogs. Use the smallest test layer that catches a regression; keep ledger, import, and money invariants extensively unit-tested. A passing browser happy path alone is insufficient for financial correctness.

## 8. CI and continuous delivery

A GitHub Actions workflow should:

1. Run on pull requests and pushes to `main`.
2. Install the pinned toolchain/dependencies reproducibly, including the selected browser-test runner and browser.
3. Run `tsc --noEmit`, Biome format/lint checks, all unit/integration tests, readable end-to-end flows, and a production build on every pull request. Enforce the TypeScript/Vite minimum versions in the package manifest and CI.
4. Deploy the build artifact to GitHub Pages only from `main` and only after tests/build pass.
5. Run a small post-deploy smoke check when practical; keep PR checks independent from deployment.

Deploy only the generated static artifact, not repository source/test files. Test the project-site base URL (`https://<owner>.github.io/cashsplitter-3/`) and service-worker scope. Keep dependency versions pinned and workflow permissions minimal.

## 9. Accepted decisions and remaining risks

The owner decisions are recorded in [`decision-records.md`](./decision-records.md): member subledger ledger model; Node + TypeScript + Preact + Vite; order-independent records with timestamps as metadata; no fixed import size/count limit with all-or-nothing merge; archive members; current stable Chrome on Android as the share-target acceptance platform; and a light notebook-paper theme implemented in a dedicated CSS file.

Remaining risk: with no fixed import cap, very large files may exceed a phone browser's available memory or processing time. Import validation and preview must complete before writes; any parse/resource failure must leave local data unchanged and explain the failure.

## 10. WebMCP tools (progressive enhancement)

WebMCP is a proposed Web Machine Learning Community Group API ([draft](https://webmachinelearning.github.io/webmcp/)) and is currently an origin-trial feature in Chrome ([Chrome guidance](https://developer.chrome.com/docs/ai/webmcp)). It is not a baseline dependency: feature-detect `document.modelContext`, register tools only when available, and keep every manual UI flow fully functional without it.

Register tools at the app composition boundary with JSON input/output schemas and concise names/descriptions. Tool handlers call the same validated application/domain commands and repositories as the UI; they must not access IndexedDB directly or duplicate business rules. Keep queries scoped to the requested group and return only the minimum private data needed. Mark queries with `readOnlyHint`, state-changing actions with `consequentialHint`, and imported/external content with `untrustedContentHint` where applicable. Require visible user confirmation before committing any consequential write or exporting private group data; cancellation must leave storage unchanged. Keep tools same-origin and do not set `exposedTo` unless a separately approved product need exists.

Each meaningful feature task registers its matching WebMCP tool and tests schema validation, group scope, confirmation/cancel behavior, and fallback when the API is unavailable. Purely visual layout changes do not need a tool.
