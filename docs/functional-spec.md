# CashSplitter 3 — Functional specification

**Status:** proposed requirements for the future PWA; no application implementation has started.

## 1. Product goal

A mobile-first, offline-first web app for a trusted group of friends or family to record shared travel expenses, understand balances, and exchange updates by sharing a group bundle. Each group is an independent ledger. CashSplitter records obligations; it does not move money.

## 2. People and groups

- A person creates a group with a name and a currency.
- The creator adds one or more participants. Each participant gets a stable ID within the group; display names are not identity credentials.
- People can be added to an existing group and archived without deleting history. Archived members cannot be selected for new expenses, remain visible in history, and can settle an outstanding balance. Re-adding an archived member restores the same member ID.
- A user can open a group, see its participants, expenses, activity, and calculated balances.
- Groups and participants are stored on the current device. There are no accounts, central group directory, or automatic cloud sync.

## 3. Expenses and splits

An expense records a description, date, one or more payers and amounts paid, participants who share the cost, and the allocation method. All payer and beneficiary IDs must belong to the same group.

Required allocation methods:

1. **Equal:** divide evenly; distribute leftover minor units deterministically so shares sum exactly to the expense total.
2. **Selected people, equal shares:** split evenly among a chosen subset of group members.
3. **Shares/ratio:** allocate by integer weights, such as 2:1:1.
4. **Custom amounts:** enter each person's exact share; the shares must total the expense amount.

Validation rejects zero/negative totals, empty payers or beneficiaries, non-finite values, unrecognized members, and allocations that do not exactly reconcile. Store amounts as integer minor units, never floating-point currency values.

## 4. Ledger, balances, and corrections

- Posted financial records are immutable and append-only. The UI must not overwrite or physically delete an expense or settlement.
- An expense produces one balanced journal transaction: total debits equal total credits in the group's currency. The postings encode each member's share and each payer's contribution.
- A settlement records a payment between two members of the same group and produces a balanced journal transaction.
- Balances are projections computed from the group's journal, not separately editable values. The sum of member net balances in a group must be zero.
- Corrections append a reversal referencing the original transaction and, when needed, a replacement transaction. The original remains visible in audit history with its correction status.
- Never create a cross-group posting or debt. A suggested settlement is always between members of the same group and never moves money itself.

## 5. Share and import

- A user can save a group's portable data bundle to a file on every platform. The Save/Download action is always visible and is never hidden by platform or capability detection. Web Share may be offered as an additional action after explicit user input; it never replaces or gates saving to a file.
- The bundle contains a format identifier and version, stable group ID, group metadata, stable member IDs, and append-only records needed to reconstruct the ledger. It contains no secrets or account credentials.
- On current stable Chrome for Android, the installed PWA is registered as a share target for CashSplitter bundle files. Choosing CashSplitter from Android's share sheet opens the import preview for the received file; the app never imports automatically.
- Always provide an in-app file picker for import and an explicit Save/Download-to-file action for export on every platform, without feature detection gating either control. Android share-target delivery is additive; other Android browsers retain the same picker and save-file actions without a share-target support promise.
- Importing a new group creates a local copy. Importing a bundle for a group already on the device opens a **preview before any write**.
- The preview reports records to add, already-present records to skip, and conflicts/errors. Matching immutable IDs with identical canonical content are duplicates. Same ID with different content, invalid group/member references, invalid amounts, unsupported versions, or unbalanced transactions block the merge; never silently overwrite local records.
- On confirmation, append only validated, missing records. The operation must be idempotent: importing the same bundle again adds no duplicates and does not change balances.
- There is no fixed file-size or record-count cap. If browser/device resources prevent parsing or preview, report the failure and leave local data unchanged; never silently truncate or partially import.
- Web Share and local file transfer do not authenticate a sender. A trusted-group member must review the preview. A checksum may detect accidental corruption but must not be presented as proof of authorship or protection from tampering.

## 6. Offline and privacy behavior

