# CashSplitter 3 — Accepted decision records

**Status:** Decisions below are accepted from the owner's answers and explicit requirements. Unselected options have been removed. The functional and technical specifications must follow these decisions.

## ADR-001 — Ledger account model and sign convention

**Decision:** Use member subledger accounts. For an expense, post beneficiary shares as debits to member accounts and payer contributions as credits to member accounts. Define a member's net position as `credits - debits`; positive means the group owes that member.

**Example:** Alice pays 100 and shares 40, Bob shares 60: debit Alice 40, debit Bob 60, credit Alice 100. Alice is owed 60; Bob owes 60. A Bob-to-Alice settlement debits Alice 60 and credits Bob 60.

**Rationale:** This is the smallest balanced model that directly derives each member's net position. It is an obligation ledger, not a representation of bank-account balances. Unit tests must prove every transaction balances and group net positions sum to zero.

## ADR-002 — App/build stack

**Decision:** Use Node.js, TypeScript `>7.0.0`, Preact, and Vite `>8.0.0`. Use Biome for formatting and linting. OXC is an acceptable replacement if its speed provides a concrete benefit; do not run both toolchains without a need.

**Rationale:** The owner selected mainstream Node/Vite tooling while retaining TypeScript and Preact, with explicit modern-version floors. Build static assets for GitHub Pages. Pin compatible Node and dependency versions in CI. Keep Playwright as the recommended browser E2E runner unless implementation reveals a concrete issue.

## ADR-003 — Cross-device record metadata and deterministic replay

**Decision:** Use an order-independent ledger. Stable record IDs define identity; timestamps are audit/display metadata only. Ledger totals must be derived commutatively. Reversals and other dependencies refer to explicit record IDs. Use a stable ID tie-break only for display ordering.

**Export metadata:** Retain the user-entered expense date, recorded timestamp, and stable record ID in exported bundles. None is proof of authorship.

**Rationale:** Manual file exchange does not provide a trustworthy shared clock or sequence. Avoid distributed sequencing unless future requirements demonstrate that causal ordering is necessary.

## PDR-001 — Import size limit and conflict behavior

**Decision:** Do not impose a fixed file-size or record-count limit. Keep import all-or-nothing: any invalid or conflicting record blocks the batch and leaves local storage unchanged.

**Implementation consequence:** Validate bundle structure and records before writing. If device/browser resource limits prevent parsing or previewing a large file, show a clear failure and leave storage unchanged. Do not silently truncate or partially import.

**Rationale:** The owner chose no explicit limit while retaining the safer all-or-nothing merge behavior. Large files can still exceed mobile device resources; this remains a known operational risk.

## PDR-002 — Member removal

**Decision:** Archive members rather than deleting them. Keep historical references and display archived members in the group's history. Archived members cannot be selected for new expenses, but remain eligible for settlements until their balance is zero. Re-adding an archived member restores the same member ID.

**Rationale:** Archiving preserves immutable ledger history while allowing groups to stop using a participant in new expenses.

## ADR-004 — Android install/share-target support boundary

**Decision:** Support current stable Chrome on Android for PWA installation and receiving CashSplitter bundle files from the system share sheet. Retain the in-app file picker as the import fallback on all platforms; other Android browsers are not promised share-target support.

**Acceptance:** Verify installation, share-target file delivery, preview, confirm/cancel, and offline reload on a real supported Android device.

**Rationale:** This gives the project a specific, testable Android support target while preserving imports where OS share-target support is unavailable.

## PDR-003 — Light notebook-paper visual theme

**Decision:** Use a subtle notebook-paper theme: a very light warm yellow/off-white page with thin, light purple/blue horizontal rules. Keep the interface flat and modern, not skeuomorphic. Use readable non-cursive typography; never use fake cursive.

**Implementation guidance:** Prefer CSS color tokens and a subtle ruled-line gradient over paper images, stains, shadows, or decorative notebook props. Keep the rules low-contrast enough that they do not compete with text, controls, focus indicators, or validation messages. Choose final colors and font sizes by checking contrast and readability on phone-sized screens.

**Rationale:** The page should feel lightly paper-inspired without imitating a physical notebook or reducing usability.

## PDR-004 — Keep styling in a stylesheet

**Decision:** Put visual styling in a dedicated CSS file, imported once by the app. Keep components and HTML focused on semantic structure with only the class hooks needed to apply styles. Avoid inline style attributes, embedded `<style>` blocks, and CSS-in-JS for ordinary presentation.

**Rationale:** Centralized CSS keeps the theme consistent and easy to adjust without mixing layout and visual rules into component logic or markup.
