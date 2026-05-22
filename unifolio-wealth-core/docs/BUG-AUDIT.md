# Bug Audit — Functional Debugging Sweep (D1)

Date: 2026-05-22
Scope: critical user flows — Auth & account, Plaid integration, Import,
core data load (`PortfolioDataContext` / `LiveDataContext`) and per-page
data fetch + empty/error states.

Method: code-trace of each flow on success **and** on failure (external calls
returning null / 404 / timeout). Findings below are everything not already
fixed in this branch.

## Tooling baseline

| Check | Result |
|---|---|
| `npm run build` | Passes. The `Duplicate key "currency"` esbuild warning is gone after the fix below. |
| `npm run lint` | 52 errors, all pre-existing (unused imports / vars in 8 files). No new errors introduced. |
| `npm run typecheck` | Many pre-existing errors, all of the form `Property 'x' does not exist on type 'IntrinsicAttributes & RefAttributes<any>'` in `Welcome.jsx`, `Watchlist.jsx`, etc. — JSX/`forwardRef` typing noise, not runtime bugs. Not introduced by this sweep. |
| `npm run test` | No `test` script exists in `package.json`. Nothing to run. |

---

## Fixed in this branch (safe, in-scope)

### F1 — Duplicate `currency` key silently discarded the currency correction — CRITICAL
- Flow: Core data load — `PortfolioDataContext` / holdings normalization.
- File: `src/lib/PortfolioDataContext.jsx:225` and `:251`.
- Symptom: `withAliases()` set `currency: correctedCurrency` at line 225 (the
  output of `inferCanonicalCurrency`, the whole point of the file), then a
  second `currency:` key in the same object literal at line 251 overrode it
  with `holding.currency ?? account?.base_currency ?? 'USD'`. The later key
  wins, so every holding kept its raw broker currency tag — which is often the
  account base currency, not the security's listing currency. Money math
  (`convert(..., holding.currency)`) then used the wrong unit. esbuild flagged
  it as `Duplicate key "currency"`.
- Fix: removed the duplicate line 251 so the corrected currency survives.

### F2 — Plaid sync/disconnect silently swallowed API failures — MEDIUM
- Flow: Plaid — manual sync / disconnect from Import Center.
- File: `src/pages/ImportCenter.jsx` `PlaidSection.handleSync` / `handleDisconnect`.
- Symptom: both did `await fetch(...)` with no `res.ok` check and no `catch`.
  A 500/404 from `/api/plaid/sync` or `/api/plaid/disconnect` was discarded —
  the spinner stopped, `loadItems()` re-ran, and the user saw no error. The
  connection appeared to "sync" while nothing happened.
- Fix: added `res.ok` checks, parse the error body, and surface the message
  through a new `actionError` state rendered in the panel.

---

## Reported (not fixed — structural / risky / out of small-fix scope)

### B1 — MFA challenge at sign-in is bypassable — HIGH (security)
- Flow: Auth — sign in with TOTP enrolled.
- File: `src/pages/Welcome.jsx:55-88` (`handleSignIn`) interacting with
  `src/App.jsx:49-75` (`AuthenticatedApp`) and `src/lib/AuthContext.jsx:106-134`.
- Symptom: Supabase returns a session at AAL1 the moment `signInWithPassword`
  succeeds. `AuthContext.onAuthStateChange` immediately sets
  `isAuthenticated = true`. `AuthenticatedApp` renders `<Welcome/>` only while
  `!isAuthenticated` (line 73), so the instant sign-in resolves, Welcome is
  unmounted and the routed app renders — **before** `handleSignIn`'s
  `getAuthenticatorAssuranceLevel()` await resolves and before `MfaChallenge`
  can mount. There is no AAL2 gate anywhere in the protected-route tree
  (`grep` confirms `MfaChallenge` is referenced only in `Welcome.jsx`). A user
  with TOTP enrolled can reach the full app with only a password.
- Suggested fix: gate the routed app on AAL, not just `isAuthenticated`.
  Expose an `mfaRequired`/`aalSatisfied` flag from `AuthContext` (compute via
  `getAuthenticatorAssuranceLevel` inside `onAuthStateChange`), and in
  `AuthenticatedApp` render `MfaChallenge` (full-screen) whenever a session
  exists but AAL2 is required. Remove the racey check from `Welcome`.

### B2 — `ProtectedRoute.jsx` is dead and broken — MEDIUM
- Flow: Auth — protected routes.
- File: `src/components/ProtectedRoute.jsx:13,16,26`.
- Symptom: the component destructures `authChecked`, `checkUserAuth` and treats
  `authError` as an object (`authError.type === 'user_not_registered'`). The
  current `AuthContext` provides **none** of these — no `authChecked`, no
  `checkUserAuth`, and `authError` is a plain string. If this component were
  ever mounted it would: call `checkUserAuth()` (`undefined`) → TypeError; and
  `authError.type` would always be `undefined`. It is currently unreferenced —
  `App.jsx` routes through `AuthenticatedApp` directly — so it is pure dead
  code, but it is a live trap for any future use and the `UserNotRegistered`
  path is therefore unreachable.
