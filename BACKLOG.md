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

## Tier 0 — Correctness: calculations & metrics (do first)

- [ ] **T01 — Add Vitest + test the core holdings/transaction math.**
  Add `vitest` as a dev dependency, a `vitest.config.js`, and a `test` script to
  `unifolio-wealth-core/package.json`. Then write unit tests for
  `src/lib/transactionEngine.js` covering every column documented in
  `docs/HOLDINGS_MATH.md`: quantity, FIFO average price, cost basis, market
  value, unrealized P/L, realized P/L (FIFO), dividends, total return, daily
  P/L, % of portfolio. Use the worked examples in that doc (TTWO, MSFT, VOO,
  NVO from the IBKR sample) as fixtures with their stated expected values. Any
  result that cannot match the doc is a real bug — call it out in the PR body.

- [ ] **T02 — Test the tax, FX, and ETF X-Ray engines.**
  (Vitest is added by T01; if it is not present on your branch base, add it as
  part of this PR.) Write unit tests for: the tax engine (`calcTaxSummary`,
  `calcACBByTicker` — ACB, superficial-loss detection, 50% inclusion rate); FX
  conversion (`exchangeRates.js` / `resolveFx` — and assert no aggregation sums
  across currencies without conversion, per `HOLDINGS_MATH.md` §13); and the
  ETF X-Ray engine (`buildEtfXRay`, `calcTrueExposure`, `calcHealthScore`).

- [ ] **T03 — Correctness audit of every calculation engine.**
  Use the `qa` sub-agent to audit `transactionEngine.js`, `stackingEngine.js`,
  `etfEquivalenceMap.js`, the holdings-enrichment path, and the tax + ETF X-Ray
  engines against `docs/HOLDINGS_MATH.md` and the code itself. Fix clear,
  unambiguous bugs. For anything ambiguous or risky, write findings in the PR
  body and mark this task `[~]`. Never change a calculation you are unsure of.

## Tier 1 — Safe hardening (low risk, merge fast)

- [ ] **T04 — Replace the Base44 boilerplate README.**
  `unifolio-wealth-core/README.md` still says "Welcome to your Base44 project."
  Write a real README: what Unifolio is, prerequisites, env vars, the
  dev/build/lint/typecheck/test commands, and the `src/` layout.

- [ ] **T05 — Add `unifolio-wealth-core/.env.example`.**
  Document every env var the app reads. Frontend: `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`, `VITE_FINNHUB_API_KEY`, `VITE_FRED_API_KEY`.
  Serverless (`api/`): `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`,
  `PLAID_WEBHOOK_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`. One-line comment
  each, placeholder values only — never real secrets. Exclude `VITE_BASE44_*`.

- [ ] **T06 — ESLint cleanup.**
  Run `npm run lint`. Fix only mechanical issues (unused imports/vars, etc.).
  Zero behavior change.

- [ ] **T07 — Console-noise cleanup.**
  Remove stray debug `console.log` calls in `src/`. Keep intentional
  `console.warn` / `console.error`.

- [ ] **T08 — Loading & empty states for `src/pages/Performance.jsx`.**
  Ensure a proper loading state and a graceful empty state (no blank flash).

- [ ] **T09 — Error boundary coverage.**
  Confirm `ErrorBoundary` wraps route content so one page crash can't
  white-screen the app. Add coverage if missing.

## Tier 2 — Known-issue hardening (medium risk, review carefully)

- [ ] **T10 — Entity-read guards.**
  Audit Supabase/entity reads in `src/lib/*Context.jsx` and pages for access
  that can throw on a null/404 response. Apply a consistent try/catch →
  safe-default pattern.

- [ ] **T11 — Memoize `PortfolioDataContext.jsx`.**
  Ensure the context `value` is wrapped in `useMemo` and expensive derived data
  is memoized, to cut re-renders. No behavior change.

- [ ] **T12 — Currency-formatting consistency.**
  Find places rendering money without the shared `formatCurrency` helper
  (`src/components/shared/ValueDisplay`). Route them through it.

- [ ] **T13 — Stale realtime refresh — investigate `LiveDataContext`.**
  Investigate the stale-refresh issue. If the fix is clear and contained, make
  it. If not, write findings in the PR body and mark this `[~]`.

- [ ] **T14 — Harden the `api/` serverless functions.**
  For `api/yquote.js`, `api/chart.js`, `api/audit/write.js`,
  `api/account/delete-all.js`, and `api/plaid/*`: add input validation,
  consistent error responses, and ensure no secret values are logged or
  returned. Behavior-preserving robustness only — do not change what the
  functions do.

## Tier 3 — Base44 removal

- [ ] **T15 — Remove Base44 entirely, including its two dead pages.**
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

- [ ] **T16 — Lazy-load heavy routes.**
  `three`, `recharts`, `react-quill`, `react-leaflet` are heavy. Code-split the
  routes/widgets that use them with `React.lazy` + `Suspense`. Verify each
  route still works.

- [ ] **T17 — Accessibility pass on sidebar + topbar.**
  Keyboard navigation, visible focus rings, and `aria-label`s on icon-only
  controls in `src/components/layout/`. No visual regressions.
