# Unifolio — Autonomous Task Backlog

This is the queue the `/next-task` command works through. Run it on a loop
(`/loop 45m /next-task`) and each tick completes ONE task as its own draft PR.

## Status legend

- `[ ]` — not started
- `[x]` — done: a draft PR is open, waiting for your review (NOT merged)
- `[~]` — skipped: the loop hit something it shouldn't decide alone — read the note
- `🚧 BLOCKED` — do not start; waiting on a decision or another task

## Rules the loop follows

- One task per run, strictly in scope. No drive-by refactors.
- `npm run build` must succeed and no NEW lint errors introduced before a PR opens.
- Draft PRs only. Never merge. Never push broken code.
- If a task is ambiguous, risky, or needs a human — mark it `[~]` and stop.

---

## Tier V — Visual Identity Overhaul (HIGHEST PRIORITY)

- [x] **V1 — New default theme + theme-system overhaul.** (PR #23)
  In one coherent PR:
  - In `src/lib/themes.js`, add a new theme `liquidglass` — an "Apple Liquid
    Glass / Hyperclean Finance" aesthetic: refined, institution-grade, premium,
    minimal. Translucent/frosted glass panels, subtle blur, soft hairline
    borders, layered depth, muted gradients, restrained highlights. A
    sophisticated near-neutral base with ONE calm accent; semantic green/red
    reserved strictly for financial up/down. Professional and highly readable,
    not gimmicky. Make a strong cohesive design decision and execute it fully.
  - Set a modern, highly-readable font (Inter or comparable geometric sans) as
    the app default via the Tailwind/CSS font stack.
  - In `src/lib/ThemeContext.jsx`: make `liquidglass` the `DEFAULT_THEME`, and
    remove the random-theme-on-load behavior for guests and non-Pro users — they
    must ALWAYS get `liquidglass`, never a random theme.
  - Gate ALL other themes behind Pro: non-Pro users can only use `liquidglass`.
    Update `ThemeSelector.jsx` so every non-default theme is locked for non-Pro
    (it currently only locks `theme.pro` themes), with clear "Themes are a Pro
    feature" messaging.
  - Rainbow cycling: the living-theme hue animation in `ThemeContext.jsx`
    (~lines 164-228) runs for ANY `isLiving` theme. Restrict it so active
    rainbow hue-cycling ONLY runs for the explicit Rainbow Pro theme(s)
    (`rainbow` / `prismatica` / rainbow-tagged pro themes). The new default and
    all non-rainbow themes must never cycle.
  - Remove any remaining Base44 visual indications (page `<title>`, favicon,
    meta tags in `index.html` / `public/`).
  Preserve all existing themes and the themes feature; preserve functionality.

- [x] **V2 — Hyperclean UI polish: app shell & primitives.** (PR #27)
  Apply the new visual system to `src/components/layout/` (Sidebar, Topbar,
  AppLayout) and `src/components/ui/` (cards, buttons, inputs, tabs, dialogs):
  translucent glass panels, soft hairline borders, generous consistent spacing,
  refined typography. Remove boxy/outlined/"Windows-looking" panels and heavy
  borders. Everything must use theme CSS variables (no hard-coded colors). No
  loud colors except intentional semantic financial states. Preserve behavior.

- [x] **V3 — Hyperclean UI polish: data surfaces.**
  Apply the new visual system to Dashboard, Holdings, Accounts, Performance,
  Transactions, Insights: refined cards, clean readable tables, clear layout
  hierarchy, polished empty and loading states, better responsive behavior.
  Use theme variables only. Preserve all functionality and existing flows.

- [x] **V4 — UI review & polish pass.**
  After V1-V3, audit the new UI against the hyperclean "Liquid Glass" direction
  (see `.claude/agents/ui-reviewer.md`): visual hierarchy, consistency, spacing,
  typography, responsive behavior, empty/loading states. Fix remaining polish
  gaps. Branch from the latest UI-overhaul branch so it builds on V1-V3.

## Tier 0 — Correctness: calculations & metrics (do first)

- [x] **T00 — Fix security currency mislabeling (USD securities shown as CAD).** (PR #19)
  BUG: a USD-listed security (e.g. TTWO) displays its value in CAD — the number
  is right, the currency label is wrong. ROOT CAUSE (already diagnosed): in
  `src/lib/csvParser.js`, the currency fallback chains for securities/holdings/
  transactions include the *account* currency — e.g.
  `row.CurrencyPrimary || account.currency || 'USD'` (IBKR path, ~10 spots) and
  several hard `|| 'CAD'` defaults (~6 spots). A security's NATIVE currency must
  never inherit the account's denomination — a USD stock held in a CAD account
  is still USD.
  FIX:
  - Remove `account.currency` from every *security/holding/transaction*
    native-currency fallback. Derive currency from the broker's per-security
    field (IBKR `CurrencyPrimary`; Wealthsimple `market price/value currency`);
    when absent, resolve from the security's listing/exchange via
    `listingResolver` (NASDAQ/NYSE → USD; TSX/Cboe Canada → CAD). Only a neutral
    last-resort default if genuinely unknown.
  - Replace hard `|| 'CAD'` security-currency defaults the same way.
  - Do NOT change `account.currency` where it legitimately describes the account
    entity itself or a cash balance — only the security-currency derivation.
  - Verify with the `qa` sub-agent. Triple-check by grepping every `currency:`
    and `listing_currency:` assignment in `csvParser.js` and confirming each
    uses the security's own currency, never the account's.
  This is money-correctness — get it exactly right.

- [x] **T00b — Fix duplicate `currency` object key in `PortfolioDataContext.jsx`.** (PR #21)
  `src/lib/PortfolioDataContext.jsx` around line 251 has a duplicate `currency`
  key in an object literal — JavaScript silently keeps only the last one, which
  can mislabel a holding's currency. Determine which value is correct (the
  security's own native currency, consistent with the T00 fix), remove the wrong
  duplicate, and confirm `npm run build` still passes.

- [x] **T00c — Close the Wealthsimple currency-map gap.** (PR #22)
  Per the PR #19 audit: `src/lib/csvParser.js` line ~229 — the
  `wealthsimple_holdings` column map still lists `'account currency'` as a
  fallback for the security `currency` field, so `deriveSecurityCurrency` can
  receive the account currency as if authoritative. Drop `'account currency'`
  from that map (or have `parseHoldingsRows` read a dedicated market-price
  currency column distinct from account currency) so a security's currency is
  never seeded from the account.

- [x] **T01 — Add Vitest + test the core holdings/transaction math.**
  Add `vitest` as a dev dependency, a `vitest.config.js`, and a `test` script to
  `unifolio-wealth-core/package.json`. Then write unit tests for
  `src/lib/transactionEngine.js` covering every column documented in
  `docs/HOLDINGS_MATH.md`: quantity, FIFO average price, cost basis, market
  value, unrealized P/L, realized P/L (FIFO), dividends, total return, daily
  P/L, % of portfolio. Use the worked examples in that doc (TTWO, MSFT, VOO,
  NVO from the IBKR sample) as fixtures with their stated expected values. Any
  result that cannot match the doc is a real bug — call it out in the PR body.

- [x] **T02 — Test the tax, FX, and ETF X-Ray engines.** (PR #20)
  (Vitest is added by T01; if it is not present on your branch base, add it as
  part of this PR.) Write unit tests for: the tax engine (`calcTaxSummary`,
  `calcACBByTicker` — ACB, superficial-loss detection, 50% inclusion rate); FX
  conversion (`exchangeRates.js` / `resolveFx` — and assert no aggregation sums
  across currencies without conversion, per `HOLDINGS_MATH.md` §13); and the
  ETF X-Ray engine (`buildEtfXRay`, `calcTrueExposure`, `calcHealthScore`).

- [x] **T03 — Correctness audit of every calculation engine.** (PR #28 — 2 fixed, 13 in `docs/CALC-AUDIT.md`)

- [x] **C1 — Fix tax-engine cross-currency summing (CALC-AUDIT R3/R4, HIGH).**
  `src/lib/taxEngine.js` — `calcCapitalGainsByYear` and `calcDividendsByYear`
  sum USD and CAD amounts with no FX conversion, so annual capital-gains,
  taxable-inclusion, and dividend-income totals are a meaningless currency mix.
  Convert every amount to the user's base currency before summing. Money math —
  get it exactly right.

- [x] **C2 — Fix realized P/L excluding Canadian/dotted tickers (CALC-AUDIT R7, HIGH).**
  `src/lib/csvParser.js` — `buildRealizedPositionsFromTrades` filters out every
  ticker containing a `.`, silently excluding all Canadian-listed securities
  (`.TO`/`.NE`/`.V`) and US dual-class tickers (`BRK.B`) from realized-P/L FIFO.
  Remove/repair that filter so dotted tickers are included.

- [x] **C3 — Work through the remaining CALC-AUDIT findings.**
  Address the remaining items in `docs/CALC-AUDIT.md` (R1, R2, R5, R6, R8-R13):
  daily-P/L % denominator, total-return fees term, T5008 CSV escaping, stacking
  cross-currency key, and the lower-severity items. Fix what is safe and clear;
  for R1 (sell-commission double-count — incompatible fee conventions needing
  dual-source fixtures) only fix if it can be done safely and verifiably,
  otherwise leave a precise note.

## Tier D — Functional QA & debugging

- [x] **D1 — Full functional debugging sweep.** (PR #24 — 2 fixed, 10 in docs/BUG-AUDIT.md)
  Following `.claude/agents/debugger.md`, systematically trace the critical
  flows for bugs: auth & account signup/sign-in/reset, the Plaid integration
  (`api/plaid/*`), CSV/IBKR import, and the core data-load paths. Fix clear
  low-risk bugs in scope. For everything else, write a structured report to
  `docs/BUG-AUDIT.md` (flow, symptom, file:line, severity, suggested fix) so the
  findings can be triaged into new tasks. Run build/lint/tests.

- [x] **D2 — Playwright E2E smoke tests.** (PR #25)
  Playwright is already a dependency. Add a `playwright.config.js`, a `test:e2e`
  script, and smoke tests for the critical flows: app loads, the Welcome/sign-in
  page renders, demo-mode entry works, and primary navigation between pages
  works. Keep it a lightweight, reliable smoke suite — not exhaustive coverage.

- [x] **D3 — Fix MFA bypass at sign-in (BUG-AUDIT B1, HIGH / security).** (PR #26)
  A user with TOTP/MFA enrolled reaches the full app with only a password.
  Supabase returns an AAL1 session on sign-in; `AuthenticatedApp` swaps to the
  routed app the instant `isAuthenticated` flips, unmounting `Welcome` before
  `MfaChallenge` can mount, and no AAL2 gate exists in the protected-route tree.
  FIX: enforce an AAL2 gate — if the user has an MFA factor enrolled, do not
  render the protected app until the MFA challenge is satisfied (use
  `supabase.auth.mfa.getAuthenticatorAssuranceLevel`). Non-MFA users unaffected.
  Security fix — be precise and conservative.

- [x] **D4 — Plaid initial sync misses transactions (BUG-AUDIT B6).** (PR #29)
  `api/plaid/exchange.js` initial sync uses an inline `syncItem` that skips
  `investmentsTransactionsGet`, so no transactions import on first Plaid
  connect. Make the initial sync use the same transactions-importing path as
  the regular sync.

- [x] **D5 — Portfolio load failures fail silently (BUG-AUDIT B4).**
  A transient Supabase error makes portfolio data fall back to an empty bundle,
  so the app renders "you have no portfolio" with no retry. Distinguish "empty"
  from "failed to load"; show an error state with a retry action.

- [x] **D6 — Remove dead/broken `ProtectedRoute.jsx` (BUG-AUDIT B2).**
  `src/components/ProtectedRoute.jsx` references `authChecked` / `checkUserAuth`
  / `authError.type` that no longer exist in `AuthContext` — dead and broken.
  Remove it (or repair if still wired). Verify the "user not registered" path
  still works or is intentionally gone.

## Tier 1 — Safe hardening (low risk, merge fast)

- [x] **T04 — Replace the Base44 boilerplate README.**
  `unifolio-wealth-core/README.md` still says "Welcome to your Base44 project."
  Write a real README: what Unifolio is, prerequisites, env vars, the
  dev/build/lint/typecheck/test commands, and the `src/` layout.

- [x] **T05 — Add `unifolio-wealth-core/.env.example`.**
  Document every env var the app reads. Frontend: `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`, `VITE_FINNHUB_API_KEY`, `VITE_FRED_API_KEY`.
  Serverless (`api/`): `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`,
  `PLAID_WEBHOOK_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`. One-line comment
  each, placeholder values only — never real secrets. Exclude `VITE_BASE44_*`.

- [x] **T06 — ESLint cleanup.**
  Run `npm run lint`. Fix only mechanical issues (unused imports/vars, etc.).
  Zero behavior change.

- [x] **T07 — Console-noise cleanup.**
  Remove stray debug `console.log` calls in `src/`. Keep intentional
  `console.warn` / `console.error`.

- [x] **T08 — Loading & empty states for `src/pages/Performance.jsx`.**
  Ensure a proper loading state and a graceful empty state (no blank flash).

- [x] **T09 — Error boundary coverage.**
  Confirm `ErrorBoundary` wraps route content so one page crash can't
  white-screen the app. Add coverage if missing.

## Tier 2 — Known-issue hardening (medium risk, review carefully)

- [x] **T10 — Entity-read guards.**
  Audit Supabase/entity reads in `src/lib/*Context.jsx` and pages for access
  that can throw on a null/404 response. Apply a consistent try/catch →
  safe-default pattern.

- [x] **T11 — Memoize `PortfolioDataContext.jsx`.**
  Ensure the context `value` is wrapped in `useMemo` and expensive derived data
  is memoized, to cut re-renders. No behavior change.

- [x] **T12 — Currency-formatting consistency.**
  Find places rendering money without the shared `formatCurrency` helper
  (`src/components/shared/ValueDisplay`). Route them through it.

- [x] **T13 — Stale realtime refresh — investigate `LiveDataContext`.**
  Investigate the stale-refresh issue. If the fix is clear and contained, make
  it. If not, write findings in the PR body and mark this `[~]`.

- [x] **T14 — Harden the `api/` serverless functions.**
  For `api/yquote.js`, `api/chart.js`, `api/audit/write.js`,
  `api/account/delete-all.js`, and `api/plaid/*`: add input validation,
  consistent error responses, and ensure no secret values are logged or
  returned. Behavior-preserving robustness only — do not change what the
  functions do.

## Tier 3 — Base44 removal

- [x] **T15 — Remove Base44 entirely, including its two dead pages.** (PR #17)
  Both Base44-backed pages are already unreachable — `DebtsAndBalances`'s
  `/debts` route is commented out in `src/App.jsx`, and `PredictionMarkets` is
  not routed at all. In one branch/PR:
  - Delete `src/pages/DebtsAndBalances.jsx`, `src/pages/PredictionMarkets.jsx`,
    `src/components/debts/`, `src/components/predictionmarkets/`, and
    `src/lib/debtEngine.js` (verify nothing else imports each first).
  - Remove the commented-out `/debts` route line in `src/App.jsx`.
  - Delete `src/api/base44Client.js`, `src/lib/app-params.js`, the `base44/`
    directory; remove `@base44/sdk` + `@base44/vite-plugin` from `package.json`
    and `vite.config.js`; remove `VITE_BASE44_*` env usage; fix the stale
    Base44 comment in `src/lib/aiReports.js`.
  - Done when `grep -ri base44 src api` is empty and `npm run build` succeeds.
  Mostly deletion of unreachable code, but a large diff — one reviewable PR.

## Tier 4 — Performance & polish (higher review burden)

- [x] **T16 — Lazy-load heavy routes.**
  `three`, `recharts`, `react-quill`, `react-leaflet` are heavy. Code-split the
  routes/widgets that use them with `React.lazy` + `Suspense`. Verify each
  route still works.

- [x] **T17 — Accessibility pass on sidebar + topbar.**
  Keyboard navigation, visible focus rings, and `aria-label`s on icon-only
  controls in `src/components/layout/`. No visual regressions.

## Tier X — Discovery (self-generates more work)

- [x] **DX1 — Improvement-discovery audit.**
  Broad audit — architecture/scalability, performance, product/UX, code
  quality, cohesion — producing a prioritized `docs/IMPROVEMENTS.md` of 15-30
  concrete, well-scoped improvement tasks (each with area, why, effort, file
  refs). Discovery only — no app-code changes. Findings feed back into this
  backlog.

## Tier INT — Integration & deploy

- [x] **INT — Integrate completed task branches into one cohesive PR.**
  Create an integration branch off `main`; merge in each `claude/auto/*` branch
  that has an open PR — the V1->V2->V3->V4 chain first (already stacked), then
  the independent task branches — resolving conflicts conservatively. Get
  `npm run build` and `npm run test` passing on the combined result. Open ONE
  draft PR titled "[auto] INT: Integrated release" to `main`. Do NOT merge it —
  it is the owner's one-click production deploy; Vercel preview-deploys the
  branch for a live look first. If a conflict resolution is genuinely ambiguous,
  choose the safer option and flag it in the PR body.

## Tier 5 — Correctness, Security & Reliability (next batch)

- [x] **I01 — Fix hardcoded FX rate in tax export (IMPROVEMENTS I01, money-correctness HIGH).**
  `src/components/transactions/TaxExportModal.jsx` line ~59 hardcodes
  `FX_CAD_USD = 0.7246` for ACB calculations in T5008 exports. This stale rate
  produces wrong adjusted cost bases whenever the real rate moves. Fix: pull the
  live CAD/USD rate from `useCurrency()` context (which already fetches Bank of
  Canada rates via `exchangeRates.js`). Fall back to the hardcoded constant with a
  visible warning in the modal UI ("Using estimated FX rate — live rate unavailable")
  only if the context rate is not yet loaded. Do not change the T5008 export format
  or ACB calculation logic beyond the rate source.
  **Files:** `src/components/transactions/TaxExportModal.jsx`, `src/lib/exchangeRates.js`

- [x] **I04 — Clear app localStorage on logout (IMPROVEMENTS I04, security/privacy).**
  `src/lib/AuthContext.jsx` wipes Supabase auth tokens on sign-out but leaves
  stock notes, cached price data, and user preferences on disk. On a shared device
  the next person can read these via DevTools. Fix: on the `supabase.auth.signOut()`
  path, iterate all localStorage keys with a `unifolio_` prefix and any explicitly
  known keys (`stockNotes`, price-cache keys). Remove them before or after the
  Supabase sign-out call. Do not clear any key that belongs to the Supabase session
  itself (those are cleared by Supabase). Verify sign-in still works normally after.
  **Files:** `src/lib/AuthContext.jsx`

- [x] **I21 — Replace `dangerouslySetInnerHTML` in chart.jsx with CSS custom properties (IMPROVEMENTS I21, security).**
  `src/components/ui/chart.jsx` lines ~61-75 inject chart colour variables via a
  `<style>` element using `dangerouslySetInnerHTML`. While currently safe (colours
  come from hardcoded theme tokens), any future path that allows user-supplied
  theme names or colour strings would be a stored-XSS vector. Fix: remove the
  `<style>` injection entirely. Apply the same CSS custom properties via a `style`
  prop on the chart-container div (e.g.
  `style={{ '--chart-1': colors[0], '--chart-2': colors[1], ... }}`). The existing
  CSS already reads these variables from the element scope, so no Recharts internals
  need to change. Verify chart colours still render correctly after the change.
  **Files:** `src/components/ui/chart.jsx:60-76`

- [x] **R5 — Fix T5008 CSV field escaping (CALC-AUDIT R5, data integrity MEDIUM).**
  `src/lib/taxEngine.js` — `exportT5008CSV` joins row values with `.join(',')` and
  no quoting/escaping. A security name or note containing a comma, double-quote, or
  newline shifts or corrupts every subsequent column in the generated T5008 file sent
  to a user's accountant. Fix: add a `csvField(v)` helper that wraps any value
  containing `,`, `"`, `\n`, or `\r` in double quotes and doubles any embedded
  quotes. Apply it to every cell in the T5008 row builder. Also apply to
  `exportEngine.js` if it has the same gap (check and fix). Write a unit test for
  `csvField` covering: plain value, value with comma, value with quote, value with
  newline, numeric, null/undefined.
  **Files:** `src/lib/taxEngine.js`, `src/lib/exportEngine.js`

- [x] **I13 — Replace swallowed `.catch(() => {})` blocks with structured error reporting (IMPROVEMENTS I13, reliability).**
  At least 6 promise chains in `src/lib/` and components end in empty catch blocks
  or bare `console.warn`, hiding runtime failures in production. Fix: create a
  `src/lib/reportError.js` utility — `reportError(context, err)` — that in dev
  logs `context + err.message` to `console.error`, and in prod logs to Supabase
  `audit_log` table (or silently if that table doesn't exist yet, no-op). Replace
  every empty `.catch(() => {})` and bare `.catch(e => console.warn(e))` found in
  `src/lib/LiveDataContext.jsx`, `src/lib/importPersistence.js`, and
  `src/components/accounts/CustomAssetModal.jsx` with `reportError(contextTag, e)`.
  For failures that affect visible user state, also surface a toast. No behavior
  change beyond errors becoming observable.
  **Files:** new `src/lib/reportError.js`, `src/lib/LiveDataContext.jsx`,
  `src/lib/importPersistence.js`, `src/components/accounts/CustomAssetModal.jsx`

- [x] **I02 — Restrict CORS from wildcard to app domain (IMPROVEMENTS I02, security).**
  `api/yquote.js`, `api/chart.js`, and `api/plaid/_client.js` set
  `Access-Control-Allow-Origin: *`, allowing any web page to proxy these endpoints
  and abuse rate limits. Fix: read `process.env.APP_ORIGIN` (set it to the
  production Vercel URL in `.env.example` with a comment). Use that value as the
  `Allow-Origin` header. Fall back to `*` ONLY when `NODE_ENV === 'development'` or
  when `APP_ORIGIN` is not set. Also handle the `OPTIONS` preflight if not already
  handled. Update `.env.example` with `APP_ORIGIN=https://your-app.vercel.app`.
  **Files:** `api/yquote.js`, `api/chart.js`, `api/plaid/_client.js`,
  `unifolio-wealth-core/.env.example`

## Tier 6 — Correctness, UX, Performance & Reliability (next batch)

- [x] **I22 — Redact env-var names from client-facing error message (IMPROVEMENTS I22, security).**
  `src/lib/supabaseClient.js` lines 16-19 print `"Add VITE_SUPABASE_URL and
  VITE_SUPABASE_ANON_KEY to .env.local"` — leaking internal env-var names to anyone
  who triggers this error (e.g. a misconfigured Vercel preview). Fix: replace the
  message with a generic `"Supabase is not configured. See the README for setup."`.
  Move env-var documentation to README / `.env.example` only (already there from T05).
  No behavior change — the stub still returns a no-op Supabase client.
  **Files:** `src/lib/supabaseClient.js:16-19`

- [x] **I07 — Page-specific empty states (IMPROVEMENTS I07, UX).**
  Every page with no data falls back to the same generic `EmptyPortfolioState`
  component regardless of context. Fix:
  - Transactions page: show "No transactions yet — import a CSV or connect Plaid" with
    a direct link to ImportCenter.
  - Performance page: show "No closed positions yet — realized P&L appears once you
    have sells recorded."
  - Accounts page: show "No accounts yet — connect Plaid or import manually" with
    Plaid connect and import CTAs.
  Create lightweight inline empty-state JSX inside each page (not shared components —
  they are page-specific). Remove the `<EmptyPortfolioState>` fallback from these three
  pages (keep it on Dashboard and Holdings where it is correct).
  **Files:** `src/pages/Transactions.jsx`, `src/pages/Performance.jsx`,
  `src/pages/Accounts.jsx`

- [x] **R10 — Fix daily-P/L percent denominator (CALC-AUDIT R10, money-correctness MEDIUM).**
  `src/lib/PortfolioDataContext.jsx` — `enrichHoldingsWithMarketData` computes
  `daily_pnl_percent = safeDivide(dailyPnl, costBasis) * 100`. Per `HOLDINGS_MATH.md`
  §10, daily P/L % must be `daily_pnl / (qty × price_yesterday)` — relative to
  yesterday's market value, not original cost basis. For a position far in the money,
  using cost basis understates the day's %. Fix: compute `prevDayValue = qty *
  previousClose` (both already in scope) and use that as the denominator.
  `previousClose` already falls back to `brokerPrice || currentPrice` so no new
  null-guard is needed. This is a visible number on every holding row — money math.
  **Files:** `src/lib/PortfolioDataContext.jsx` (find the `daily_pnl_percent` line in
  `enrichHoldingsWithMarketData`)

- [x] **I08 — Memoize expensive Holdings.jsx calculations (IMPROVEMENTS I08, performance).**
  `src/pages/Holdings.jsx` calls `filterHoldingsByDate()`, `buildRealizedTickerGroups()`,
  and `enrichHoldingsForHeatmap()` on every render without `useMemo`. With 500+ holdings
  these are O(n log n) or worse on each re-render. Fix: wrap each derived value in
  `useMemo` with correct dependency arrays (holdings, date-range, sort key). Also wrap
  the filtered/sorted display list in `useMemo`. No behavior change — pure performance
  improvement.
  **Files:** `src/pages/Holdings.jsx` (identify all expensive derived values near the
  top of the component and wrap with `useMemo`)

- [x] **I19 — Remove unused npm dependencies (IMPROVEMENTS I19, code quality).**
  `unifolio-wealth-core/package.json` lists packages that are not imported anywhere in
  `src/` or `api/`: `moment`, `lodash`, `discord.js`. These add install time, npm audit
  surface, and (for `moment`) risk being accidentally imported and bloating the bundle.
  Fix: confirm zero imports via `grep -r "moment\|lodash\|discord" src/ api/`, then
  remove each confirmed-unused package with `npm uninstall`. Run `npm run build` and
  `npm run test` after removal to ensure nothing breaks.
  **Files:** `unifolio-wealth-core/package.json`

- [x] **I23 — Add per-page error boundaries (IMPROVEMENTS I23, reliability).**
  A runtime error in any single page currently propagates to the root `ErrorBoundary`
  in `App.jsx` and white-screens the whole app. Fix: create a lightweight
  `PageErrorBoundary` class component that catches errors, renders a
  "Something went wrong on this page" panel with a Reload button, and leaves the
  sidebar and topbar intact. Wrap each `<Route element={...}>` (or each page's top-level
  return) in `<PageErrorBoundary>`. The root `ErrorBoundary` stays as a last resort.
  **Files:** new `src/components/shared/PageErrorBoundary.jsx`, `src/App.jsx`

## Tier 7 — Correctness, UX & Reliability (replenish batch 2026-05-24)

- [x] **B5 — Surface Plaid reconnect errors in the Accounts page (BUG-AUDIT B5, UX/reliability).**
  `src/pages/Accounts.jsx` renders `<PlaidReconnectButton itemId=... onReconnected=.../>` with
  no `onError` prop. `PlaidReconnectButton` reports every failure (link-token fetch error, network
  error, Plaid Link exit, post-reconnect sync error) exclusively through `onError?.()` — which is
  undefined so every failure silently no-ops. The user sees the button return to idle with zero
  feedback after a failed reconnect. Fix: add per-institution error state inside
  `Object.entries(grouped).map(...)` in Accounts.jsx; pass an `onError` handler to
  `PlaidReconnectButton` that sets it; render the error message near the affected institution card.
  No change to PlaidReconnectButton internals — just wire the prop that already exists.
  **Files:** `src/pages/Accounts.jsx` (~line 390), `src/components/plaid/PlaidReconnectButton.jsx`

- [x] **R6 — Fix stackHoldings cross-currency grouping key (CALC-AUDIT R6, MEDIUM).**
  `src/lib/stackingEngine.js` — `stackHoldings` groups by `asset_id || security_key || ticker || name`
  (lowercased). The `ticker`/`name` fallback can group the same symbol held in different currencies
  (e.g. a US listing and a CAD-quoted version) into one row whose financials are summed with no FX
  conversion — violating HOLDINGS_MATH §13. Fix: restrict the grouping key so it always includes
  the holding's `currency` when falling back to `ticker` or `name` (append `|${currency}` to the
  key in those branches). This prevents cross-currency merges without touching the common case
  (same ticker, same currency, same `asset_id`). Add a unit test for the ticker+currency grouping.
  **Files:** `src/lib/stackingEngine.js` (groupKey derivation), `test/stackingEngine.test.js`

- [x] **R8 — Fix unifiedAssetEngine daily-P/L % denominator (CALC-AUDIT R8, LOW).**
  `src/lib/unifiedAssetEngine.js` — `calculateUnifiedPortfolioMetrics` computes
  `totalDailyPnlPercent = totalDailyPnl / portfolioValue * 100`, dividing by today's value.
  HOLDINGS_MATH §10 requires `daily_pnl / value_yesterday`. Fix: change the denominator to
  `portfolioValue - totalDailyPnl` (yesterday's portfolio value, consistent with
  `portfolioEngine.js` and `stackingEngine.js` which both use this formula).
  **Files:** `src/lib/unifiedAssetEngine.js` (`calculateUnifiedPortfolioMetrics` function)

- [x] **I03 — Add file-size and cell-value validation to CSV import (IMPROVEMENTS I03, security/robustness).**
  `src/lib/csvParser.js` loads the entire CSV file into memory with no size cap and no cell-level
  validation. A 100 MB CSV can OOM the browser tab; a malformed ticker field can poison the
  holdings store silently. Fix: (1) In `src/pages/ImportCenter.jsx` drag-drop/file-input handler,
  reject files > 20 MB before parsing — show an inline error. (2) In `csvParser.js`
  `parseCSVText()`, after column mapping, validate each data row: ticker must be ≤ 20 chars and
  match `/^[A-Z0-9.\-]+$/i`; quantity must be a finite number; date fields must be ISO-parseable
  (or blank). Collect row-level validation errors in a `warnings[]` array instead of throwing;
  return them alongside the parsed data so the import review UI can surface them. Do not silently
  drop invalid rows — include them with a flag so the user can decide.
  **Files:** `src/pages/ImportCenter.jsx` (file handler ~line 150), `src/lib/csvParser.js`

- [x] **I06 — Surface live-data freshness indicator in Dashboard/Holdings topbar (IMPROVEMENTS I06, UX).**
  `src/lib/LiveDataContext.jsx` already tracks `apiLastFetched` (a timestamp updated on each price
  fetch), but this value is never exposed to the UI. Users have no way to tell if prices are stale
  after a tab has been backgrounded for hours. Fix: expose `apiLastFetched` from `LiveDataContext`
  (add it to the context value). In `src/components/layout/Topbar.jsx` (or wherever the currency/
  privacy toggles live), render a "Last updated X min ago" badge — using a relative-time formatter
  that re-ticks every minute. Change the badge color to amber when data is > 15 min old. Add a
  manual refresh icon-button that calls `refreshLiveData` (already exposed from the context) to
  trigger an immediate update. Keep the badge hidden when live data is disabled.
  **Files:** `src/lib/LiveDataContext.jsx`, `src/components/layout/Topbar.jsx` (or Sidebar area)

- [x] **I24 — Write unit tests for csvParser.js IBKR + Wealthsimple paths (IMPROVEMENTS I24, correctness).**
  `src/lib/csvParser.js` is 1,874 lines and the entry point for all imported portfolio data, but has
  zero test coverage. A regression in column mapping silently corrupts every portfolio loaded from
  CSV. Fix: add `test/csvParser.test.js` (or `src/lib/__tests__/csvParser.test.js`) with
  embedded minimal fixture strings (no external files) for IBKR and Wealthsimple formats. Tests
  must cover: column auto-mapping (correct header detection), currency derivation (security currency
  never inherits account currency per T00/T00c fixes), dotted ticker handling (`.TO` tickers are
  NOT filtered from `buildRealizedPositionsFromTrades` per C2 fix), duplicate-row deduplication,
  and at least one buy+sell pair producing the expected FIFO realized P/L.
  **Files:** `src/lib/csvParser.js`, new `test/csvParser.test.js`

## Tier 8 — Performance, UX & Correctness (replenish batch 2026-05-24)

- [x] **I10 — Batch live price updates to cut re-renders (IMPROVEMENTS I10, performance).**
  `src/lib/LiveDataContext.jsx` calls `setLiveHoldings(prev => ({ ...prev, [ticker]: data }))` for
  each individual ticker as prices come in. With 50 tickers updating at a 5-second interval this
  can fire 50 state updates per cycle, causing re-renders on Dashboard, Holdings, and Topbar for
  each one. Fix: replace the per-ticker `useState` + `setLiveHoldings` pattern with a `useReducer`
  that accepts a `PRICES_BATCH` action carrying a `{ [ticker]: data }` map. Collect all ticker
  updates for a single fetch cycle into one dispatch so the entire cycle triggers exactly one
  re-render. The `liveHoldings` shape (a ticker→data map) and context API surface
  (`liveHoldings`, `registerTicker`, `unregisterTicker`) must stay identical — pure performance
  improvement with no behavior change.
  **Files:** `src/lib/LiveDataContext.jsx` (lines 19, 60-70, 190-200)

- [x] **I09 — Lazy-load StockChart and FullscreenChart within Holdings/Watchlist (IMPROVEMENTS I09, performance).**
  `src/pages/Holdings.jsx` and `src/components/watchlist/WatchlistRow.jsx` synchronously import
  `StockChart` (479 lines) and `FullscreenChart` (681 lines), which pull the Recharts + D3 bundle
  into the Holdings page chunk even though both components are only rendered on user interaction
  (opening a chart modal/panel). Fix: replace each static import with
  `const StockChart = lazy(() => import('@/components/charts/StockChart'))` and wrap the render
  site in `<Suspense fallback={<div className="h-64 animate-pulse bg-muted/40 rounded-lg" />}>`.
  Do the same for FullscreenChart. Do NOT lazy-load DashboardPortfolioChart (visible on first
  Dashboard render — a lazy load would flash). Verify charts still open correctly.
  **Files:** `src/pages/Holdings.jsx`, `src/components/watchlist/WatchlistRow.jsx`,
  `src/components/charts/StockChart.jsx`, `src/components/charts/FullscreenChart.jsx`

- [x] **I11 — Add T5008 preview step in TaxExportModal before download (IMPROVEMENTS I11, UX/correctness).**
  `src/components/transactions/TaxExportModal.jsx` builds T5008 rows and immediately downloads
  without any preview. A user cannot catch errors (wrong ACB, missing lots, stale FX) before the
  file lands with their accountant. Fix: add a two-step flow inside the modal — step 1: "Preview"
  renders a scrollable table of the generated rows (ticker, ACB per share, total proceeds, realized
  gain/loss, FX rate used, tax year) capped at 200 rows with an overflow count. Display aggregate
  totals: total capital gains, taxable inclusion (50%), and the FX rate in use. The existing
  "Export CSV" and "Export PDF" buttons move to step 2 and are disabled until the user has viewed
  the preview (track with a `hasPreviewedRef`). Add a "Back" button to return to step 1. No change
  to the T5008 format, ACB logic, or FX-rate source (I01 already live-rates it).
  **Files:** `src/components/transactions/TaxExportModal.jsx`

- [x] **B8 — Render "—" for daily P/L when no live quote is available (BUG-AUDIT B8, correctness).**
  `src/lib/PortfolioDataContext.jsx` `enrichHoldingsWithMarketData` — when `quote?.previous_close`
  is falsy (no live quote, API outage), `dailyPnl` falls back to `holding.daily_pnl_amount`, which
  is 0 for any freshly imported holding. The holding then shows `0.00 (0.00%)` for "Today" — a
  confident-looking zero that is actually unknown data. Fix: when `quote?.previous_close` is falsy
  AND `holding.daily_pnl_amount` is nullish (not a real broker-provided figure), set
  `daily_pnl_amount: null` and `daily_pnl_percent: null`. In Holdings.jsx, wherever
  `daily_pnl_percent` / `daily_pnl_amount` are rendered, show "—" for null (the `ValueDisplay`
  component already handles this). Do not null out positions that have a real broker-provided
  `daily_pnl_amount` — preserve those as-is.
  **Files:** `src/lib/PortfolioDataContext.jsx` (`enrichHoldingsWithMarketData`),
  `src/pages/Holdings.jsx` (daily P/L column rendering)

- [x] **I25 — Keyboard navigation for Holdings table (IMPROVEMENTS I25, accessibility).**
  The Holdings table is entirely mouse-driven: column sort, row expand, and the detail panel have
  no keyboard bindings. Fix: (1) Column header sort buttons — add `tabIndex={0}` and
  `onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleSort(col)}` to each sortable
  header cell. Add `aria-sort="ascending"` / `"descending"` / `"none"` to reflect current sort
  state. (2) Holding rows — add `tabIndex={0}` and `onKeyDown` (Enter/Space = expand row detail)
  to the clickable row element. (3) Detail panel — add `onKeyDown` for Escape to close the panel
  (call the same `setExpandedRow(null)` handler). These changes require no visual changes and no
  behavior change beyond keyboard accessibility.
  **Files:** `src/pages/Holdings.jsx` (column headers, row click handler, detail panel close)

## Tier 9 — Correctness, Robustness & UX (replenish batch 2026-05-25)

- [x] **P1 — Fix IBKR flex TRNT dotted-ticker misclassification (data correctness, HIGH).**
  `src/lib/csvParser.js` line 1311 — in the IBKR Activity flex-report TRNT section the isFx
  detector is: `(row.AssetClass || '').toUpperCase() === 'CASH' || ticker.includes('.')`. The
  `ticker.includes('.')` branch misclassifies every Canadian-listed equity (`.TO`, `.NE`, `.V`,
  `.CN`) and US dual-class ticker (`BRK.B`, `BRK.A`) as `Currency Conversion`, corrupting the
  transaction type for all Canadian IBKR users. The correct signal is `AssetClass === 'CASH'`
  alone — the same approach used in the existing `isFxRow` helper at line 544 (which was fixed
  in C2 for a different code path). Fix: remove `|| ticker.includes('.')` from the TRNT `isFx`
  expression. Add a unit test in `test/csvParser.test.js` for an IBKR flex report with a `.TO`
  trade row that verifies the type is `Buy` or `Sell`, not `Currency Conversion`.
  **Files:** `src/lib/csvParser.js` (~line 1311), `test/csvParser.test.js`

- [x] **P2 — Strip UTF-8 BOM from CSV input before column mapping (robustness).**
  `src/lib/csvParser.js` — `parseCSVText` at line 62 replaces CRLF/CR line endings but does
  not strip the UTF-8 Byte Order Mark (`﻿`) that Microsoft Excel prepends to every CSV it
  exports. When a user imports an Excel-generated CSV the first column header is `﻿Date`
  or `﻿Ticker` (not `Date` / `Ticker`), so `autoMapColumns` fails to map it and the column
  is silently treated as absent — no date, no ticker for every row. Fix: add
  `text = text.replace(/^﻿/, '')` as the first line of `parseCSVText` before the CRLF
  normalisation. Add a unit test with a BOM-prefixed header row verifying that `date` and
  `ticker` columns are correctly mapped and data rows parse successfully.
  **Files:** `src/lib/csvParser.js` (`parseCSVText` function, line 62), `test/csvParser.test.js`

- [x] **P3 — Page-specific loading, empty, and error states for Insights and TaxReport (UX).**
  Both `src/pages/Insights.jsx` and `src/pages/TaxReport.jsx` fall back to the generic
  `<EmptyPortfolioState />` when the portfolio is empty, and neither surfaces `loadError` to the
  user (it is destructured but unused). Fix both pages:
  - Replace `<EmptyPortfolioState />` with page-specific inline empty states:
    - Insights: "Nothing to analyse yet — import a CSV or connect Plaid to see your ETF X-Ray
      and security-identity graph." (with Import CTA)
    - TaxReport: "No transactions yet — import a CSV or connect Plaid to generate your T5008
      and capital-gains summary." (with Import CTA)
  - Add a loading skeleton (3–4 stat-card skeletons) shown when `isLoadingPortfolio` is true,
    matching the pattern already used on Performance.jsx (T08).
  - When `loadError` is truthy, render a red error banner with a "Retry" button that calls
    `refreshPortfolioData()`, matching the pattern in D5 (Dashboard load error).
  No behavior change — pure state-surface improvement.
  **Files:** `src/pages/Insights.jsx`, `src/pages/TaxReport.jsx`

- [x] **P4 — Pre-normalise CSV automap candidate strings at module load (IMPROVEMENTS I17, performance).**
  `src/lib/csvParser.js` — `autoMapColumns` defines a `find(...candidates)` closure that calls
  `c.toLowerCase()` on each candidate string on every invocation. With ~30 column fields, each
  calling `find` with up to 4 candidates, this runs `toLowerCase()` ~120 times per `autoMapColumns`
  call — once per file import. Fix: extract the column-candidate arrays to module-level constants
  pre-lowercased (e.g. `const DATE_CANDIDATES = ['trade date', 'date/time', 'date']`). The `find`
  function then compares pre-normalised strings with no per-call allocations. The broker-specific
  maps in `autoMapColumns` stay structurally identical; only the string literals move up and are
  pre-lowercased. No behavior change — pure performance and code-clarity improvement.
  **Files:** `src/lib/csvParser.js` (`autoMapColumns` function, lines 125–260)

- [x] **P5 — Unit tests for unifiedAssetEngine.js (correctness coverage).**
  `src/lib/unifiedAssetEngine.js` exports `calculateUnifiedPortfolioMetrics` — the engine that
  aggregates holdings across custom assets, Plaid accounts, and imported positions into one
  portfolio-level summary (total value, daily P/L, daily P/L %, allocation breakdown). It has
  zero test coverage despite containing non-trivial aggregation logic and the R8 fix (yesterday's
  value as daily P/L % denominator). Add `test/unifiedAssetEngine.test.js` with tests covering:
  (1) total market value sums all holding market values via the convert function; (2) daily P/L %
  uses `totalDailyPnl / (portfolioValue - totalDailyPnl)` as the denominator (R8 invariant),
  not `portfolioValue`; (3) a holding with null daily P/L contributes 0 to the aggregate daily
  P/L; (4) currency conversion is applied — a USD holding in a CAD-base portfolio uses the
  provided convert function. Keep fixtures minimal (2–3 synthetic holdings).
  **Files:** new `test/unifiedAssetEngine.test.js`, `src/lib/unifiedAssetEngine.js`

## Tier 10 — Correctness, Performance & Developer Experience (replenish batch 2026-05-25)

- [x] **Q1 — Add billing and Stripe/Coinbase env vars to `.env.example` (docs completeness).**
  `unifolio-wealth-core/.env.example` documents the Plaid and Supabase server-side vars but omits
  the billing vars read by `api/billing/`. The four missing vars are `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET`, `COINBASE_COMMERCE_API_KEY`, and `COINBASE_COMMERCE_WEBHOOK_SECRET`.
  A developer setting up Unifolio with billing enabled has no clue these exist until they trigger
  a runtime `"Stripe webhook secret is not configured"` 503. Fix: append a `# --- Billing ---`
  section to `.env.example` with all four vars, one-line comment each, placeholder values only.
  Also add `STRIPE_PRICE_ID` (used by `checkout.js`) and `APP_DOMAIN` / `SUCCESS_URL` /
  `CANCEL_URL` if checkout uses them (check `api/billing/checkout.js`).
  **Files:** `unifolio-wealth-core/.env.example`, `api/billing/checkout.js` (read to identify vars)

- [x] **Q2 — Reduce ThemedWaveBackground SVG node count (IMPROVEMENTS I18, performance).**
  `src/components/shared/ThemedWaveBackground.jsx` renders `DotRingSVG` three times; each
  `DotRingSVG` creates 6 rings × (8+14+20+26+32+38) = 138 SVG `<circle>` elements = 414 total.
  On mobile the animation is not visible and the nodes are pure overhead. Fix:
  (1) Reduce `RINGS` from 6 to 3 inside `DotRingSVG` (the outermost rings are nearly invisible
  at low opacity anyway). With 3 rings × (8+14+20) = 42 per SVG × 3 SVGs = 126 total circles
  (~70% reduction). (2) Wrap `DotRingSVG` in `React.memo` so parent re-renders don't recreate
  the SVG tree. (3) Skip all three `<DotRingSVG>` renders when `window.innerWidth < 768` by
  adding a `useMemo` that reads `window.innerWidth` once at mount — mobile gets the
  glass/gradient background only, which is already defined. No visual regression on desktop.
  **Files:** `src/components/shared/ThemedWaveBackground.jsx`

- [x] **Q3 — Write dual-path fixture tests to diagnose R1 sell-commission double-count (CALC-AUDIT R1, HIGH).**
  `src/lib/transactionEngine.js` subtracts `fees` from `realizedNative` after computing
  `lotProceeds - lotCost`. CALC-AUDIT R1 warns this is correct only when `total_amount` is the
  **gross** trade value (fees in a separate field), but IBKR imports set `total_amount = netAmount`
  (already net of commission), causing the engine to subtract commission twice. Fix:
  (1) Add to `test/transactionEngine.test.js` a `describe('sell commission — dual paths')` block
  with two fixtures: (a) a buy+sell where `total_amount` is the gross value and `fees` is
  explicit (matches the current sample-data convention) — verify `realized_gain_loss_amount` is
  the expected net figure; (b) the same trade where `total_amount` is the net-cash value
  (IBKR convention) and `fees` is also present — expose the double-count if it exists.
  (2) If (b) reveals a double-count, fix `transactionEngine.js` by adding an `is_net_cash`
  boolean flag to transactions and branching on it: when true, do NOT subtract `fees` from
  `realizedNative` since they are already baked into `total_amount`. Update
  `importPersistence.js` to set `is_net_cash: true` for IBKR `netAmount` rows.
  If (b) shows the correct result, update CALC-AUDIT R1 status to "verified correct".
  **Files:** `test/transactionEngine.test.js`, `src/lib/transactionEngine.js`,
  `src/lib/importPersistence.js`

- [x] **Q4 — Normalize API error responses to 200+{error} shape (BUG-AUDIT B7, reliability).**
  `api/chart.js` and `api/yquote.js` forward Yahoo Finance non-2xx status codes verbatim
  (404, 429, 5xx). `stockApi.js` calls these proxies and checks `if (!res.ok)` to detect
  failures — but a 429 triggers browser/CDN retry machinery and a 404 for a valid ticker
  can cause callers that only expect 200/500 to mishandle the response. Fix: in both handlers,
  when the upstream Yahoo request returns a non-2xx status, return `res.status(200).json({
  error: 'No data: upstream returned ' + upstream.status, quotes: {} })` (or `chart: null`).
  `stockApi.js` already checks for `data.error` on a 200 response — so the caller falls through
  to its existing "no quote" path cleanly. Handle the OPTIONS preflight for each (already done
  for `yquote.js`; verify for `chart.js`). Preserve the existing behaviour when upstream
  returns 2xx.
  **Files:** `api/chart.js`, `api/yquote.js`

- [x] **Q5 — Add Questrade CSV unit tests (correctness, major Canadian broker).**
  `src/lib/csvParser.js` has a `questrade` broker map (line 365) with column mappings for
  Activity Type, Settlement Date, Gross Amount, etc. It is the third-largest Canadian broker
  and a regression in its column mapping would silently corrupt imported portfolios, but it has
  zero unit-test coverage. Add a `describe('Questrade CSV')` block in `test/csvParser.test.js`
  with an embedded minimal Questrade-format fixture (header + 2-3 data rows matching the
  real Questrade activity export format: `Trade Date, Settlement Date, Action, Symbol,
  Description, Currency, Quantity, Price, Gross Amount, Commission, Net Amount, Account #,
  Activity Type, Account Type`). Tests must cover: (1) broker detected as `questrade`;
  (2) ticker mapped correctly; (3) currency derived from the `Currency` column (not the account
  type); (4) a buy+sell pair produces the expected FIFO realized P/L; (5) the `Activity Type`
  column maps to the transaction `type` field correctly (Dividends → dividend, Buy → buy,
  Sell → sell).
  **Files:** `test/csvParser.test.js`, `src/lib/csvParser.js` (read questrade map at line 365)

## Tier 11 — Correctness, Reliability & Test Coverage (replenish batch 2026-05-26)

- [x] **S1 — Fix `txnType` single-char false-match ('s', 'b') in csvParser.js (data correctness HIGH).**
  `src/lib/csvParser.js` `txnType` (line 403-404) — the single-char candidates `'s'` (in the Sell
  bucket) and `'b'` (in the Buy bucket) are matched via `v.includes(k)`. Since `v.includes('s')` is
  true for almost any English word that contains the letter 's', transaction types like `"Interest"`,
  `"Distribution"`, `"Dividends"`, `"Contributions"`, and `"Transfers"` all match the Sell check
  before the correct Dividend/Interest/Deposit check is ever reached — silently misclassifying them.
  The `'b'` candidate similarly matches `"debit"`, `"subscriptions"`, etc. Fix: restrict single-char
  candidates to exact-match only — replace `['sell', 's', 'sold', 'sale'].some(k => v.includes(k))`
  with `v === 's' || ['sell', 'sold', 'sale'].some(k => v.includes(k))`, and same for `'b'`.
  Add unit tests in `test/csvParser.test.js` covering: `"Interest"` → `'Interest'` (not `'Sell'`);
  `"Dividends"` (plural) → `'Dividend'`; `"Distribution"` → `'Dividend'`; `"Contributions"` →
  `'Deposit'`; literal `"s"` or `"S"` → `'Sell'`; literal `"b"` or `"B"` → `'Buy'`.
  **Files:** `src/lib/csvParser.js` (`txnType` function, lines 398-413), `test/csvParser.test.js`

- [x] **S2 — Subtract standalone fees from total_return (CALC-AUDIT R2, money-correctness MEDIUM).**
  `src/lib/transactionEngine.js` lines 315-316 — `totalReturnNative = unrealizedPnl + realizedNative
  + dividendsNative` omits the `− fees` term that HOLDINGS_MATH.md §9 specifies. Buy and sell
  commissions are already baked into cost basis and realized P/L respectively and must NOT be
  subtracted again. The missing term is only *standalone fees* — the `TX_FEE` bucket (line 283-284),
  which accumulates withholding tax, platform fees, and FX fees booked as explicit fee transactions.
  Fix: add a `standaloneFees` accumulator (parallel to `feesNative`) that grows only in the
  `TX_FEE` branch. Subtract `standaloneFees` from `totalReturnNative` and subtract
  `standaloneFees × fxToBaseToday` from `totalReturnBase`. Expose `standalone_fees` on the
  returned holding object alongside the existing `fees` field. Add a unit test: buy + sell + one
  explicit fee transaction → total_return equals realized gain minus the standalone fee amount.
  **Files:** `src/lib/transactionEngine.js` (lines 167, 283-284, 315-316, 338-341),
  `test/transactionEngine.test.js`

- [x] **S3 — Page-specific loading, empty, and error states for HarvestCenter and BehavioralInsights (UX).**
  `src/pages/HarvestCenter.jsx` (line 346) and `src/pages/BehavioralInsights.jsx` (line 519)
  both use the generic `<EmptyPortfolioState />` for empty portfolio, neither reads
  `isLoadingPortfolio`, and neither surfaces `loadError` to the user. Fix both pages with the same
  pattern applied in I07 and P3:
  - Loading skeleton: 3–4 stat-card skeletons shown when `isLoadingPortfolio` is true.
  - Page-specific empty states: HarvestCenter — "No positions to harvest yet — import a CSV or
    connect Plaid to find tax-loss harvesting opportunities" (with Import CTA). BehavioralInsights —
    "No data to analyse yet — import transactions to see your behavioral patterns and drift alerts"
    (with Import CTA).
  - Error banner with Retry: when `loadError` is truthy, render a red error banner with a
    "Retry" button calling `refreshPortfolioData()`, matching Dashboard/Insights pattern.
  Remove the generic `EmptyPortfolioState` import from both pages.
  **Files:** `src/pages/HarvestCenter.jsx`, `src/pages/BehavioralInsights.jsx`

- [x] **S4 — Unit tests for chartEngine.js technical indicators (correctness coverage).**
  `src/lib/chartEngine.js` exports `EMA`, `SMA`, `MACD`, `RSI`, and `BollingerBands` functions
  used in `StockChart` and `FullscreenChart` — all with zero test coverage. The R11 fix (MACD
  signal EMA computed only over the defined non-null tail) was applied but is untested. Add
  `test/chartEngine.test.js` covering: (1) `EMA` — first warm-up bar equals SMA; subsequent
  values apply the correct multiplier `2/(n+1)`; (2) `SMA` — window-average correctness, null
  for insufficient data; (3) `MACD` — `macd[i]` is null for the first `slowPeriod - 1` bars
  (R11 invariant: never 0 from null-padding); `macdSignal[i]` is null until `fastPeriod +
  signalPeriod - 2` bars; (4) `BollingerBands` — upper/lower are `± N * stddev` from the SMA
  for a constant series; (5) `RSI` — a series of all-up days converges to 100. Keep fixtures
  minimal (10–25 synthetic OHLC bars) to keep the test file readable.
  **Files:** new `test/chartEngine.test.js`, `src/lib/chartEngine.js`

- [x] **S5 — Re-read plaid_items row before syncItem in webhook.js to fix stale-token race (BUG-AUDIT B10, reliability).**
  `api/plaid/webhook.js` fetches all `plaid_items` once at the top of the handler, then for
  `HOLDINGS_DEFAULT_UPDATE` / `INVESTMENTS_TRANSACTIONS_DEFAULT_UPDATE` events fires
  `syncItem(item)` with the row's `access_token`. If a near-simultaneous user reconnect
  updated the `access_token` in Supabase between the initial read and the sync, `syncItem`
  runs with the stale token and fails with `ITEM_LOGIN_REQUIRED`. The sync handler writes
  `login_required` status back — flipping a freshly-reconnected item back into an error state.
  Fix: inside the async event worker, immediately before calling `syncItem`, re-query
  `supabase.from('plaid_items').select(...).eq('item_id', item.item_id).single()` to retrieve
  the freshest `access_token`. If the re-read fails or returns null, skip the sync (log the
  event for debugging). This adds one extra Supabase read per webhook event — negligible cost.
  **Files:** `api/plaid/webhook.js`

## Tier 12 — Correctness Coverage, Architecture & UX (replenish batch 2026-05-26)

- [x] **W1 — Test the FX conversion paths in `calcCapitalGainsByYear` and `calcDividendsByYear` (taxEngine C1 coverage, money-correctness).**
  The C1 fix wired live FX conversion into both functions via an `fxOptions` parameter, but every
  existing test in `test/taxEngine.test.js` passes no `fxOptions` — the entire new FX path is
  untested. A regression here would silently produce wrong annual capital-gains totals in T5008
  exports. Fix: add a `describe('FX conversion — C1 path')` block to `test/taxEngine.test.js`
  covering: (1) a USD realized gain with `fxOptions = { fx: { USD: 1.35 }, baseCurrency: 'CAD' }`
  → `taxableGain` is the CAD-converted amount; (2) a mix of USD and CAD positions → both
  converted and summed correctly in CAD; (3) `fxOptions` passed as a bare function (the alternate
  calling convention) → same result; (4) `calcDividendsByYear` with a USD dividend → `.taxable`
  is the CAD equivalent; (5) a missing rate for a currency → graceful fallback (no NaN in output).
  No app-code changes — tests only.
  **Files:** `test/taxEngine.test.js`, `src/lib/taxEngine.js` (read to understand fxOptions contract)

- [x] **W2 — Holdings table: row selection + bulk CSV export (IMPROVEMENTS I20, UX).**
  The Holdings table is entirely mouse-driven and offers no way to export a filtered subset.
  Users with large imported portfolios cannot grab a subset of positions for a spreadsheet.
  Fix: add a checkbox column (leftmost, hidden header) to the Holdings table. Clicking any
  checkbox selects that row; clicking the header checkbox selects/deselects all visible rows.
  When ≥ 1 row is selected, render a floating action bar at the bottom of the table with:
  "Export N rows (CSV)" button and "✕ Clear selection" link. The CSV export should include
  columns: Ticker, Account, Quantity, Avg Cost, Cost Basis, Market Value, Unrealized P&L,
  Unrealized %, Currency. Use `exportEngine.js` `escapeCSV` for field escaping. The "Exclude"
  action (which would require a Supabase schema change) is out of scope — omit it. Selection
  state lives in local component state (a `Set<ticker+accountId>`) and resets on filter/sort
  change. No behavior change to existing sort/filter/expand flows.
  **Files:** `src/pages/Holdings.jsx` (checkbox column + action bar), `src/lib/exportEngine.js`
  (re-use `escapeCSV` helper)

- [x] **W3 — Unit tests for `alignBenchmarkSeriesToDates` in `benchmarks.js` (correctness coverage).**
  `alignBenchmarkSeriesToDates` is the function that maps a monthly benchmark price series to
  an arbitrary set of chart dates (for the Performance page benchmark overlay). It was silently
  broken before the R12 fix (back-filling pre-history dates with the first known close), and the
  fix (initialising `last = null`) has never had a unit test. A future refactor could re-introduce
  the bug silently. Add `test/benchmarks.test.js` with tests covering: (1) dates before the
  series' first datapoint → `close: null` (R12 invariant — not the first known close); (2) an
  exact date match → correct close value; (3) a date between two series points → the prior
  point's close (forward-fill); (4) dates after the last datapoint → last known close is
  forward-filled; (5) empty series → all `{ close: null }`; (6) single-element series with
  dates before and after → correct null / forward-fill behavior. Keep fixtures minimal (3–5
  synthetic price points).
  **Files:** new `test/benchmarks.test.js`, `src/lib/benchmarks.js`

- [x] **W4 — Extract `inferCanonicalCurrency` + `withAliases` from PortfolioDataContext.jsx (IMPROVEMENTS I14 Phase 1, architecture).**
  `PortfolioDataContext.jsx` is 1,048 lines. Two pure transformation functions — `inferCanonicalCurrency`
  (lines ~153–185) and `withAliases` (lines ~190–350) — live inside this file, are not exported,
  and cannot be independently tested. They are the most bug-prone code in the system (the T00 /
  T00b / T00c fixes all touched this area). Fix: create `src/lib/holdingsNormalizer.js`, move
  `inferCanonicalCurrency`, `correctedCurrencyForExchange`, and `withAliases` into it (along with
  their `US_LISTING_EXCHANGES` / `CA_LISTING_EXCHANGES` constants and any imports they need — e.g.
  `listingResolver`, `cdrRegistry`, `safeNumber`). Export them from `holdingsNormalizer.js`.
  In `PortfolioDataContext.jsx`, replace the inline definitions with imports from
  `holdingsNormalizer.js`. Add `test/holdingsNormalizer.test.js` covering: (1) `inferCanonicalCurrency`
  returns USD for NYSE/NASDAQ exchanges; (2) returns CAD for .TO tickers; (3) bare 1-5 letter ticker
  → USD; (4) `withAliases` with a USD holding in a CAD account keeps the holding's own USD currency
  (the T00 invariant); (5) `withAliases` creates the `costBasis`/`cost_basis` snake+camel aliases.
  No behavior change — pure structural refactor.
  **Files:** new `src/lib/holdingsNormalizer.js`, `src/lib/PortfolioDataContext.jsx` (import
  substitution), new `test/holdingsNormalizer.test.js`

- [x] **W5 — JSDoc for `buildHoldingsFromTransactions` and `fxRatesFromIBKRRates` in `transactionEngine.js` (IMPROVEMENTS I16 Phase 1, developer experience).**
  `buildHoldingsFromTransactions` (line 134) accepts an `options` object with ~12 named fields —
  `transactions`, `holdings`, `accounts`, `fxRates`, `livePrices`, etc. — and returns an array
  of holding objects each with ~25 computed fields. Neither the input shape nor the output shape
  is documented; every consumer must read ~200 lines of implementation to understand the contract.
  `fxRatesFromIBKRRates` (line 371) parses IBKR FX rate rows and has no documented input/output.
  Fix: add a JSDoc comment block above each function with `@param {Object} options` (describing
  each field), `@returns {Array<Holding>}` (listing key computed fields: `ticker`, `quantity`,
  `average_price`, `cost_basis`, `market_value`, `unrealized_gain_loss_amount`, `realized_gain_loss_amount`,
  `daily_pnl_amount`, `dividends_native`, `total_return_native`, `standalone_fees`, `fees`,
  `currency`). Also add `@returns {Object.<string, number>}` to `fxRatesFromIBKRRates`. No
  behavior change — documentation only.
  **Files:** `src/lib/transactionEngine.js` (lines 134, 371)

## Tier 13 — Correctness, Test Coverage & UX (replenish batch 2026-05-27)

- [x] **X1 — Page-specific loading, empty, and error states for TaxOptimizer (UX).**
  `src/pages/TaxOptimizer.jsx` uses the generic `<EmptyPortfolioState />` (line 286)
  and doesn't read `isLoadingPortfolio` or `loadError` from `usePortfolioData()`. Fix
  with the same pattern applied in I07, P3, and S3:
  - Loading skeleton: 4 stat-card skeletons shown when `isLoadingPortfolio` is true.
  - Page-specific empty state: "No holdings to optimise yet — import a CSV or connect
    Plaid to see asset-location and tax-loss opportunities" (with Import CTA and Connect
    Plaid CTA).
  - Error banner with Retry: when `loadError` is truthy, render
    `<PortfolioLoadErrorState onRetry={refreshPortfolioData} />`.
  Remove the `EmptyPortfolioState` import.
  **Files:** `src/pages/TaxOptimizer.jsx` (lines 10, 250, 278–289)

- [x] **X2 — Unit tests for `taxOptimizer.js` core functions (correctness coverage).**
  `src/lib/taxOptimizer.js` (1,244 lines) exports 10 functions — `calcAssetLocationOpportunities`,
  `calcLossHarvestOpportunities`, `calcContributionSequence`, `calcTotalProjectedSavings`,
  `calcSpousalIncomeSplitting`, `buildTaxOptimization`, `calcUnderlyingOverlap`,
  `rankReplacementCandidates`, `calcRealizedGainsYTD`, `calcTaxYearProgress` — with zero test coverage.
  A regression in any of these corrupts the TaxOptimizer page's recommendations, which users
  rely on for financial decisions. Add `test/taxOptimizer.test.js` covering:
  (1) `calcAssetLocationOpportunities` — a TFSA holding an interest-bearing bond (inefficient)
      and an RRSP holding an equity ETF (efficient) generates opportunities for both;
  (2) `calcLossHarvestOpportunities` — a holding with unrealized loss below the threshold
      produces a harvest candidate; a holding with a gain does not;
  (3) `calcTotalProjectedSavings` — sums `projectedSaving` from an array of opportunities;
  (4) `calcRealizedGainsYTD` — realized positions in the current year are summed; prior-year
      positions are excluded;
  (5) `calcUnderlyingOverlap` — two ETFs with a known shared underlying return overlap > 0;
      two ETFs with no shared underlying return 0.
  Keep fixtures minimal (3–5 synthetic holdings/accounts).
  **Files:** new `test/taxOptimizer.test.js`, `src/lib/taxOptimizer.js`

- [x] **X3 — Unit tests for `behavioralEngine.js` (correctness coverage).**
  `src/lib/behavioralEngine.js` (677 lines) contains the engine for the BehavioralInsights page:
  archetype classification, behavioral pattern detection, drift alerts, and trade-timing analysis.
  It has zero test coverage. A regression here silently corrupts behavioral pattern labels and
  drift alerts that users see on the Behavioral Insights page. Add `test/behavioralEngine.test.js`
  covering the most critical exported functions: (1) the archetype classifier — a portfolio with
  high turnover and recent panic sells maps to the correct archetype; (2) the drift-alert detector
  — a portfolio whose largest holding has grown to >20% of the total triggers a concentration
  alert; (3) the trade-timing analyzer — a series of buys all on down days produces a "buy the
  dip" pattern; (4) boundary conditions — empty transactions/holdings returns a safe default
  with no crash. Keep fixtures minimal and find the main exported functions by grepping the file.
  **Files:** new `test/behavioralEngine.test.js`, `src/lib/behavioralEngine.js`

- [x] **X4 — Extract `normalizeTransaction` and `normalizeRealized` from `PortfolioDataContext.jsx` (I14 Phase 2, architecture).**
  Following W4 (which extracted `inferCanonicalCurrency` + `withAliases` to `holdingsNormalizer.js`),
  the next largest untestable functions in `PortfolioDataContext.jsx` are `normalizeTransaction`
  (line 139, ~40 lines) and `normalizeRealized` (line 179, ~40 lines). These transform raw Supabase
  rows into the normalized transaction/realized-position shapes used everywhere else. Neither is
  exported or testable. Fix: move both into `src/lib/holdingsNormalizer.js` (alongside the existing
  exports from W4), export them, and replace the inline definitions in `PortfolioDataContext.jsx`
  with imports. Add `test/holdingsNormalizer.test.js` tests (appending to the existing file):
  (1) `normalizeTransaction` — a raw Supabase transaction row with `trade_date`, `ticker`,
      `transaction_type`, `quantity`, `price`, `total_amount`, `fees`, `currency` is normalized to
      camelCase + snake_case aliases; `date` is a Date object; `type` is titlecased.
  (2) `normalizeRealized` — a raw realized-position row produces correct `ticker`, `realized_gain_loss`
      (camel + snake), and `close_date` as a Date object.
  No behavior change — pure structural refactor.
  **Files:** `src/lib/holdingsNormalizer.js` (add exports), `src/lib/PortfolioDataContext.jsx`
  (import substitution), `test/holdingsNormalizer.test.js` (append tests)

- [x] **X5 — Validate `HouseholdAccept` invite token before rendering the accept UI (security/UX).**
  `src/pages/HouseholdAccept.jsx` reads `?token=` from the URL and passes it directly to
  `householdClient.acceptInvite(token)` on button click without validating the token format
  client-side. An obviously malformed or missing token (empty string, wrong format) will make
  a server round-trip that returns an error, but the user sees only a generic "failed to accept"
  message. Fix: (1) On component mount, check that `token` is a non-empty string and matches a
  UUID-like pattern (`/^[0-9a-f-]{36}$/i`); if not, immediately render an error state: "This
  invitation link is invalid or has expired." with a "Go to Dashboard" link — no server call.
  (2) The existing error state (for server-side failures) stays as-is. (3) Add the token format
  check to the existing `useState('idle')` logic — it's a 3-line guard before the `try` block.
  No change to `householdClient.js` or the server-side invite validation.
  **Files:** `src/pages/HouseholdAccept.jsx` (mount guard ~line 25)

## Tier 14 — UX, Test Coverage & Architecture (replenish batch 2026-05-27)

- [x] **Y1 — Restore page-specific empty states for 5 data pages (UX).**
  During the X3 origin/main merge, page-specific empty states that S3/P3/X1 had added were
  rolled back to the generic `EmptyPortfolioState` across 5 pages. Loading skeletons and error
  retry banners are intact — only the empty-state body needs replacing. Fix all 5 pages with
  the same inline pattern (glass panel, icon, heading, subtitle, CTAs):
  - `src/pages/Insights.jsx` (line 282): "Nothing to analyse yet — import a CSV or connect
    Plaid to see your ETF X-Ray and security-identity graph." (Import CSV + Connect Plaid CTAs)
  - `src/pages/TaxReport.jsx` (line 333): "No transactions yet — import a CSV or connect Plaid
    to generate your T5008 and capital-gains summary." (Import CSV + Connect Plaid CTAs)
  - `src/pages/HarvestCenter.jsx` (line 383): "No positions to harvest yet — import a CSV or
    connect Plaid to find tax-loss harvesting opportunities." (Import CSV + Connect Plaid CTAs)
  - `src/pages/TaxOptimizer.jsx` (line 323): "No holdings to optimise yet — import a CSV or
    connect Plaid to see asset-location and tax-loss opportunities." (Import CSV + Connect Plaid CTAs)
  - `src/pages/BehavioralInsights.jsx` (line 560): "No data to analyse yet — import transactions
    to see your behavioral patterns and drift alerts." (Import CSV + Connect Plaid CTAs)
  Remove the `EmptyPortfolioState` import from each page; keep the `PortfolioLoadErrorState`
  import since it's used by the error branch.
  **Files:** `src/pages/Insights.jsx`, `src/pages/TaxReport.jsx`, `src/pages/HarvestCenter.jsx`,
  `src/pages/TaxOptimizer.jsx`, `src/pages/BehavioralInsights.jsx`

- [x] **Y2 — Add ARIA roles and keyboard navigation to InsightsHub + TaxHub tab strips (accessibility).**
  `src/pages/InsightsHub.jsx` and `src/pages/TaxHub.jsx` both render custom tab strips with
  `<button>` elements but no WAI-ARIA Tabs pattern: no `role="tablist"` on the container, no
  `role="tab"` on buttons, no `aria-selected`, no `aria-controls` pointing to the panel, and no
  keyboard support for Arrow Left/Right (to switch tabs) or Home/End. This is inaccessible to
  keyboard and screen-reader users. Fix both hubs identically:
  - Add `role="tablist"` + `aria-label` to the tab-strip `<div>`.
  - Add `role="tab"`, `aria-selected={isActive}`, `tabIndex={isActive ? 0 : -1}` to each tab button.
  - Wrap the active-tab render `<ActiveTab embedded />` in a `<div role="tabpanel" id={active.id} aria-labelledby={...} tabIndex={0}>`.
  - Add `onKeyDown` to the `role="tablist"` div: Arrow Left → previous tab; Arrow Right → next tab;
    Home → first tab; End → last tab. Use `navigate(tab.path)` to switch, consistent with click behavior.
  - Add `focus-visible` ring to each tab button for visual keyboard indicator.
  No behavior change beyond keyboard accessibility.
  **Files:** `src/pages/InsightsHub.jsx`, `src/pages/TaxHub.jsx`

- [x] **Y3 — Unit tests for `transferLinker.js` — `linkTransferTransactions` (correctness coverage).**
  `src/lib/transferLinker.js` (221 lines) is the engine that matches cross-broker transfer-out/in
  pairs, propagates original buy prices to transfer-in lots, and sets `_linkedSource` /
  `_linkedDestination` annotations used by `transactionEngine.js` for FIFO cost basis. It has zero
  test coverage despite being the critical path for any user who moved shares between brokers (ATON
  transfers). A regression silently strips cost basis from transferred shares. Add
  `test/transferLinker.test.js` covering: (1) a matched transfer-out+transfer-in pair (same ticker,
  within 7-day window, matching quantity) → transfer-in row gets `_linkedSource` pointing to the
  transfer-out row; (2) transfer with user hint (explicit `_transferHint`) → preferred match even
  when multiple candidates; (3) unmatched transfer-out (no corresponding transfer-in) → row
  unchanged, no `_linkedSource`; (4) quantity mismatch outside 1% tolerance → not matched;
  (5) ticker normalization — `VFV.TO` and `VFV` match; (6) pure buy transactions are not affected.
  Keep fixtures minimal (3–5 synthetic transaction rows).
  **Files:** new `test/transferLinker.test.js`, `src/lib/transferLinker.js`

- [x] **Y4 — Unit tests for `securityIdentity.js` core functions (correctness coverage).**
  `src/lib/securityIdentity.js` (556 lines) exports `resolveSecurityIdentity`, `securityKey`,
  `displayTicker`, and `currencyForListing` — called 7 times in `csvParser.js` on every import
  row to determine identity (CDR, stock, ETF), drive currency derivation, and set display tickers.
  It has zero test coverage; a regression silently corrupts the identity of every imported security.
  Add `test/securityIdentity.test.js` covering: (1) `resolveSecurityIdentity` — a plain NASDAQ
  ticker (`AAPL`) returns `identity: 'stock'`; a `.TO` ticker returns `identity: 'stock'` with
  `listing: 'ca'`; a CIBC CDR (`AAPL.NE` with `isCDR: true`) returns `identity: 'cdr'` and
  `underlying_ticker: 'AAPL'`; (2) `securityKey` — two rows with same ticker + account produce the
  same key; different ticker + same account differ; (3) `displayTicker` — for a CDR row, returns
  the underlying ticker with a " CDR" suffix or the underlying; for a plain stock, returns the
  ticker as-is; (4) `currencyForListing` — `'NYSE'`/`'NASDAQ'` → `'USD'`; `'TSX'`/`'TSX-V'` →
  `'CAD'`; unknown → `null`. Keep fixtures minimal — no DOM required.
  **Files:** new `test/securityIdentity.test.js`, `src/lib/securityIdentity.js`

- [x] **Y5 — Extract `enrichHoldingsWithMarketData` from PortfolioDataContext.jsx (I14 Phase 3, architecture).**
  Following W4 (extracting `inferCanonicalCurrency`/`withAliases`) and X4 (extracting
  `normalizeTransaction`/`normalizeRealized`), the next largest untestable function in
  `PortfolioDataContext.jsx` is `enrichHoldingsWithMarketData` (~lines 448–640, ~190 lines).
  This function applies live prices, computes daily P/L, cost basis in base currency, unrealized
  gain/loss, and daily percent — the most computationally significant logic in the system. It
  cannot be independently tested. Fix: move it to `src/lib/holdingsNormalizer.js` (or a new
  `src/lib/marketEnricher.js` if size warrants a separate file), export it, and replace the
  inline definition in `PortfolioDataContext.jsx` with an import. Add unit tests for the
  extracted function: (1) a holding with a live quote gets correct `market_value` and
  `daily_pnl_amount`; (2) `daily_pnl_percent` uses `qty × previousClose` as denominator (B8/R10
  invariant); (3) a holding with no live quote and no broker daily P/L gets `daily_pnl_amount:
  null`; (4) FX conversion applies correctly (`market_value_base = market_value × fx`). No
  behavior change — pure structural refactor.
  **Files:** new or expanded `src/lib/holdingsNormalizer.js` (or `src/lib/marketEnricher.js`),
  `src/lib/PortfolioDataContext.jsx` (import substitution), new or appended test file

- [x] **Y6 — Institutions page: add loading skeleton + page-specific empty state (new page, UX).**
  `src/pages/Institutions.jsx` (352 lines) was added from origin/main. It handles `loadError`
  (renders `<PortfolioLoadErrorState>`) but has no loading skeleton (`isLoadingPortfolio` is not
  destructured from `usePortfolioData()`) and uses the generic `<EmptyPortfolioState>` for the
  empty case (line 156). Fix: (1) Add `isLoadingPortfolio` to the `usePortfolioData()` destructure.
  (2) Add a loading skeleton early-return (3 card skeletons matching the institution-card layout).
  (3) Replace `<EmptyPortfolioState>` with an inline page-specific empty state: "No institutions
  found — connect a brokerage via Plaid or import a CSV to see your accounts grouped by institution."
  (with Import CTA and Connect Plaid CTA). Remove the `EmptyPortfolioState` import.
  **Files:** `src/pages/Institutions.jsx`

## Tier 15 — Test Coverage, Performance & Security (replenish batch 2026-05-28)

- [x] **Z1 — Unit tests for `exportEngine.js` CSV column layout functions (correctness coverage).**
  `src/lib/exportEngine.js` exports `exportHoldingsCSV`, `exportTransactionsCSV`, and
  `exportRealizedGainsCSV` — functions that produce user-facing CSVs sent to accountants and
  spreadsheets. They have zero test coverage beyond the `escapeCSV` function (already tested
  in R5). A regression in column ordering, field mapping, or number formatting silently corrupts
  every export. Add `test/exportEngine.test.js` covering: (1) `exportHoldingsCSV` — correct 20
  column headers in order; a holding row maps the correct fields (ticker, quantity, avg price,
  market value, cost basis, unrealized gain, currency, account name); null/missing account
  produces empty string (no crash); (2) `exportTransactionsCSV` — correct 13 column headers;
  a transaction row maps date, type, ticker, quantity, price, total_amount, fees, currency
  correctly; (3) `exportRealizedGainsCSV` — correct 13 column headers; realized gain/loss is
  computed as `(close_price × qty) − (avg_cost × qty)`; percentage is formatted with a `%`
  suffix; (4) all three functions handle empty input (`[]`) without throwing.
  Stub `global.URL.createObjectURL`, `global.Blob`, and `global.document` in the same pattern
  used by the existing T5008 CSV escaping integration tests in `test/taxEngine.test.js`.
  Extract and test only the CSV-building logic by capturing the first argument passed to
  `global.Blob` (the CSV string).
  **Files:** new `test/exportEngine.test.js`, `src/lib/exportEngine.js`

- [x] **Z2 — Unit tests for `incomeClassifier.js` and `riskClassifier.js` (correctness coverage).**
  `src/lib/incomeClassifier.js` (`classifyIncome`) and `src/lib/riskClassifier.js`
  (`classifyRisk`) are both pure functions with deterministic logic (ticker overrides, asset-class
  shortcuts, sector mapping, market-cap fallback) used by `PortfolioBreakdown` to bucket holdings
  into income-style and risk-level categories. Both have zero test coverage; a regression silently
  corrupts the breakdown chart for every user. Add `test/classifiers.test.js` covering:
  - `classifyIncome`: (1) hard ticker override — `KO` → `'Dividend'`; (2) hard ticker override —
    `NVDA` → `'Growth'`; (3) speculative ticker — `GME` → `'Speculative'`; (4) asset class
    shortcut — `{ asset_class: 'bond' }` → `'Dividend'`; (5) crypto asset class → `'Speculative'`;
    (6) sector mapping — `{ sector: 'Utilities' }` → `'Dividend'`; (7) tech sector → `'Growth'`;
    (8) unknown ticker + unknown sector → `'Hybrid'` (fallback); (9) explicit dividend_yield ≥ 3
    wins over ticker overrides; (10) CDR ticker (`KO.NE`) normalizes to `KO` → `'Dividend'`.
  - `classifyRisk`: (1) speculative hard ticker — `GME` → `'Speculative'`; (2) cash asset class
    → `'Defensive'`; (3) crypto asset class → `'Speculative'`; (4) Utilities sector →
    `'Defensive'`; (5) Technology sector → `'Growth'`; (6) mega-cap market_cap ≥ 200000 →
    `'Core'`; (7) micro-cap market_cap < 300 → `'Speculative'`; (8) unknown → `'Core'` (fallback).
  **Files:** new `test/classifiers.test.js`, `src/lib/incomeClassifier.js`, `src/lib/riskClassifier.js`

- [x] **Z3 — Unit tests for `computeTwrSeries` in `portfolioEngine.js` (money-correctness coverage).**
  `computeTwrSeries` (line 571, `portfolioEngine.js`) computes the Modified Dietz time-weighted
  return series used by `DashboardPortfolioChart` and `PortfolioChart` — the primary "portfolio
  performance over time" metric on the Dashboard and Performance pages. The formula
  `(value − netFlow − prevValue) / prevValue` is a financial invariant with zero test coverage.
  A bug silently corrupts the performance chart for every user. Add `test/portfolioEngine.test.js`
  covering: (1) empty snapshots → `[]`; (2) single snapshot → `[{ twr_pct: 0 }]` (day 0 is always
  0%); (3) two snapshots, 10% return (value 110, prevValue 100, no flow) → `twr_pct ≈ 10.0`;
  (4) deposit is stripped from the return — value 210 after a $100 deposit into a $100 portfolio
  → `twr_pct ≈ 10.0` (same as without deposit, since the deposit is neutral); (5) TWR chains
  correctly across 3 periods: +10%, −10%, +20% → cumulative ≈ +18.8%; (6) snapshot with
  `prevValue = 0` → `dailyReturn = 0` (no division by zero); (7) `twr_pct` is present on all
  returned entries including the first.
  **Files:** new `test/portfolioEngine.test.js`, `src/lib/portfolioEngine.js` (read to confirm
  the `computeTwrSeries` export and import path)

- [x] **Z4 — Add per-IP burst rate-limiting to /api/yquote and /api/chart proxy routes (security).**
  `api/yquote.js` and `api/chart.js` proxy Yahoo Finance with no per-caller throttle. A single
  scraper can exhaust the shared Yahoo API quota in seconds by issuing hundreds of rapid requests.
  Fix: add a module-level in-memory rate-limiter (a `Map<ip, { count, resetAt }>`) that rejects
  after 120 requests per minute from the same IP with `res.status(429).json({ error: 'Rate limit
  exceeded', retryAfter: 60 })` and a `Retry-After: 60` response header. The IP is read from
  `req.headers['x-forwarded-for']` (Vercel sets this) with a fallback to `req.socket.remoteAddress`.
  The counter resets when `Date.now() > resetAt`. Since Vercel serverless functions are stateless
  across cold starts, this rate-limiter only throttles sustained bursts within a single process
  invocation — which is the primary attack pattern (rapid sequential requests). Add the same
  limiter (same module-level helper function) to both files. Update `.env.example` with a comment
  noting `RATE_LIMIT_RPM` if the threshold should be configurable (optional). No behavioral change
  for normal callers (< 120 requests/minute).
  **Files:** `api/yquote.js`, `api/chart.js`

- [x] **Z5 — Extract Holdings filter/sort state into a `useHoldingsFilter` custom hook (I15 Phase 1, architecture).**
  `src/pages/Holdings.jsx` is 1,903 lines. The most extractable chunk is the filter/sort state:
  `sortField`, `sortDir`, date filter, `searchQuery`, `showZeroPositions`, and the `filteredHoldings`
  / `baseHoldings` / `liveUpdatedBaseHoldings` derived values that depend on them (~200 lines
  across the first third of the component). Extract these into a `useHoldingsFilter(holdings,
  liveHoldings)` custom hook in `src/hooks/useHoldingsFilter.js` that returns
  `{ filteredHoldings, sortField, sortDir, setSort, searchQuery, setSearchQuery,
  dateFilter, setDateFilter, showZeroPositions, setShowZeroPositions }`. Replace the inline
  state declarations in `Holdings.jsx` with a single `const { ... } = useHoldingsFilter(holdings,
  liveHoldings)` call. Add `test/useHoldingsFilter.test.js` with 4 tests: (1) search query filters
  to matching ticker; (2) sort by `ticker` ascending sorts correctly; (3) `showZeroPositions=false`
  excludes zero-quantity holdings; (4) date filter applied to a holding's `purchase_date` works.
  No behavior change — pure structural refactor. Build must pass.
  **Files:** new `src/hooks/useHoldingsFilter.js`, `src/pages/Holdings.jsx` (replace ~200 lines
  with hook call), new `test/useHoldingsFilter.test.js`

## Tier 16 — Security, UX & Architecture (replenish batch 2026-05-28)

- [x] **AA1 — Fix stale CAD/USD fallback rate (0.7246) in TaxExportModal (IMPROVEMENTS I01, money-correctness HIGH).**
  `src/components/transactions/TaxExportModal.jsx:57` defines `FX_CAD_USD_FALLBACK = 0.7246` — a
  rate from 2023 that corrupts T5008 ACB calculations whenever the `CurrencyContext` hasn't loaded
  its live rates yet (e.g., first render, slow network). The component already calls `useCurrency()`
  and has access to `fxRates.cadToUsd`; the fallback is only reached when that field is still `null`.
  Fix: on modal open, if `fxRates.cadToUsd` is absent, fire a one-shot fetch to `/api/fx` to
  retrieve a fresh CAD/USD rate and store it in local state. Display an inline badge ("Rate: 0.7412
  as of today — fetched live") so the user can see which rate is being applied. If the fetch fails,
  keep the fallback but show a warning: "Using estimated rate 0.7246 — update manually if needed."
  **Files:** `src/components/transactions/TaxExportModal.jsx`

- [x] **AA2 — Fix Plaid API CORS wildcard fallback (IMPROVEMENTS I02, security).**
  `api/plaid/_client.js` sets `Access-Control-Allow-Origin: process.env.APP_ORIGIN || '*'`.
  In any deployment where `APP_ORIGIN` is not set the API silently accepts cross-origin requests
  from any domain, exposing Plaid link tokens and account data. Similarly, `api/fx.js` and
  `api/yhistory.js` use a bare `'*'`. Fix: replace the `|| '*'` fallback with a safe default list
  (`['https://unifolio.app', 'http://localhost:5173']`) that is still usable in development without
  an env var but does not open production endpoints to all origins. Verify the Vercel `OPTIONS`
  pre-flight handler also sends the correct header. Add `APP_ORIGIN` to `.env.example` with a
  comment explaining its purpose.
  **Files:** `api/plaid/_client.js`, `api/fx.js`, `api/yhistory.js`, `.env.example`

- [x] **AA3 — Add file-size and row-count guard to CSV import (IMPROVEMENTS I03, security/robustness).**
  `src/lib/csvParser.js` `parseFile()` imposes no limits on input size. A 100 MB CSV or a file
  with 200,000 rows will block the browser main thread for seconds and potentially exhaust memory.
  Fix: (1) In the import modal (wherever `FileReader` reads the file), reject files > 20 MB with a
  user-visible error before any parsing begins. (2) In `parseFile()`, after `parseCSVText()` splits
  rows, cap processing at 20,000 rows — truncate the excess and append a warning to the returned
  result object. (3) Truncate individual cell values to 2,000 characters to prevent degenerate
  regex/loop paths. All three guards should be silent no-ops for any real broker export (typically
  < 5,000 rows, well under 5 MB).
  **Files:** `src/components/transactions/CSVImportModal.jsx` (or equivalent file-selection handler),
  `src/lib/csvParser.js`

- [x] **AA4 — Extract column-config state into a `useHoldingsColumns` hook (I15 Phase 2, architecture).**
  After Z5, `src/pages/Holdings.jsx` is still ~1,856 lines. The next extractable chunk is the
  column-configuration state: the list of visible columns, their order, per-column widths, and
  localStorage persistence via `unifolio_holdings_columns`. Extract these into a
  `useHoldingsColumns()` custom hook in `src/hooks/useHoldingsColumns.js` that returns
  `{ columns, setColumns, visibleColumns, toggleColumn, resetColumns }`. Replace the inline
  column state and localStorage logic in Holdings.jsx with the hook call. Add
  `test/useHoldingsColumns.test.js` with 3 tests: (1) `toggleColumn` hides a visible column;
  (2) `resetColumns` restores defaults; (3) column order is preserved after toggle. Pure structural
  refactor — no behavior change. Build must pass.
  **Files:** new `src/hooks/useHoldingsColumns.js`, `src/pages/Holdings.jsx`,
  new `test/useHoldingsColumns.test.js`

- [x] **AA5 — Surface live-price freshness timestamp in Holdings toolbar (IMPROVEMENTS I06, UX).**
  Users have no way to know whether the prices shown are seconds or hours stale.
  `LiveDataContext` already tracks when prices were last refreshed (look for `lastUpdated` or
  `lastPriceUpdate` state). Add a small "Prices updated HH:MM" label in the Holdings table
  toolbar (right-aligned, muted text, no new API call). Rules: (1) If last update < 1 min ago,
  show "Prices live". (2) 1–5 min ago: "Updated HH:MM". (3) > 5 min ago: amber text, "Prices
  may be stale (last: HH:MM)". (4) If no live data has ever loaded (pre-market / weekend),
  show nothing — do not surface confusing "never updated" text. The timestamp should update
  reactively whenever `LiveDataContext` pushes a new batch.
  **Files:** `src/context/LiveDataContext.jsx` (expose timestamp if not already exported),
  `src/pages/Holdings.jsx` (toolbar area)

- [x] **AA6 — Fix LiveDataContext price-update loop for late-registered tickers (BUG-AUDIT B3, reliability).**
  When a ticker is added to the watch-list after the initial polling loop has started (e.g.,
  the user imports a new holding mid-session), `LiveDataContext` never fetches a price for it
  — the loop only iterates over the ticker list captured at startup. The holding shows stale
  prices until the user hard-refreshes. Fix: whenever the set of tracked tickers changes
  (detect via a `useEffect` dependency on the ticker list), immediately fetch prices for any
  newly added tickers and add them to the live-data map. The existing polling interval should
  then pick them up on the next cycle. No new fetch libraries needed — reuse the existing
  `fetchQuotes` / `fetchBatch` helper already inside `LiveDataContext.jsx`.
  **Files:** `src/context/LiveDataContext.jsx`

## Tier 17 — Code Quality, Test Coverage & Accessibility (replenish batch 2026-05-29)

- [x] **BB1 — Remove dead code modules: `liveDataEngine.js`, `portfolioUnificationCalculator.js`, `cacheEngine.js` (code quality).**
  All three files export functions that are imported nowhere in `src/` or `api/`. Verified via
  `grep -rn "from.*liveDataEngine\|from.*portfolioUnification\|from.*cacheEngine" src/ api/` →
  zero results. They add maintenance surface and developer confusion (a reader may wonder if
  they should be using these). Fix: delete all three files. Run `npm run build` and `npm run test`
  to confirm nothing breaks. If any deletion causes a build failure, restore the file and note the
  actual importer.
  **Files:** `src/lib/liveDataEngine.js`, `src/lib/portfolioUnificationCalculator.js`,
  `src/lib/cacheEngine.js`

- [x] **BB2 — Unit tests for `plaidNormalizer.js` core transformation functions (correctness coverage, HIGH).**
  `src/lib/plaidNormalizer.js` (`normalizePlaidData`) runs on every Plaid sync
  (`api/plaid/_sync-core.js:63`) and transforms Plaid API responses into Supabase table shapes
  (institutions, accounts, holdings, transactions). Zero test coverage. A regression in currency
  derivation, account subtype mapping, or transaction type mapping silently corrupts every
  Plaid-connected portfolio. Three internal helpers are deterministic and testable:
  `mapAccountSubtype`, `mapSecurityType`, `mapTransactionType` — and `pickNativeCurrency` is
  accessible via the main export. Add `test/plaidNormalizer.test.js` covering:
  (1) Canadian ticker suffix (`.TO`) → `currency: 'CAD'` regardless of `plaidCurrency` field;
  (2) non-CA ticker → trusts `plaidCurrency` (e.g. `'USD'`);
  (3) `mapAccountSubtype` — `'tfsa'` → `'TFSA'`; `'rrsp'` → `'RRSP'`; `'checking'` → `'Cash'`; unknown → `'Brokerage'`;
  (4) `mapSecurityType` — `'equity'` → `'Stock'`; `'etf'` → `'ETF'`; `'mutual fund'` → `'Fund'`; unknown → `'Stock'`;
  (5) `mapTransactionType` — `'buy'` → `'Buy'`; `'sell'` → `'Sell'`; `'dividend'` → `'Dividend'`; `'transfer_in'` → `'Transfer In'`; unknown → `'Other'`;
  (6) `normalizePlaidData` with a minimal fixture (1 institution, 1 account, 1 security, 1 holding,
  1 transaction) returns `institutions[0].id`, `accounts[0].account_type`, `holdings[0].ticker`,
  `holdings[0].currency`, `transactions[0].type` with expected values.
  Export the three helpers via a `__TEST__` export (same pattern as `transferLinker.js`) to avoid
  making private internals public API.
  **Files:** `src/lib/plaidNormalizer.js` (add `__TEST__` export), new `test/plaidNormalizer.test.js`

- [x] **BB3 — Extract `buildSnapshotsFallback` + `calculateContributionTotals` from PortfolioDataContext.jsx (I14 Phase 4, architecture).**
  Following W4/X4/Y5 extractions, `PortfolioDataContext.jsx` is still 750 lines. The next
  extractable pure functions are `buildSnapshotsFallback` (lines ~141–156, creates time-series
  snapshots from holdings+accounts when no historical data exists — used by `buildHistoricalSnapshots`
  as a fallback) and `calculateContributionTotals` (lines ~301–315, sums cash contributions and
  withdrawals from a transaction list). Both are pure — no React, no context — but currently
  untestable from outside the file. Fix: move both functions into `src/lib/holdingsNormalizer.js`
  and replace the inline definitions with imports. Add two new `describe` blocks to
  `test/holdingsNormalizer.test.js`:
  - `buildSnapshotsFallback`: (1) 2 holdings in 2 accounts → snapshot has correct `total_value`
    and `by_account` breakdown; (2) empty holdings → returns a single snapshot with `total_value: 0`.
  - `calculateContributionTotals`: (1) deposit + withdrawal transactions → correct `totalDeposited`,
    `totalWithdrawn`, `netContributions`; (2) non-contribution types (buy, sell) excluded;
    (3) registered-account contribution filter excludes internal transfers.
  No behavior change — pure structural refactor.
  **Files:** `src/lib/holdingsNormalizer.js` (add exports), `src/lib/PortfolioDataContext.jsx`
  (import substitution), `test/holdingsNormalizer.test.js` (append tests)

- [x] **BB4 — Keyboard accessibility for Transactions table rows (accessibility).**
  `src/pages/Transactions.jsx` renders a table of transactions where clicking a `<tr>` expands a
  detail panel — but the rows have no `tabIndex`, no `onKeyDown`, and no ARIA state, so keyboard
  users cannot expand or collapse rows without a mouse. Apply the same pattern used in Holdings
  (I25): (1) Add `tabIndex={0}`, `role="row"`, `aria-expanded={isExpanded}` to each clickable
  `<tr>`. (2) Add `onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(prev => prev === tx.id ? null : tx.id); } else if (e.key === 'Escape' && isExpanded) setExpandedId(null); }}`.
  (3) Add a `focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring` ring to the
  `<tr>` className for visible keyboard focus. The Transactions table has no user-sortable columns
  (sorted by date server-side) so no `aria-sort` is needed. No visual change to mouse behavior.
  **Files:** `src/pages/Transactions.jsx` (clickable `<tr>` at line ~354)

- [x] **BB5 — Extract `applyTransferContextToHoldings` and `isExternalCashContribution` from PortfolioDataContext.jsx (I14 Phase 5, architecture).**
  Two more pure functions remain inline in `PortfolioDataContext.jsx` (lines ~289–355):
  `isExternalCashContribution` (~12 lines) detects whether a transaction is a real external cash
  deposit/withdrawal vs. an internal transfer (by checking if both source and destination accounts
  are known internal account IDs); `applyTransferContextToHoldings` (~40 lines) annotates holdings
  with transfer-context data (source/destination broker, linked accounts) from the transaction list.
  Both are untestable in isolation. Fix: move both to `src/lib/holdingsNormalizer.js`, export them,
  replace inline definitions in `PortfolioDataContext.jsx` with imports. Add tests to
  `test/holdingsNormalizer.test.js`:
  - `isExternalCashContribution`: (1) deposit with no source/destination → true; (2) deposit where
    source is a known account ID → false (internal transfer); (3) buy transaction → false;
    (4) withdrawal from unknown source → true.
  - `applyTransferContextToHoldings`: (1) holding with a linked transfer_in transaction gets
    `_transferContext.sourceAccount` populated; (2) holding with no matching transfer remains
    unchanged; (3) function does not mutate the input holdings array.
  No behavior change — pure structural refactor.
  **Files:** `src/lib/holdingsNormalizer.js` (add exports), `src/lib/PortfolioDataContext.jsx`
  (import substitution), `test/holdingsNormalizer.test.js` (append tests)

## Tier 18 — Test Coverage, Architecture & Security (replenish batch 2026-05-29)

- [ ] **CC1 — Unit tests for `calcHealthScore` in `healthScore.js` (correctness coverage HIGH).**
  `src/lib/healthScore.js` (260 lines) exports `calcHealthScore` — the engine that drives the
  portfolio health score and grade shown on the Insights page. It computes 8 scored factors
  (concentration risk, sector diversification, currency exposure, account type mix, unrealized
  gain buffer, cash drag, asset class mix, performance trend) with multi-level thresholds. It has
  zero test coverage; a regression in any threshold silently shows wrong scores and grades to
  every user on Insights. Add `test/healthScore.test.js` covering:
  (1) empty holdings → `{ score: 0, grade: 'N/A' }`;
  (2) single holding at 50% of portfolio → concentration factor score = 0 (threshold > 40%);
  (3) single holding at 10% → concentration factor full score (20 pts);
  (4) single sector → sector score = 2 (single-sector penalty);
  (5) 4 sectors with low HHI → sector score = 15 (well-diversified);
  (6) TFSA + Margin account mix → account type score = 10 (registered + non-registered);
  (7) 40% unrealized gain → unrealized buffer score = 15;
  (8) total score ≥ 80 → grade `'A'`; total 65-79 → `'B'`; total 45-64 → `'C'`; < 45 → `'D'`;
  (9) `factors` array has 8 entries with `id`, `score`, `max`, `note`, `good` fields.
  Keep fixtures minimal (2-5 synthetic holdings). No changes to `healthScore.js`.
  **Files:** new `test/healthScore.test.js`, `src/lib/healthScore.js`

- [ ] **CC2 — Unit tests for `heatmapEngine.js` color functions (correctness coverage MEDIUM).**
  `src/lib/heatmapEngine.js` (137 lines) exports `getHeatmapColor`, `formatHeatmapLabel`, and
  `getHeatmapCellColor` — pure functions that map portfolio concentration percentages to HSL color
  values and labels used by the Holdings page heatmap view. Zero test coverage. A regression
  corrupts the heatmap display for every user. Add `test/heatmapEngine.test.js` covering:
  (1) `getHeatmapColor` with `isRealized=true` → `intensity: 0`, transparent background,
  `label: 'Closed position'`;
  (2) `pctOfPortfolio=0, maxPctInView=50` → `intensity < 0.2` (subtle tint);
  (3) `pctOfPortfolio=45, maxPctInView=50` → `absoluteIntensity=0.9` drives `intensity ≥ 0.8`
  (very-high bucket: `hue=12`, `lightness=45`);
  (4) relative weight boost: `pctOfPortfolio=10, maxPctInView=10` → `relativeWeight=1.0`,
  `boostFactor=1.3` (maxPct<20 triggers boost) → `intensity ≥ 0.8`;
  (5) `formatHeatmapLabel(0.005, 0)` → `'Minimal concentration'`;
  (6) `formatHeatmapLabel(20, 0.7)` → contains `'High concentration'`;
  (7) `getHeatmapCellColor` with `isRealized=true` → returns string `'transparent'`;
  (8) `getHeatmapCellColor(50, 50, false)` → returns an `hsla(...)` string (opacity ≥ 0.25).
  No changes to `heatmapEngine.js`.
  **Files:** new `test/heatmapEngine.test.js`, `src/lib/heatmapEngine.js`

- [ ] **CC3 — Replace `dangerouslySetInnerHTML` in `TransactionAIAssistant.jsx` with `react-markdown` (security MEDIUM).**
  `src/components/transactions/TransactionAIAssistant.jsx` line 53 renders AI assistant responses
  via `dangerouslySetInnerHTML={{ __html: msg.content.replace(/bold-regex/).replace(/italic-regex/) }}`.
  This regex conversion does not strip `<script>`, `onerror=`, `<img>`, or other HTML/event
  handlers that could appear in a prompt-injected AI response. `react-markdown@9.0.1` is already
  in `package.json` but unused anywhere in `src/`. Fix: add `import ReactMarkdown from
  'react-markdown'` and replace the `<span dangerouslySetInnerHTML>` with
  `<ReactMarkdown className="prose prose-sm max-w-none text-xs leading-relaxed">
  {msg.content}</ReactMarkdown>`. Remove the two `.replace()` regex calls — `react-markdown`
  handles `**bold**` and `*italic*` natively and never injects raw HTML. Add
  `disallowedElements={['script', 'iframe', 'object']}` as a safety backstop. Verify that AI
  response formatting (bold section headers, bullet lists) still renders correctly in the
  Transaction AI chat panel.
  **Files:** `src/components/transactions/TransactionAIAssistant.jsx` (line ~53)

- [ ] **CC4 — Extract `buildRealizedTickerGroups` from Holdings.jsx to `src/lib/realizedGroupsEngine.js` (I15 Phase 3, architecture).**
  `buildRealizedTickerGroups` is a ~90-line module-scope function at line 98 of
  `src/pages/Holdings.jsx`. It groups FIFO realized positions by ticker, summing proceeds, cost,
  gain/loss, and fees (with optional FX conversion via a `convert` function), and powers the
  "Closed Positions" section. It is not exported and cannot be independently tested. Fix: move it
  verbatim to `src/lib/realizedGroupsEngine.js`, export it, and replace the inline definition in
  Holdings.jsx with an import. Add `test/realizedGroupsEngine.test.js` covering:
  (1) single realized position → one group entry with correct ticker, proceeds, cost, gain/loss;
  (2) two positions for the same ticker → merged into one group with summed proceeds and cost;
  (3) `convert` function applied — USD position with `displayCurrency='CAD'` → `proceeds_base`,
  `cost_base`, `gain_loss_base` use converted amounts;
  (4) empty input array → returns `{}` (no crash);
  (5) `_isUnclosed: true` position → excluded from groups (only fully-closed positions included).
  No behavior change — pure structural refactor.
  **Files:** new `src/lib/realizedGroupsEngine.js`, `src/pages/Holdings.jsx` (import substitution),
  new `test/realizedGroupsEngine.test.js`

- [ ] **CC5 — Extract `mergeEngineRecomputation` from PortfolioDataContext.jsx (I14 Phase 6, architecture HIGH).**
  Following the W4/X4/Y5/BB3/BB5 extraction series, `mergeEngineRecomputation` (lines 39–138,
  ~100 lines) is the next largest untestable function in `PortfolioDataContext.jsx`. It is the
  integration layer that merges transaction-engine output with broker statement holdings: calls
  `linkTransferTransactions`, `buildHoldingsFromTransactions`, indexes engine rows by
  `(account_id::ticker)`, then merges engine-computed values (realized gain, dividends, lot
  history) into broker rows — preferring broker cost basis when the engine reconstructs zero.
  This is the most critical function in the system (every reconciled holding passes through it)
  and is completely untestable in isolation. Fix: move it to `src/lib/holdingsNormalizer.js`,
  export it, and replace the inline definition in PortfolioDataContext.jsx with an import.
  The function's dependencies (`transactionEngineEnabled`, `linkTransferTransactions`,
  `buildHoldingsFromTransactions`, `safeNumber`) must be imported into holdingsNormalizer.js.
  Add tests to `test/holdingsNormalizer.test.js` using `vi.mock` for `transactionEngineEnabled`
  and `buildHoldingsFromTransactions`:
  (1) `transactionEngineEnabled()=false` → input holdings returned unchanged;
  (2) empty transactions → input holdings returned unchanged;
  (3) engine qty matches broker qty → engine realized gain, dividends, lots merged in;
  (4) engine qty mismatches broker → broker cost basis preserved; only flow fields merged;
  (5) engine cost = 0 but broker cost > 0 → `_broker_cost_preserved: true`, broker cost kept;
  (6) no matching engine row for a holding → holding returned as-is, no `_engine_computed`.
  No behavior change — pure structural refactor.
  **Files:** `src/lib/holdingsNormalizer.js` (add export, add imports), `src/lib/PortfolioDataContext.jsx`
  (import substitution), `test/holdingsNormalizer.test.js` (append tests), `src/lib/transactionEngine.js`
  (verify `transactionEngineEnabled` is exported or re-export from holdingsNormalizer)