- The PWA is installable on current stable Chrome for Android over HTTPS, with an app manifest, suitable icons, standalone display, and an offline-capable app shell.
- After first successful installation/load, core group, expense, balance, export, and import flows work without a network connection.
- User data remains in browser storage on that device unless the user exports it. Explain that browser storage can be cleared and that a shared export contains names and financial details.
- Static runtime dependencies must be available offline; a CDN-only dependency is not acceptable for the core shell.
- No analytics, payments, remote API, login, or background sync is in scope for the initial version.
- The implementation toolchain must use TypeScript `>7.0.0` and Vite `>8.0.0`. Use Biome for linting and formatting; OXC may replace it when speed is a demonstrated priority.
- Testing must include three readable layers: unit tests for one function/object, integration tests for composed functions or a layer boundary such as IndexedDB, and end-to-end tests of the full application running in a browser. Use dependency injection/inversion at real boundaries; do not monkey-patch dependencies in tests.
- Every user-visible product flow must have readable browser end-to-end tests, using Playwright, Cypress, or an equivalent browser automation tool. Tests should read like short user scenarios, not require knowledge of internal implementation details.

## 7. Mobile-first usability and accessibility

- Use a light notebook-paper theme: very light warm yellow/off-white page, subtle light purple/blue horizontal ruled lines, and a flat modern interface. Do not use skeuomorphic effects or fake cursive; use readable fonts.
- Keep visual styling in a dedicated CSS file. Components/HTML should contain semantic structure and minimal class hooks, not inline styles, embedded style blocks, or styling logic.
- Design for a narrow phone viewport first; forms and primary actions are usable by touch without horizontal scrolling.
- Use semantic labels, keyboard-operable controls, visible focus, sufficient contrast, and clear validation/error text.
- Keep expense amounts, payer(s), split participants, and resulting per-person shares visible before an expense is posted.
- Handle unavailable Web Share API, offline status, empty groups, import errors, and service-worker updates with clear user feedback.
- When WebMCP is available, expose a schema-defined agent tool for every meaningful app operation. This is a progressive enhancement; manual UI flows remain fully functional without WebMCP. Tools must use the same validated, group-scoped application operations; read-only queries must minimize private output, and writes/imports must require clear user confirmation.

## 8. Acceptance criteria for implementation

1. Create a group and add participants; all generated IDs remain stable across reload and import.
2. Add expenses using each required split method; test exact minor-unit reconciliation, including remainders and multiple payers.
3. Reject attempts to post with a person from another group, an unknown ID, or an unbalanced allocation.
4. For every posted journal transaction, debits equal credits; for every group, net member balances sum to zero.
5. Correct a posted transaction through reversal/replacement and confirm the original remains in history.
6. Export a group, transfer/import it on another browser, preview a same-group merge, confirm it, and verify duplicate re-import is a no-op.
7. Reject malformed or conflicting import bundles before storage changes; verify canceling the preview also changes nothing.
8. Create, add an expense, reload, and view balances with the browser offline after app assets have been cached.
9. Install the PWA on current stable Chrome for Android and share a valid CashSplitter bundle to it from the Android share sheet; the app opens an import preview without writing data until confirmation.
10. Run automated unit, integration, and browser tests in GitHub Actions; deploy to GitHub Pages only after the required checks pass.
11. Cover every user flow end-to-end in readable browser scenarios, including group/member management, each split method, corrections/settlements, share/export, Android share-target receipt, import preview/confirm/cancel/conflict handling, and offline use.
12. Exercise the primary flows at a phone-sized viewport; verify keyboard/accessibility behavior and that the paper lines do not reduce text/control readability.
13. When WebMCP is supported, discover and invoke tools for meaningful user operations with validated schemas, group-scoped results, and explicit confirmation for consequential writes; verify ordinary UI flows still work when WebMCP is unavailable.

## 9. Explicitly out of scope initially

- Payment processing, bank integrations, automatic currency conversion, and cross-currency groups.
- User accounts, permissions, remote synchronization, real-time collaboration, and sender authentication.
- Editing or deleting posted financial history in place.
- A server-side database or an automatic backup service.