- Suggested fix: either delete `ProtectedRoute.jsx` + `UserNotRegisteredError.jsx`
  if the "user not registered" flow is genuinely retired, or rewrite
  `ProtectedRoute` against the real `AuthContext` surface and wire it into
  `App.jsx`. Not a small/safe change either way — needs a product decision.

### B3 — `LiveDataContext` update loop can fail to start for late-registered tickers — MEDIUM
- Flow: Core data load — live price simulation.
- File: `src/lib/LiveDataContext.jsx:226-259`.
- Symptom: the main loop effect depends only on `[liveDataEnabled, updateAllLiveData]`.
  It checks `tickersRef.current.size > 0` once, at effect run time, and
  `return`s early if zero. Tickers registered later via `registerTicker()`
  (called from pages in their own `useEffect`s) mutate the ref but do **not**
  re-trigger this effect. The seed effect (line 158) also rebuilds
  `tickersRef.current` directly without re-running the loop effect. If the loop
  effect happens to run before any tickers exist (empty portfolio that later
  loads, or a render-order race), the live loop never starts and prices freeze.
- Suggested fix: drive the loop off a state value (e.g. a `tickerCount` /
  `registeredVersion` counter bumped by `registerTicker` and by the seed
  effect) instead of reading `.size` off a ref, so the effect re-subscribes
  when assets appear.

### B4 — Portfolio data-load failures are indistinguishable from an empty portfolio — MEDIUM
- Flow: Core data load — `PortfolioDataContext` + every page's empty state.
- File: `src/lib/PortfolioDataContext.jsx:852-857`; pages e.g.
  `Performance.jsx:52`, `Transactions.jsx:249`, `TaxReport.jsx:256`,
  `Accounts.jsx:301`, `Dashboard.jsx`.
- Symptom: when the Supabase load throws (timeout, network, RLS, 404), the
  catch block logs a `console.warn` and silently falls back to
  `emptyBundle()` (or the local-import bundle). The bundle then has
  `isEmptyPortfolio: true`, so every page renders `<EmptyPortfolioState/>` —
  telling a user with a real portfolio that they have no data. There is no
  error flag on the context and no page consults `isLoadingPortfolio` for a
  loading state, so a transient failure looks like data loss.
- Suggested fix: add a `loadError` flag to the bundle/context, distinct from
  `isEmptyPortfolio`, and have pages show a "couldn't load — retry" state
  (with `refreshPortfolioData`) instead of the empty state when `loadError`
  is set. Optionally surface `isLoadingPortfolio` as a skeleton.

### B5 — Reconnect failures give the user no feedback on the Accounts page — MEDIUM
- Flow: Plaid — reconnect (update mode).
- File: `src/pages/Accounts.jsx:390-393`; `src/components/plaid/PlaidReconnectButton.jsx`.
- Symptom: `Accounts.jsx` renders `<PlaidReconnectButton itemId=... onReconnected=.../>`
  with **no `onError` prop**. `PlaidReconnectButton` reports every failure
  (link-token fetch error, network error, Plaid Link exit error, post-reconnect
  sync error) exclusively through `onError?.()`. With `onError` undefined every
  failure is a silent no-op: the button just sits at "Preparing…" or returns to
  idle and the user is never told the reconnect failed.
- Suggested fix: pass an `onError` handler from `Accounts.jsx` that renders the
  message near the affected institution card. Requires per-institution error
  state inside the `Object.entries(grouped).map(...)` body (not a one-line
  change, hence reported rather than fixed).

### B6 — `exchange.js` initial sync diverges from the shared `_sync-core.js` — MEDIUM
- Flow: Plaid — first connect (`itemPublicTokenExchange` → initial sync).
- File: `api/plaid/exchange.js:36,45-85` vs `api/plaid/_sync-core.js`.
- Symptom: `exchange.js` ships its **own** inline `syncItem` (line 45) instead
  of importing the shared one from `_sync-core.js`. The inline version does NOT
  call `investmentsTransactionsGet`, so on the very first connect **no
  investment transactions are imported** — they only appear after a later
  manual sync or a webhook-driven sync (both of which use `_sync-core.js`).
  The two also differ in error handling: `_sync-core.js` marks the item
  `login_required`/`error` on a fetch failure; the inline version does not.
  Transaction-derived data (FIFO lots, historical snapshots, contribution
  totals) is therefore empty or wrong until the first re-sync.
- Suggested fix: delete the inline `syncItem` in `exchange.js` and call the
  shared `syncItem` from `_sync-core.js` (it already accepts every argument
  `exchange.js` has). Low-risk in principle but it changes first-connect
  behavior and touches a money-path serverless function — flagged for review
  rather than auto-applied.

### B7 — `api/chart.js` / `api/yquote.js` propagate upstream non-2xx as raw status — LOW
- Flow: Core data load — price/chart fetch.
- File: `api/chart.js:30-32`, `api/yquote.js:29-31`.
- Symptom: when Yahoo returns 404/429/5xx the proxy forwards that exact status
  (`res.status(upstream.status)`). Yahoo intermittently 404s valid-but-unknown
  tickers and 429s on rate limit. Callers (`stockApi.js`) must treat any
  non-2xx as "no quote" — if any caller only special-cases 200 vs 500 it will
  mis-handle a 404/429. Forwarding 429 verbatim can also trip browser/CDN
  retry behavior.
- Suggested fix: normalize upstream failures to a `200 { error, quotes: {} }`
  (or a single sentinel status) so callers have one predictable
  "no data" shape, and let the existing `Cache-Control` stale-while-revalidate
  smooth over transient upstream errors.

### B8 — `enrichHoldingsWithMarketData` keeps stale `daily_pnl` when a quote is missing — LOW
- Flow: Core data load — quote enrichment.
- File: `src/lib/PortfolioDataContext.jsx:537-539`.
- Symptom: `previousClose` falls back to `brokerPrice || currentPrice` when the
  quote is missing, but `dailyPnl` is then computed only when
  `quote?.previous_close` is truthy; otherwise it keeps `holding.daily_pnl_amount`.
  For a freshly imported holding with no broker `daily_pnl` and no live quote
  (Finnhub/Yahoo timeout), daily P/L stays `0` while `previousClose` was
  silently set equal to `currentPrice` — internally consistent but it can
  present a real position as "0.00% today" indefinitely after an API outage,
  with no "stale" indicator beyond `valuation_status`.
- Suggested fix: when no live quote is available, mark the row's daily-P/L
  fields as unknown (`null`) rather than `0`, and have the UI render "—"
  instead of a fake `0.00%`.

### B9 — `withAliases` daily-P/L percent divides by cost basis, not market value — LOW
- Flow: Core data load — holdings normalization (Holdings / Dashboard math).
- File: `src/lib/PortfolioDataContext.jsx:243-244,565-566`.
- Symptom: `unrealized_gain_loss_percent` and `daily_pnl_percent` are both
  computed as `amount / cost_basis * 100`. A daily-change percentage is
  conventionally `daily_pnl / previous_market_value` (or vs prior close),
  not vs original cost basis. For a holding far in the money this understates
  the day's percent move; far underwater it overstates it. Verify against
  `docs/HOLDINGS_MATH.md` before changing — it may be an intentional spec
  choice, but it reads as a units mismatch for the *daily* figure.
- Suggested fix: confirm intended denominator in `docs/HOLDINGS_MATH.md`; if
  daily-% should be vs prior value, divide `daily_pnl_amount` by
  `quantity * previous_close` instead of `cost_basis`.

### B10 — `webhook.js` re-sync uses a possibly stale `access_token` — LOW
- Flow: Plaid — webhook-driven re-sync.
- File: `api/plaid/webhook.js:119-171`.
- Symptom: the webhook fetches `plaid_items` once, then on a `HOLDINGS` /
  `INVESTMENTS_TRANSACTIONS` event fires `syncItem` with the row's
  `access_token`. If a near-simultaneous reconnect updated the token, the
  fire-and-forget sync can run with the old one and fail with
  `ITEM_LOGIN_REQUIRED`, which `_sync-core.js` then writes back as
  `login_required` — flipping a freshly-reconnected item back into an error
  state. Narrow race, but it exists because the read is not re-validated.
- Suggested fix: re-read the `plaid_items` row inside the async worker
  immediately before `syncItem`, or have `syncItem` accept an item lookup
  rather than a pre-fetched token.

---

## Notes / non-issues checked

- `PlaidConnectButton.jsx` — `usePlaidLink` is correctly isolated in an inner
  component only mounted once a real `link_token` exists; effect cleanup uses
  `cancelled` guards. No bug.
- `MfaChallenge.jsx` — challenge/verify/restart and `cancel → logout` flow are
  sound. No bug. (The bypass in B1 is in how/whether it gets *mounted*, not in
  the component itself.)
- `ResetPassword.jsx` — `PASSWORD_RECOVERY` listener + 6 s expiry timeout +
  countdown redirect all clean. No bug.
- `saveParsedImport` (`importPersistence.js`) — does dispatch
  `unifolio:portfolio-imported` (line 609); the wizard import path correctly
  triggers a `PortfolioDataContext` refresh. No bug.
- `supabaseClient.js` stub — missing-env fallback is well-formed; app degrades
  to demo mode rather than crashing. No bug.
- `base_currency || 'CAD'` cash-currency default is consistent across all
  pages (Dashboard, Holdings, Accounts, Insights, Performance, PortfolioBreakdown,
  portfolioUnificationCalculator) — an intentional Canada-first convention,
  not a bug. (`PredictionMarkets.jsx` uses `a.currency || 'USD'` on a different
  entity type — left as-is; unverified, low confidence.)

## Summary

- Bugs fixed in this branch: **2** (1 critical, 1 medium).
- Bugs reported above: **10** — 1 high, 5 medium, 4 low.
</content>
</invoke>
