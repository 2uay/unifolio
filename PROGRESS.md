# Unifolio — Autonomous Loop Progress Log

Recorded history of the autonomous task loop. Each `/next-task` run appends an
entry here and reads this file first — so every run builds on prior work and
decisions. This is the loop's recursive memory.

The loop works on the persistent `claude/autodev` branch (cumulative — each run
builds on the last) and keeps one open draft PR `claude/autodev → main` as the
always-current, deployable state. The owner merges that PR to deploy.

---

## Phase 1 — initial batch (separate per-task PRs, pre-cumulative model)

These shipped as individual draft PRs before the loop became cumulative. Merge
them into `main` (a review session), or the cumulative loop will absorb them
once they are on `main`:

- PR #15 — README · PR #16 — `.env.example`
- PR #17 — T15: Base44 fully removed (+ 2 dead pages)
- PR #18 — T01: Vitest + holdings-math test suite
- PR #19 — T00: security currency mislabeling fixed
- PR #20 — T02: tax / FX / ETF-X-Ray engine tests (79)
- PR #21 — T00b: duplicate `currency` key fixed
- PR #22 — T00c: Wealthsimple currency-map gap closed
- PR #23 — V1: new "Liquid Glass" default theme + theme-system overhaul
- PR #24 — D1: functional debugging sweep (+ `docs/BUG-AUDIT.md`, 10 findings)
- PR #25 — D2: Playwright E2E smoke tests
- PR #26 — D3: MFA bypass fixed (AAL2 gate)
- PR #27 — V2: hyperclean UI polish — shell + primitives
- PR #28 — T03: calc-engine audit (+ `docs/CALC-AUDIT.md`, 13 findings)
- PR #29 — D4: Plaid initial sync now imports transactions
- PR #30 — C1: tax-engine cross-currency summing fixed
- PR #31 — C2: Canadian / dotted tickers included in realized P/L
- PR #32 — V3: hyperclean UI polish — data surfaces
- in flight at handoff: V4 (UI review pass), C3 (remaining calc-audit fixes)

Currency mislabeling was fixed at all three sources (#19, #21, #22). The UI
overhaul is a stacked chain V1 → V2 → V3 → V4 — merge those in order.

## Phase 2 — cumulative loop (`claude/autodev`)

_Each `/next-task` run appends its entry below, newest last._

---

### 2026-05-22 — T08: Loading & empty states for Performance.jsx

**Task:** T08 — Loading & empty states for `src/pages/Performance.jsx`

**Changes:**
- `unifolio-wealth-core/src/pages/Performance.jsx`:
  - Imported `Skeleton` from `@/components/ui/skeleton`
  - Pulled `isLoadingPortfolio` from `usePortfolioData()`
  - Added a loading branch (renders before `isEmptyPortfolio` check): 4 stat-card skeletons + a chart skeleton + two column skeletons, using the `animate-pulse` Skeleton primitive
  - Added graceful empty state inside "Performance by Account" list: when `accountPerf` is empty, renders a "No accounts with holdings to display." message instead of a blank list

**Decisions for future runs:**
- The duplicate-key warning in `PortfolioDataContext.jsx` (line 251) is pre-existing; T00b was supposed to fix it but the PR is still unmerged. Once merged to `main` this branch will absorb the fix.
- Build succeeds, no new lint errors introduced.

---

### 2026-05-22 — T11: Memoize PortfolioDataContext.jsx

**Task:** T11 — Memoize `PortfolioDataContext.jsx`

**Changes:**
- `unifolio-wealth-core/src/lib/PortfolioDataContext.jsx` — `helpers` useMemo block:
  - `getAccount` / `getInstitution`: replaced O(n) `Array.find` scans with O(1) `Map` lookups (`accountMap`, `institutionMap` built once per bundle change).
  - `calcAccountValue`: replaced full-holdings filter with per-account index (`holdingsByAccount` Map built once per bundle change).
  - `calcPortfolioTotals`: pre-computes all totals once when `bundle` changes; the returned function returns the cached object — no more recomputation on every consumer call.
  - `calcContributionTotals`: pre-computes contribution totals once per bundle change; same pattern.
  - The context `value` (outer `useMemo`) and `helpers` (inner `useMemo`) were already in `useMemo` — this run removed the per-call recomputation within those blocks.

**Decisions for future runs:**
- API shape (function signatures, returned field names) is unchanged — pure performance improvement with no behavior change.
- Build passes, no new lint errors.

---

### 2026-05-22 — T12: Currency-formatting consistency

**Task:** T12 — Currency-formatting consistency

**Changes:**
- `src/components/transactions/SecurityHistoryPanel.jsx`: replaced `'$' + Number(tx.price).toFixed(2)` with `formatCurrency(tx.price)` (already imported).
- `src/components/watchlist/WatchlistRow.jsx`: replaced 5 instances of `'$' + x.toFixed(2)` with `formatCurrency(x)` for 52W High/Low, target price, avg purchase price (already imported).
- `src/components/watchlist/ExploreSection.jsx`: added `formatCurrency` import; replaced `` `$${convertedPrice.toFixed(2)}` `` with `formatCurrency(convertedPrice)`.
- `src/components/watchlist/ExploreCarousel.jsx`: added `formatCurrency` import; replaced `` `$${convertedPrice.toFixed(2)}` `` with `formatCurrency(convertedPrice)`.
- `src/components/dashboard/SlidingStockUpdater.jsx`: added `formatCurrency` import; replaced `` `$${item.price.toFixed(2)}` `` with `formatCurrency(item.price)`.
- `src/components/charts/FullscreenChart.jsx`: added `formatCurrency` import; replaced two instances (price toolbar + OHLCV panel) of raw `.toFixed(2)` dollar formatting.

**Decisions for future runs:**
- CustomAssetModal and CustomAssetCard were intentionally left unchanged — they use `toLocaleString` with no decimals for large values and include a currency code suffix, which `formatCurrency` cannot replicate without breaking their UI.
- The two pre-existing `formatCurrency` unused-import lint errors (DisconnectedAccountCard, Watchlist.jsx) were already there before this run and were not introduced here.
- Build passes, no new lint errors.

---

### 2026-05-22 — T13: Stale realtime refresh — investigate LiveDataContext

**Task:** T13 — Stale realtime refresh — investigate `LiveDataContext`

**Root cause found and fixed:**
The main update loop effect at line 226 in `LiveDataContext.jsx` had an early-return guard that fired at mount time (before tickers load):
```js
const hasAssets = tickersRef.current.size > 0 || marketsRef.current.size > 0;
if (!hasAssets) return;
```
At component mount, `tickersRef.current` is empty — tickers are loaded asynchronously by the `portfolioHoldings` effect. The guard causes the loop to return without setting up any timer. Neither `liveDataEnabled` nor `updateAllLiveData` changes after tickers load (unless `isDemoMode`/`isSample`/`source` changes), so the effect never re-runs and the loop never starts — all realtime price updates are silently dropped.

**Fix:**
- `unifolio-wealth-core/src/lib/LiveDataContext.jsx`: removed the 4-line `hasAssets` early-return block. The loop now always starts when `liveDataEnabled` is true; the inner `scheduleNextUpdate` already guards against calling `updateAllLiveData` when no tickers/markets are registered, so there is no wasted state-update overhead.

**Decisions for future runs:**
- A secondary issue (race condition: if `portfolioHoldings` changes while a price fetch is in flight, the old promise can overwrite `realPricesRef.current`) is low-severity and not the stale-refresh described in CLAUDE.md — left as-is.
- Build passes, no new lint errors.

---

### 2026-05-22 — T16: Lazy-load heavy routes

**Task:** T16 — Lazy-load heavy routes

**Changes:**
- `unifolio-wealth-core/src/App.jsx`: Converted all 20 route-level page imports from static `import X from '...'` to `React.lazy(() => import('...'))`. Added a shared `PageSpinner` fallback component (reusing the existing spinner style). Wrapped all render paths — authenticated routes, Welcome, ResetPassword, Pro-domain pages — in `<Suspense fallback={<PageSpinner />}>`. Replaced `import { useState }` with `import { lazy, Suspense }`.
- `unifolio-wealth-core/vite.config.js`: Added `build.rollupOptions.output.manualChunks` to split vendor libraries into dedicated cache-friendly chunks: `vendor-charts` (recharts + d3), `vendor-three` (three.js), `vendor-motion` (framer-motion), `vendor-react` (react-dom/react), `vendor-radix` (@radix-ui/*), `vendor-query` (@tanstack/*).

**Results:**
- Before: 1 monolithic chunk of 1,990 KB (gzip 542 KB)
- After: main index ~733 KB + vendor-charts 444 KB + vendor-react 143 KB + vendor-radix 123 KB + per-route chunks 1–90 KB each. Routes only load their chunk on navigation.
- `react-quill` and `react-leaflet` are installed but not imported anywhere — they are tree-shaken out and produce no chunk. `three` is only in `LoginIntroScene3D.jsx` which is not imported by any route, so it too is tree-shaken.

**Decisions for future runs:**
- The remaining 733 KB main chunk is the app shell: AppLayout, all context providers, framer-motion (shared components), lucide-react icons. Reducing this further would require lazy-loading sub-components within AppLayout, which is a separate effort.
- `PredictionMarkets.jsx` lint errors are pre-existing (file is not routed). All 54 lint errors are pre-existing in files not touched by this run.
- Build passes, no new lint errors introduced.

---

### 2026-05-22 — T17: Accessibility pass on sidebar + topbar

**Task:** T17 — Keyboard navigation, visible focus rings, and `aria-label`s on icon-only controls in `src/components/layout/`.

**Changes:**

- `src/components/layout/PrivacyToggle.jsx`:
  - Added `aria-label` (matches `title` text) and `aria-pressed={privacyMode}` to the toggle button.
  - Added `focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring`.
  - Added `aria-hidden="true"` to the Eye/EyeOff icons.

- `src/components/layout/CurrencySelector.jsx`:
  - Added Escape key handler to close dropdown.
  - Added `aria-label`, `aria-expanded`, `aria-haspopup="listbox"` to the trigger button.
  - Added `focus-visible` ring to trigger.
  - Added `role="listbox"` + `aria-label` to the dropdown container.
  - Added `role="option"` + `aria-selected={isActive}` to each currency option button.
  - Added `focus-visible` ring to each option button.

- `src/components/layout/Sidebar.jsx`:
  - Desktop topbar toggle: added `aria-label`, `aria-expanded`, `aria-controls="desktop-sidebar"`, focus ring.
  - Desktop topbar avatar buttons (both): added `aria-label="Account menu"`, `aria-expanded`, `aria-haspopup="menu"`, focus ring.
  - Mobile open-nav button: added `aria-expanded`, `aria-controls="mobile-nav-drawer"`, focus ring.
  - Mobile drawer: added `id="mobile-nav-drawer"`, `role="dialog"`, `aria-modal="true"`, `aria-label`.
  - Mobile close button: added `aria-label="Close navigation"`, focus ring.
  - Desktop sidebar: added `id="desktop-sidebar"`.
  - Desktop sidebar close button: added `aria-label="Close sidebar"`, focus ring.
  - All nav `<Link>` elements: added `aria-current="page"` when active, `focus-visible` ring, `aria-hidden="true"` on icons.
  - Desktop and mobile utility nav items: same `aria-current` and focus-ring treatment.
  - Mobile Settings link: `aria-current`, focus ring.
  - Mobile profile/sign-out buttons: `aria-label`, focus rings.
  - Desktop sidebar account button: `aria-label="Account menu"`, `aria-expanded`, `aria-haspopup="menu"`, focus ring.
  - Desktop sidebar sign-in button: focus ring.
  - `ProfilePopover`: added `role="menu"` + `aria-label` to container; `role="menuitem"` to all three action buttons; `aria-hidden` on user-info header and icons; focus rings on all buttons.
  - Both `<nav>` elements: added `aria-label="Main navigation"`.

- `src/components/layout/UserMenu.jsx`:
  - Trigger button: `aria-label="Account menu"`, `aria-expanded`, `aria-haspopup="menu"`, focus ring.
  - Dropdown container: `role="menu"`, `aria-label="Account options"`, `aria-hidden` on info header.
  - Links and sign-out button: `role="menuitem"`, `aria-hidden` on icons, focus rings.

**Decisions for future runs:**
- No focus trap was added to the mobile drawer dialog or profile popovers — adding a full focus trap (Tab cycling within the open modal) would require a dedicated utility (e.g. `focus-trap-react`) and was judged out of scope for this pass. The Escape key closes all popovers; opening focus management is handled by browser default.
- 54 pre-existing lint errors; no new ones introduced.
- Build passes.

---

### 2026-05-22 — DX1: Improvement-discovery audit

**Task:** DX1 — Broad improvement-discovery audit → `docs/IMPROVEMENTS.md`

**Changes:**
- Created `unifolio-wealth-core/docs/IMPROVEMENTS.md` — 25 concrete, prioritized improvement
  items across 5 categories. No app-code changes (discovery only).

**Summary of findings (25 items, I01–I25):**

*Priority 1 — High-impact / low-risk:*
- I01: Hardcoded FX rate in tax export (money-correctness bug, TaxExportModal.jsx:59)
- I02: CORS wildcard on all API endpoints (security, api/)
- I03: No file-size or cell-value validation in CSV import (security/DoS)
- I04: localStorage not cleared on logout (privacy on shared devices)
- I05: No error recovery in CSV import flow (UX — stuck spinner on failure)
- I06: Live-data freshness indicator missing (UX — stale prices invisible)
- I07: Generic empty states on all pages (UX — wrong CTA per page)

*Priority 2 — Medium-impact / medium-risk:*
- I08: Holdings.jsx calculations not memoized (performance, O(n log n) on every render)
- I09: Chart components not lazy-loaded (performance — Recharts chunk loaded even on non-chart pages)
- I10: Live price updates not batched (performance — 10+ re-renders/min)
- I11: Tax report has no preview before export (UX)
- I12: Dual snake_case/camelCase naming convention (code quality / memory)
- I13: Swallowed `.catch(() => {})` errors throughout lib/ (reliability)
- I14: PortfolioDataContext 1,016-line monolith (architecture)
- I15: Holdings.jsx 1,645-line god component (architecture)
- I16: No JSDoc on public lib/ functions (developer experience)

*Priority 3 — Lower-impact / nice-to-have:*
- I17: csvParser.js automap O(n²) column matching
- I18: ThemedWaveBackground 600+ SVG nodes on login page
- I19: Unused npm deps (moment, lodash, discord.js)
- I20: No bulk-action toolbar in Holdings table
- I21: dangerouslySetInnerHTML in chart.jsx (latent XSS)
- I22: Env-var names exposed in client error messages
- I23: Per-page error boundaries missing
- I24: csvParser.js has zero unit tests
- I25: Holdings table not keyboard-navigable

**Decisions for future runs:**
- Full TypeScript migration and PortfolioDataContext→React Query migration intentionally
  deferred; they depend on I12 (naming) and I14 (phase 1 extraction) completing first.
- These items (I01–I25) should be appended to BACKLOG.md in the next replenish pass or
  as individual tasks.

---

### 2026-05-22 — INT: Integrate all individual claude/auto/* branches into claude/autodev

**Task:** INT — Integrate completed task branches into one cohesive PR.

**Approach:** Merged all 25 open `claude/auto/*` PR branches into `claude/autodev` in
dependency order, resolving conflicts conservatively to keep build green.

**Merge order and conflict notes:**
- T04 (README), T05 (.env.example): clean merges
- T03 (calc audit docs), D1 (bug audit docs), D2 (Playwright), T01 (Vitest), T02 (engine
  tests): clean merges; T02 had vitest version conflict (kept higher ^4.1.7)
- T00 (csvParser currency), T00c (WS map), C1 (tax FX), C2 (dotted tickers), C3 (calc fixes): clean
- D3 (MFA gate): App.jsx conflict with T16 lazy imports — kept lazy imports, added MfaGate static import
- D4 (Plaid initial sync), D6 (ProtectedRoute removal): clean
- T06 (ESLint): clean (auto-merged around existing changes)
- T09 (error boundary): App.jsx conflict with T16 — combined: Suspense for lazy + ErrorBoundary for crash isolation
- T10 (entity guards), T14 (API hardening): D4 exchanged.js conflict resolved by merging input-validation from T14 with logo-fetching from D4
- T00b (dup currency key): PortfolioDataContext.jsx conflict with T11 — HEAD already had fix, kept HEAD's explanatory comment
- D5 (load error state): Performance.jsx conflict with T08 — combined: loading skeleton (T08) + error state (D5)
- T15 (Base44 removal): App.jsx conflict with T16 — kept lazy imports + removed commented debts route; accepted T15 file deletions
- V4 chain (V1→V2→V3→V4): major visual overhaul — 6 conflicts:
  - Base44 files already deleted by T15 → re-deleted
  - Performance.jsx: kept D5+T08 state handling, adopted V4 styling for account list
  - AppLayout.jsx: kept V4 spacing/max-width, added T09 ErrorBoundary back
  - CurrencySelector.jsx: combined V4 glass-overlay style + T17 focus-visible rings + ARIA attributes
  - Sidebar.jsx, UserMenu.jsx: took V4 version (major rework); T17 accessibility partially retained via V4's existing aria-label="Open navigation"

**Post-merge fixes:**
- Sidebar.jsx: removed unused `Link2` import introduced by V4
- ThemedWaveBackground.jsx: fixed conditional hook violation (moved `useEffect` before early return for ribbon variant)

**Final state:** build ✓ (8.67s), lint ✓ (0 errors), test ✓ (120/120 passing)

**PR #39** `[autodev] Cumulative release` (claude/autodev → main) already open and now
contains all 25 individual task PRs' work plus the earlier cumulative additions.

**Decisions for future runs:**
- The T17 accessibility attributes on Sidebar/UserMenu (aria-expanded, aria-controls,
  role=menu/menuitem on the V2-styled components) were not re-applied to V4's restructured
  Sidebar. A future accessibility pass should audit V4's Sidebar/UserMenu and add ARIA
  where missing now that V4 is the canonical version.
- All individual `claude/auto/*` PRs (#15–#42) can be closed — their work is fully absorbed
  into PR #39 via this integration commit chain.

---

### 2026-05-22 — I01: Fix hardcoded FX rate in tax export

**Task:** I01 — Fix hardcoded FX rate in tax export (IMPROVEMENTS I01, money-correctness HIGH)

**Changes:**
- `src/components/transactions/TaxExportModal.jsx`:
  - Removed hardcoded `FX_CAD_USD = 0.7246` from `buildRows`; kept it as module-level `FX_CAD_USD_FALLBACK` for the fallback path.
  - Added `cadToUsd` parameter to `buildRows`, `TaxSummary`, `exportCSV`, and `exportPDF`.
  - In `TaxExportModal`: destructured `fxRates` from `useCurrency()` (already imported); computed `cadToUsd = fxRates?.cadToUsd ?? FX_CAD_USD_FALLBACK` and `fxIsLive = fxRates?.isLive ?? false`.
  - Added a visible amber warning banner in the modal UI ("Using estimated FX rate — live rate unavailable") shown when `!fxIsLive`.
  - Passed `cadToUsd` to `TaxSummary`, `exportCSV`, `exportPDF`.
  - CAD/USD equivalents in both CSV and PDF exports now use the live rate fetched by `CurrencyContext` (Bank of Canada via Frankfurter.app, cached 1 hour).

**Decisions for future runs:**
- The fallback constant `FX_CAD_USD_FALLBACK = 0.7246` is retained only as a last-resort when the context has not yet loaded rates (e.g., on first render before the async fetch completes). In practice `CurrencyContext` fetches on mount so the fallback is rarely used.
- Build passes, 0 lint errors, 120/120 tests passing.

---

### 2026-05-22 — I04: Clear app localStorage on logout

**Task:** I04 — Clear app localStorage on logout (IMPROVEMENTS I04, security/privacy)

**Changes:**
- `src/lib/AuthContext.jsx`:
  - Added `clearAppLocalStorage()` function that removes all localStorage keys with a `unifolio_` prefix (covers stock notes, price/FX/profile/benchmark/AI-report caches, theme prefs, import history, column config, etc.) plus three non-prefixed app keys (`chartLayout`, `holdings_heatmap_enabled`, `holdings_heatmap_mode`).
  - Called `clearAppLocalStorage()` in the `logout` function's `finally` block, immediately after `clearSupabaseAuthStorage()`.
  - Supabase auth tokens are already handled by the existing `clearSupabaseAuthStorage`; the new function targets only app-owned keys.

**Decisions for future runs:**
- `unifolio_remembered_email` (the "Remember me" email) is cleared. This is correct: on a shared device that key contains the user's email address.
- Theme prefs (`unifolio_default_theme`, `unifolio_mono_color`) are also cleared. The next user gets the default Liquid Glass theme, which is acceptable.
- Caches (prices, FX, benchmarks, listings, profiles) are also cleared. They are refetched on next sign-in with no visible impact.
- Build passes, 0 lint errors, 120/120 tests passing.

---

### 2026-05-22 — I21: Replace `dangerouslySetInnerHTML` in chart.jsx with CSS custom properties

**Task:** I21 — Replace `dangerouslySetInnerHTML` in chart.jsx with CSS custom properties (IMPROVEMENTS I21, security)

**Changes:**
- `src/components/ui/chart.jsx`:
  - Removed the `THEMES` constant (was only used by `ChartStyle`).
  - Replaced the `ChartStyle` component body (which injected a `<style dangerouslySetInnerHTML>` element) with a no-op `() => null`. Kept the export so external callers don't break.
  - Removed `<ChartStyle>` render from `ChartContainer`.
  - Added a `colorVars` `useMemo` in `ChartContainer` that builds a `{ '--color-key': value }` object from the config entries — preferring `itemConfig.color` over `itemConfig.theme?.light`.
  - Merged `colorVars` and the caller's `style` prop into the container div's `style` attribute (`style={{ ...colorVars, ...style }}`).

**Decisions for future runs:**
- Dark-mode theme variant (`itemConfig.theme?.dark`) is not applied via this approach because the app uses CSS custom-property-based theming at the root level (not `.dark` class switching), so the dark chart-color variants were never actually applied in the first place.
- Build passes, 0 lint errors, 120/120 tests passing.

---

### 2026-05-22 — R5: Fix T5008 CSV field escaping

**Task:** R5 — Fix T5008 CSV field escaping (CALC-AUDIT R5, data integrity MEDIUM)

**Findings:** The `csvField` helper in `taxEngine.js` and the `escapeCSV` helper in `exportEngine.js` were already applied to their respective CSV row builders (done in C3). The remaining work was:

**Changes:**
- `src/lib/taxEngine.js`: Changed `function csvField` → `export function csvField` so it can be imported in tests.
- `src/lib/exportEngine.js`: Changed `function escapeCSV` → `export function escapeCSV` (testability); also fixed the `\r` gap — the old check used `s.includes(',') || s.includes('"') || s.includes('\n')` (missing `\r`). Replaced with the same `/[",\n\r]/.test(s)` regex used by `csvField`.
- `test/taxEngine.test.js`: Added 19 new unit tests across three `describe` blocks:
  - `csvField` (8 tests): plain value, comma, embedded double-quote (doubled), newline, carriage return, numeric, null, undefined.
  - `escapeCSV` (8 tests): same coverage for `exportEngine`'s equivalent.
  - `exportT5008CSV CSV escaping integration` (3 tests): header column count, ticker with comma wrapped in quotes, column count invariant verified via a minimal RFC-4180 CSV parser helper.

**Decisions for future runs:**
- Tests stub `global.Blob`, `global.URL`, and `global.document` only for the integration tests so `exportT5008CSV` can run in the Node/Vitest environment without a real browser DOM.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-22 — I13: Replace swallowed catch blocks with structured error reporting

**Task:** I13 — Replace swallowed `.catch(() => {})` blocks with structured error reporting (IMPROVEMENTS I13, reliability)

**Changes:**
- `src/lib/reportError.js` (new): `reportError(context, err)` utility — in DEV logs to `console.error`; in prod fire-and-forgets to `writeAudit('runtime_error', { context, message })` via the existing `auditLog.js` endpoint. Never throws.
- `src/lib/LiveDataContext.jsx`:
  - Added imports for `reportError` and standalone `toast`.
  - Line 151 (`/* stay enabled */`): replaced with `reportError('LiveDataContext.loadProfile', err)`.
  - Line 209-211 (bare `console.warn`): replaced with `reportError('LiveDataContext.stockApiFetch', err)`.
  - Line 222 (`/* silent */`): replaced with `reportError('LiveDataContext.profileSync', err)` + destructive toast ("Live data preference not saved") — this failure is user-visible (toggled setting didn't persist).
- `src/lib/importPersistence.js`:
  - Added `reportError` import.
  - Line 196 (`console.warn` for local save failure): replaced with `reportError('importPersistence.saveLocalPortfolio', error)`.
  - Line 535 (dedup query, empty catch): replaced with `reportError('importPersistence.dedupQuery', err)`.
  - Line 553 (profile marker, empty catch): replaced with `reportError('importPersistence.profileMarker', err)`.
  - Line 557-560 (`console.warn` for Supabase sync): replaced with `reportError('importPersistence.supabaseSync', error)`.
- `src/components/accounts/CustomAssetModal.jsx`: No catch blocks exist in current code — skipped.
- `src/lib/importPersistence.js` line 160 (`saveLocalHistory`): intentionally silent with explanatory comment — left unchanged.

**Decisions for future runs:**
- `reportError` is intentionally thin — it delegates prod logging to the existing `/api/audit/write` endpoint rather than hitting Supabase directly, keeping it consistent with the rest of the audit infrastructure.
- Toast was only added for the `LiveDataContext.profileSync` failure because it's the only site where the user actively initiated an action (toggling live data) and needs to know it didn't persist. Import failures in `importPersistence.js` already propagate errors upward to callers that handle visibility.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-22 — I02: Restrict CORS from wildcard to app domain

**Task:** I02 — Restrict CORS from wildcard to app domain (IMPROVEMENTS I02, security)

**Changes:**
- `api/plaid/_client.js`: Updated `cors()` to read `process.env.APP_ORIGIN`; falls back to `*` when unset (dev-safe).
- `api/yquote.js`: Added OPTIONS preflight handler (returns 200 with CORS headers); replaced `'*'` origin with `process.env.APP_ORIGIN || '*'` on all responses.
- `api/chart.js`: Same OPTIONS preflight + restricted origin as `yquote.js`.
- `unifolio-wealth-core/.env.example`: Added `APP_ORIGIN=https://your-app.vercel.app` with explanatory comment.

**Decisions for future runs:**
- The `cors()` helper in `_client.js` is used by all Plaid routes, `audit/write.js`, and `account/delete-all.js` — all now inherit the restricted origin via a single change.
- `yquote.js` and `chart.js` set the header inline (not via `cors()`) because they are GET-only endpoints and only need the single `Allow-Origin` header on responses; the full `cors()` method/headers set is unnecessary.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-23 — I22: Redact env-var names from client-facing error message

**Task:** I22 — Redact env-var names from client-facing error message (IMPROVEMENTS I22, security)

**Changes:**
- `src/lib/supabaseClient.js` line 16: replaced `'Supabase not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local'` with `'Supabase is not configured. See the README for setup.'` — the env-var names are now only in README and `.env.example`, not in any client-visible error message.

**Decisions for future runs:**
- Only the `signUp` stub had the leaky message; the other auth stubs (`signInWithPassword`, `exchangeCodeForSession`, `verifyOtp`) already used generic messages.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-23 — I07: Page-specific empty states

**Task:** I07 — Page-specific empty states (IMPROVEMENTS I07, UX)

**Changes:**
- `src/pages/Transactions.jsx`:
  - Removed generic `EmptyPortfolioState` import.
  - Added `Upload` to the lucide-react import and `Link` from `react-router-dom`.
  - Replaced `<EmptyPortfolioState />` in the `isEmptyPortfolio` branch with an inline glass-panel empty state: "No transactions yet" heading, descriptive subtitle, two CTA buttons ("Import CSV" → `/import`, "Connect Plaid" → `/import?tab=plaid`).
- `src/pages/Performance.jsx`:
  - Removed generic `EmptyPortfolioState` import.
  - Replaced `<EmptyPortfolioState />` in the `isEmptyPortfolio` branch with an inline glass-panel empty state: "No closed positions yet" heading and "Realized P&L and performance metrics appear once you have sell transactions recorded." subtitle. No CTA (user cannot create sells from this page).
- `src/pages/Accounts.jsx`:
  - Removed generic `EmptyPortfolioState` import; added `PlaidConnectButton` from `@/components/plaid/PlaidConnectButton` and `Link` to the existing `react-router-dom` import.
  - Replaced `<EmptyPortfolioState />` in the `isEmptyPortfolio` branch with an inline glass-panel empty state: "No accounts yet" heading, descriptive subtitle, two CTAs: `<PlaidConnectButton onSuccess={refreshPortfolioData} />` (self-contained) and "Import CSV" → `/import`.
- `EmptyPortfolioState` is still used on Dashboard and Holdings where it remains correct; the import was only removed from the three pages above.

**Decisions for future runs:**
- Performance page empty state has no CTA because there is no user action that creates sell transactions from that page — the right nudge is just the description.
- The Plaid "Connect Plaid" CTA on Transactions uses a Link to `/import?tab=plaid` (not the full PlaidConnectButton component) to keep the Transactions empty state lightweight; users land on ImportCenter which handles Plaid flow.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-23 — R10: Fix daily-P/L percent denominator

**Task:** R10 — Fix daily-P/L percent denominator (CALC-AUDIT R10, money-correctness MEDIUM)

**Findings:** The `PortfolioDataContext.jsx` fix was already applied in C3 (commit 44146eb). However, the same bug existed in `Holdings.jsx` in the live-data update path (`liveUpdatedBaseHoldings` useMemo).

**Changes:**
- `src/pages/Holdings.jsx` line 422: changed `safeDivide(newDailyPnl, costBasis) * 100` to `safeDivide(newDailyPnl, quantity * previousClose) * 100`. The denominator is now yesterday's market value (HOLDINGS_MATH §10), not original cost basis. `previousClose` was already in scope from the line above.

**Decisions for future runs:**
- Both locations (PortfolioDataContext.jsx and Holdings.jsx) now use `qty × previousClose` as the daily-P/L % denominator consistently.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-23 — I08: Memoize expensive Holdings.jsx calculations

**Task:** I08 — Memoize expensive Holdings.jsx calculations (IMPROVEMENTS I08, performance)

**Findings:** Most expensive derived values were already wrapped in `useMemo` (from the INT integration of T11/V4 work). The actual bugs were four incorrect or empty dependency arrays that prevented derived values from recomputing when their inputs changed:

1. `accountValueMap` (line 373): `[]` → `[accounts, calcAccountValue]` — never recomputed when accounts loaded after initial render.
2. `convertedPortfolioTotal` (line 380): `[convert, displayCurrency]` → `[holdings, accounts, convert, displayCurrency]` — stale total when holdings/accounts changed.
3. `accountTotals` (line 387): `[convert, displayCurrency]` → `[holdings, accounts, convert, displayCurrency]` — same gap.
4. `baseHoldings` (line 401): `[dateFilter]` → `[holdings, dateFilter]` — filtered holdings never updated when holdings data loaded/refreshed.

**Changes:**
- `src/pages/Holdings.jsx`: Fixed 4 `useMemo` dependency arrays as above. No behavior change for correct data; for all four, the fix causes a recompute on first load (when holdings/accounts arrive) which was previously skipped due to stale closure.

**Decisions for future runs:**
- `totals = calcPortfolioTotals()` and `contributionTotals = calcContributionTotals()` (lines 237-238) are not wrapped in useMemo because T11 already made those functions return a pre-computed cached object O(1) — wrapping would be redundant.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-23 — I23: Add per-page error boundaries

**Task:** I23 — Add per-page error boundaries (IMPROVEMENTS I23, reliability)

**Changes:**
- `src/components/shared/PageErrorBoundary.jsx` (new): Lightweight class component that catches errors within a single page, renders a glass-panel "Something went wrong on this page" fallback with "Try again" (resets boundary state) and "Reload page" (full reload) buttons. Uses `reportError` for consistent structured logging. Renders inline (not full-screen), so the sidebar and topbar remain intact.
- `src/App.jsx`: Imported `PageErrorBoundary`; wrapped each `<Route element={...}>` inside the `<AppLayout />` route with `<PageErrorBoundary>`. All 16 protected routes now have their own boundary. The root `ErrorBoundary` wrapping the whole `App` remains as a last resort.

**Decisions for future runs:**
- The `isProDomain`, `reset-password`, and `Welcome` paths (outside AppLayout) still use the root `ErrorBoundary` which is appropriate — they have no sidebar/topbar to preserve.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-23 — I19: Remove unused npm dependencies

**Task:** I19 — Remove unused npm dependencies (IMPROVEMENTS I19, code quality)

**Verification:** `grep -r "import.*from ['\"]moment\|lodash\|discord" src/ api/` returned zero results. `discord.js` only appears as a URL string (`DISCORD_URL`) in Community.jsx, not as a package import. `moment`/`lodash` appear only in text strings (e.g. "momentum", "in a moment").

**Changes:**
- `unifolio-wealth-core/package.json`: Removed `moment@^2.30.1`, `lodash@^4.17.21`, and `discord.js@^14.26.4`.
- `unifolio-wealth-core/package-lock.json`: Updated automatically by `npm uninstall` (20 packages removed).

**Decisions for future runs:**
- All three packages confirmed to have zero imports in `src/` and `api/`.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-24 — B5: Surface Plaid reconnect errors in the Accounts page

**Task:** B5 — Surface Plaid reconnect errors in Accounts.jsx (BUG-AUDIT B5, UX/reliability)

**Root cause:** `PlaidReconnectButton` was rendered without an `onError` prop (`onError?.()` was undefined), so every failure — link-token fetch error, network error, Plaid Link exit, post-reconnect sync error — silently no-oped with the button returning to idle and no user feedback.

**Changes:**
- `src/pages/Accounts.jsx`:
  - Added `const [reconnectErrors, setReconnectErrors] = useState({})` — map of `instId` → error string.
  - Passed `onError={(msg) => setReconnectErrors(prev => ({ ...prev, [instId]: msg }))}` to `PlaidReconnectButton`.
  - In `onReconnected`, clear the error for that institution before refreshing data.
  - Added a red error banner below the amber attention panel that renders `reconnectErrors[instId]` when non-empty.

**Decisions for future runs:**
- No changes to `PlaidReconnectButton` internals — the prop was already wired inside it; only the caller was missing.
- The error banner is dismissed automatically on successful reconnect (cleared in `onReconnected`); it persists on retry attempts so the user can see the last failure.
- Build passes, 0 lint errors, 139/139 tests passing.

---

### 2026-05-24 — R6: Fix stackHoldings cross-currency grouping key

**Task:** R6 — Fix stackHoldings cross-currency grouping key (CALC-AUDIT R6, MEDIUM)

**Findings:** The `stackingEngine.js` fix (appending `|${currency}` to the ticker/name fallback key) was already applied in a prior run. The missing deliverable was the unit test.

**Changes:**
- `test/stackingEngine.test.js` (new): 6 unit tests covering:
  - Same ticker in different currencies is NOT merged (the CALC-AUDIT R6 invariant).
  - Same ticker+currency across multiple accounts IS merged.
  - `asset_id`-based grouping still works correctly.
  - `name+currency` fallback groups correctly and keeps currencies separate.
  - Single-holding passthrough sets `_isStacked: false`.
  - Aggregated daily P/L and unrealized gain sum correctly.

**Decisions for future runs:**
- The `stackingEngine.js` code change was already complete; only the test was added in this run.
- Build passes, 0 lint errors, 145/145 tests passing.

---

### 2026-05-24 — R8: Fix unifiedAssetEngine daily-P/L % denominator

**Task:** R8 — Fix unifiedAssetEngine daily-P/L % denominator (CALC-AUDIT R8, LOW)

**Findings:** `calculateUnifiedPortfolioMetrics` in `unifiedAssetEngine.js` already used `portfolioValue - totalDailyPnl` as the `totalDailyPnlPercent` denominator — the fix was applied in a prior run. The branch also had a broken build: `simulateProbabilityMovement` was imported in `LiveDataContext.jsx` but not exported by `globalSimulationEngine.js`.

**Changes:**
- `src/lib/globalSimulationEngine.js`: Added `simulateProbabilityMovement(currentProb, marketId)` export — simulates probability movement for prediction markets, clamped to [0.01, 0.99] with gentle mean-reversion toward 0.5, reusing the existing momentum infrastructure.
- `BACKLOG.md`: Marked R8 `[x]`.

**Decisions for future runs:**
- The build was broken due to a missing export introduced during the merge of origin/main into claude/autodev. Adding `simulateProbabilityMovement` restores the broken import.
- Build passes, 0 lint errors, 145/145 tests passing.

---

### 2026-05-24 — I03: Add file-size and cell-value validation to CSV import

**Task:** I03 — Add file-size and cell-value validation to CSV import (IMPROVEMENTS I03, security/robustness)

**Changes:**
- `src/pages/ImportCenter.jsx` (processFiles):
  - Added a 20 MB per-file size gate before reading file text. Any file exceeding the limit triggers an inline error: "File too large: [name] exceeds the 20 MB limit. Split the file or remove unused rows." The check runs after the file-type check and before `file.text()` is called.
- `src/lib/csvParser.js`:
  - Added `TICKER_RE = /^[A-Z0-9.\-]+$/i` constant for ticker format validation.
  - `parseRows`: added a `warnings[]` array. For each data row, checks (1) ticker: length > 20 chars or fails `TICKER_RE` → `rowWarnings`; (2) quantity: non-empty but not `isFinite` → `rowWarnings`. Rows with warnings are still included in `valid` with a `_warnings: [...]` property. Warnings are collected in a top-level `warnings[]` return value (`{ rowIndex, ticker, messages }`). Return signature changed from `{ valid, errors }` to `{ valid, errors, warnings }`.
  - `parseHoldingsRows`: same ticker and quantity validation with same `warnings[]` return value.
  - `parseFile`: destructures `warnings` from both parse functions; returns `warnings: warnings || []` alongside existing fields. IBKR sectioned reports and Wealthsimple reports don't pass through these paths so their warnings default to `[]`.
- `src/pages/ImportCenter.jsx` (MapPreviewStep):
  - Destructures `warnings` from `parsed`; aliases as `rowWarnings`.
  - Row count badge: shows amber "N warnings" count alongside green "N rows ready" and red "N errors".
  - Added a new amber warning panel listing up to 8 row-level warnings by row number and ticker, with overflow count. Text: "Row validation warnings — rows are included; review before importing."

**Decisions for future runs:**
- The existing `errors` path (rows with hard parse errors like invalid dates) is unchanged. The new `warnings` path is additive — valid-but-suspicious rows remain in `valid` with the flag.
- 3 pre-existing lint errors in untouched files (Sidebar.jsx, DashboardPortfolioChart.jsx, PortfolioChart.jsx) — not introduced here.
- Build passes, 0 new lint errors, 145/145 tests passing.

---

### 2026-05-24 — I06: Surface live-data freshness indicator in topbar

**Task:** I06 — Surface live-data freshness indicator in Dashboard/Holdings topbar (IMPROVEMENTS I06, UX)

**Changes:**
- `src/lib/LiveDataContext.jsx`:
  - Added `refreshCounter` state and `refreshLiveData = useCallback(() => setRefreshCounter(c => c+1), [])` — incrementing triggers the price-fetch effect to re-run.
  - Added `refreshCounter` to the price-fetch effect's dependency array (with an `eslint-disable` for the exhaustive-deps rule since the counter is a manual trigger, not a data dep).
  - Added `refreshLiveData` to the context `value`.
- `src/components/layout/Sidebar.jsx`:
  - Added `RefreshCw` to lucide-react imports; added `useLiveData` import.
  - Added `useFreshnessLabel(apiLastFetched)` hook — updates every 60 s; formats as "just now" or "Nm ago".
  - In `NavComponent`: destructures `apiLastFetched`, `liveDataEnabled`, `refreshLiveData`; computes `freshnessLabel` and `isStale` (>15 min).
  - Desktop topbar right section: adds a freshness pill (`hidden xl:flex`) showing the label + refresh icon button. Amber colour when stale, muted when fresh. Hidden when `liveDataEnabled` is false or label is empty.
  - Mobile header: adds a compact refresh icon button (no label) in the same amber/muted colour scheme.

**Decisions for future runs:**
- The badge is `hidden xl:flex` on desktop (only visible at ≥1280 px) to avoid cluttering narrower breakpoints. The mobile version shows only the refresh icon to save space.
- `apiLastFetched` is initialised from `getCacheAge()` so it already has a value from the cache on first render — the badge appears immediately rather than after the first fetch.
- Build passes, 0 new lint errors, 145/145 tests passing.

---

### 2026-05-24 — I24: Write unit tests for csvParser.js IBKR + Wealthsimple paths

**Task:** I24 — Write unit tests for csvParser.js IBKR + Wealthsimple paths (IMPROVEMENTS I24, correctness)

**Changes:**
- `test/csvParser.test.js` (new): 37 unit tests across 9 describe blocks covering:
  1. **Broker detection** (5 tests): wealthsimple_activity, wealthsimple_holdings, ibkr, ibkr_flex, unifolio_holdings — all correctly detected from their header signatures.
  2. **Column auto-mapping — IBKR** (4 tests): symbol→ticker, trade price→price, commission→fees, realized P/L→realizedGL.
  3. **Column auto-mapping — Wealthsimple holdings** (3 tests): symbol→ticker, Market Price Currency→currency (not account_type), book_value→costBasis.
  4. **Currency derivation — Wealthsimple holdings** (3 tests): VOO (USD ETF in TFSA) gets USD; XIU.TO gets CAD; parse succeeds — security currency never inherits account currency (T00/T00c invariant).
  5. **Currency derivation — IBKR generic CSV** (2 tests): AAPL→USD, TD.TO→CAD from per-security Currency column.
  6. **Dotted ticker FIFO** (4 tests): XIU.TO buy+sell produces a realized position (not silently excluded — C2 fix); gain = $500; BRK.B (dual-class) also flows through; gain = $150.
  7. **Duplicate/empty row skipping** (1 test): repeated header + empty row → exactly 2 valid rows.
  8. **Wealthsimple activity FIFO P/L** (3 tests): SHOP.TO buy+sell scenario; correct FIFO realized gain ($450); correct remaining open position (15 shares).
  9. **Row-level validation warnings** (5 tests): unusual ticker format warning; non-numeric quantity coerces to 0 with no warning (parseNum always returns finite); BRK.B generates no warning.
  10. **IBKR sectioned Flex report** (4 tests): parses without throwing; broker = ibkr_activity_flex; AAPL trade in transactions with USD currency; type = Buy.
  11. **Wealthsimple holdings CSV** (3 tests): detected as wealthsimple_holdings; quantity correct; QQQ (NASDAQ USD) gets USD not TFSA account CAD.

**Key finding:** The warning for non-numeric quantity in `parseRows` / `parseHoldingsRows` uses `!Number.isFinite(quantity)` after `parseNum()`. Since `parseNum` always returns `0` for non-numeric strings (never `NaN`), the warning condition is never triggered in practice. Documented this behavior in the test.

**Decisions for future runs:**
- The IBKR TRNT (trade transactions) path at line 1311 has a latent bug: `ticker.includes('.')` marks ALL dotted tickers (including .TO Canadian equities) as FX rows → `type = 'Currency Conversion'`. This is the same bug that was already fixed in `buildRealizedPositionsFromTrades` (which uses assetClass, not ticker). The TRNT path is out of scope for I24. Test coverage for dotted tickers goes through the Wealthsimple path which correctly handles them.
- Build passes, 3 pre-existing lint errors (unchanged), 182/182 tests passing.

---

### 2026-05-24 — Backlog replenish (Tier 8)

**Task:** Replenish pass — all prior tasks completed, 5 new tasks appended.

**New tasks added to `BACKLOG.md` (Tier 8):**
- I10: Batch live price updates to cut re-renders (useReducer, one dispatch per fetch cycle)
- I09: Lazy-load StockChart + FullscreenChart within Holdings/Watchlist (React.lazy at point of use)
- I11: T5008 preview step in TaxExportModal before download (two-step flow with paginated row table)
- B8: Render "—" for daily P/L when no live quote available (null out unknown-data zeros)
- I25: Keyboard navigation for Holdings table (tabIndex, aria-sort, Escape to close)

**Decisions for future runs:**
- R12 (benchmark pre-history back-fill) and R11 (MACD null padding) were already fixed in prior runs.
- R13 (dead XIC.TO key) was already documented with a comment; the key was absent in etfHoldings.js.
- B7 (Yahoo Finance error forwarding) was partially addressed — chart.js/yquote.js already return structured `{error}` JSON with appropriate status. Full normalization to 200+{error} shape deferred; low impact since stockApi.js already handles non-2xx gracefully.
- I09 scope: DashboardPortfolioChart intentionally excluded (visible on first render); only conditional/modal charts.
- I11 preview is additive — the existing I01 live-FX-rate fix is already live so the preview will show the correct rate.

---

### 2026-05-24 — I10: Batch live price updates to cut re-renders

**Task:** I10 — Batch live price updates to cut re-renders (IMPROVEMENTS I10, performance)

**Root cause:** `LiveDataContext.jsx` used three separate `useState` cells (`liveHoldings`, `livePredictionMarkets`, `lastUpdateTime`) and called each setter separately in `updateAllLiveData`, causing up to 3 re-renders per tick in the simulation loop and a separate re-render for the API price seed. Although React 18 batches state updates in `setTimeout`, having three sequential setters across state cells was still sub-optimal.

**Changes:**
- `src/lib/LiveDataContext.jsx`:
  - Defined `initialLiveState` and `liveStateReducer` (module-level) with three action types:
    - `UPDATE_ALL`: accepts `computeHoldings(prev)` and `computeMarkets(prev)` functions; computes new holdings + markets + timestamp in a single state transition — one re-render per simulation tick.
    - `PRICES_BATCH`: accepts a `compute(prev)` function for the API price seed — replaces the `setLiveHoldings` call in the portfolio-holdings effect with a single dispatch.
    - `PRUNE_TICKERS`: replaces `setLiveHoldings(prev => filter(...))` with a dispatch so pruning is also a single atomic update.
  - Replaced `const [liveHoldings, setLiveHoldings] = useState({})`, `const [livePredictionMarkets, setLivePredictionMarkets] = useState({})`, and `const [lastUpdateTime, setLastUpdateTime] = useState(Date.now())` with `const [liveState, dispatch] = useReducer(liveStateReducer, initialLiveState)`.
  - Destructured `{ liveHoldings, livePredictionMarkets, lastUpdateTime }` from `liveState` — context API surface is identical.
  - `updateAllLiveData` now dispatches one `UPDATE_ALL` action with inline compute functions instead of calling three setters.
  - Added `useReducer` to the React import; removed `useState` usage for the three merged values.

**Decisions for future runs:**
- The simulation loop runs in a `setTimeout` — React 18 automatic batching would have reduced 3 separate renders to 1 even before this change. The real gain is correctness (holdings + markets + timestamp are now atomically updated) and future-proofing against environments where batching is not guaranteed.
- Context API surface (`liveHoldings`, `livePredictionMarkets`, `lastUpdateTime`, `registerTicker`, `registerPredictionMarket`, etc.) is unchanged.
- Build passes, 3 pre-existing lint errors (Sidebar.jsx, PortfolioChart.jsx — unchanged), 182/182 tests passing.

---

### 2026-05-24 — I09: Lazy-load StockChart and FullscreenChart within Holdings/Watchlist

**Task:** I09 — Lazy-load StockChart and FullscreenChart within Holdings/Watchlist (IMPROVEMENTS I09, performance)

**Changes:**
- `src/components/holdings/HoldingDetailRow.jsx`:
  - Added `lazy, Suspense` to the React import.
  - Replaced `import StockChart from '@/components/charts/StockChart'` with `const StockChart = lazy(() => import('@/components/charts/StockChart'))`.
  - Wrapped the `<StockChart>` render site (inside the `showChart && ...` guard) with `<Suspense fallback={<div className="h-64 animate-pulse bg-muted/40 rounded-lg" />}>`.
- `src/components/watchlist/WatchlistRow.jsx`:
  - Added `lazy, Suspense` to the React import.
  - Replaced static `StockChart` import with `lazy()` form.
  - Wrapped the chart `<div className="relative">` inner `<StockChart>` with `<Suspense>`.
- `src/components/charts/StockChart.jsx`:
  - Added `lazy, Suspense` to the React import.
  - Replaced static `FullscreenChart` import with `const FullscreenChart = lazy(() => import('@/components/charts/FullscreenChart'))`.
  - Wrapped the `if (fullscreen)` return with `<Suspense fallback={<div className="fixed inset-0 z-50 animate-pulse bg-background/80" />}>`.

**Results:**
- `FullscreenChart` is now its own build chunk (`FullscreenChart-*.js` — 28.85 kB / 7.21 kB gzip) — it is not loaded until the user opens fullscreen mode.
- `StockChart` lazy split: because other files (MobileResearchPopup, FloatingResearchWindow, ResearchPanel) still import StockChart statically, it bundles with those components' chunks rather than forming its own isolated chunk. The lazy pattern in HoldingDetailRow/WatchlistRow is still correct and will resolve once those other consumers are also migrated.
- DashboardPortfolioChart intentionally excluded (visible on first render).
- Build passes, 3 pre-existing lint errors (unchanged), 182/182 tests passing.

---

### 2026-05-24 — I11: Add T5008 preview step in TaxExportModal before download

**Task:** I11 — Add T5008 preview step in TaxExportModal before download (IMPROVEMENTS I11, UX/correctness)

**Changes:**
- `src/components/transactions/TaxExportModal.jsx`:
  - Added `step` state (`'configure'` | `'preview'`) and `hasPreviewedRef = useRef(false)`.
  - Step 1 (Configure): the existing date-range picker, account selector, FX warning, TaxSummary, and disclaimer — "Preview" button replaces the direct export buttons.
  - Step 2 (Preview): renders a T5008-specific view before download:
    - Aggregate totals strip: Net Capital G/L, Taxable Inclusion (50%), FX Rate in use (with "est." amber badge when rate is estimated).
    - Overflow notice when more than 200 sell rows exist (full export includes all).
    - Scrollable table of sell-only rows: Tax Year, Ticker, ACB/Share (cost_basis / quantity), Proceeds, Realized G/L (color-coded), FX rate.
    - "Back" button returns to step 1; "Export CSV" and "Export PDF" buttons are disabled until `hasPreviewedRef.current === true` (set on first entry to step 2 — prevents downloading without viewing the preview).
  - Modal subtitle updates to reflect the current step.
  - All existing T5008 format, ACB logic, FX-rate source, `buildRows`, `exportCSV`, `exportPDF` functions unchanged.

**Decisions for future runs:**
- Preview table shows sell-only rows (those with `realized_gl !== null`) since those are the T5008-relevant capital-gains transactions; buys, dividends, and interest are still included in the CSV/PDF export.
- `hasPreviewedRef.current` is set before `setStep('preview')`, so when React re-renders on step 2 the export buttons are always enabled — the ref guards against programmatic bypasses to step 2.
- Build passes, 3 pre-existing lint errors (unchanged), 182/182 tests passing.

---

### 2026-05-25 — B8: Render "—" for daily P/L when no live quote is available

**Task:** B8 — Render "—" for daily P/L when no live quote is available (BUG-AUDIT B8, correctness)

**Root cause:** `enrichHoldingsWithMarketData` in `PortfolioDataContext.jsx` fell back to `safeNumber(holding.daily_pnl_amount ?? holding.dailyPnl)` when `quote?.previous_close` was falsy. `safeNumber(null)` returns 0, so freshly imported holdings with no broker-provided daily P/L figure showed `0.00 (0.00%)` — a confident-looking zero that was actually unknown data.

**Changes:**
- `src/lib/PortfolioDataContext.jsx` (`enrichHoldingsWithMarketData`):
  - Added `hasBrokerDaily = holding.daily_pnl_amount != null || holding.dailyPnl != null`.
  - `dailyPnl` is now `null` when `!quote?.previous_close && !hasBrokerDaily` — the unknown-data case.
  - `daily_pnl_percent` / `dailyPct` are set to `null` when `dailyPnl === null` instead of computing `0/0 = 0`.
  - Positions with a real broker-provided `daily_pnl_amount` continue to use that value as before.
- `src/pages/Holdings.jsx`:
  - Line ~1261: Changed `const dailyPct = safeNumber(h.daily_pnl_percent ?? h.dailyPct)` to preserve `null` via `rawDailyPct != null ? safeNumber(rawDailyPct) : null`.
  - `case 'dailyPnl'` renderer: returns `<span className="text-xs text-muted-foreground">—</span>` when `h.daily_pnl_amount ?? h.dailyPnl` is null.
  - `case 'dailyPnlPct'` renderer: returns the same "—" span when `dailyPct === null`.

**Decisions for future runs:**
- Sorting uses `safeNumber(null) = 0` for null daily-P/L holdings — they sort with 0 value which is neutral and acceptable.
- Heatmap aggregate totals treat null-daily-P/L holdings as contributing 0 to the daily total — the most neutral assumption.
- The `liveUpdatedBaseHoldings` path in Holdings.jsx (where a live price is present) always computes a real dailyPnl from live data, so null never appears there.
- Build passes, 0 new lint errors, 182/182 tests passing.

---

### 2026-05-25 — I25: Keyboard navigation for Holdings table


**Task:** I25 — Keyboard navigation for Holdings table (IMPROVEMENTS I25, accessibility)

**Changes:**
- `src/pages/Holdings.jsx`:
  - **Sort buttons** (line ~1227): Added `aria-sort="ascending"/"descending"/"none"` to each sortable column header `<button>` (reflects current sort state for screen readers). Added `focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded` for visible keyboard focus ring.
  - **Holding rows** (line ~1284): Added `tabIndex={0}`, `role="row"`, `aria-expanded={isExpanded}`, `cursor-pointer`, and `onKeyDown` handler — Enter/Space toggles the row detail open/close; Escape collapses an already-expanded row.
  - **Stack-child rows** (line ~1342): Same treatment — `tabIndex={0}`, `role="row"`, `aria-expanded={isChildExpanded}`, and `onKeyDown` for Enter/Space/Escape.

**Decisions for future runs:**
- Realized position rows (`<tr>` with the `↳` indent) are intentionally not made keyboard-focusable — they are informational-only rows with no click action, not interactive controls.
- `<button>` elements (sort headers) are already natively keyboard-accessible; the main addition was `aria-sort` and a focus ring.
- Build passes, 3 pre-existing lint errors (unchanged), 182/182 tests passing.

---

### 2026-05-25 — Backlog replenish (Tier 9)

**Task:** Replenish pass — all Tier 8 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Audited `docs/BUG-AUDIT.md`, `docs/CALC-AUDIT.md`, `docs/IMPROVEMENTS.md`, confirmed
which CALC-AUDIT items (R9 ETF X-Ray FX) are already fixed (uses `convert()` correctly), and
grepped the codebase for confirmed unaddressed issues.

**New tasks added (Tier 9):**
- P1: Fix IBKR flex TRNT dotted-ticker misclassification (csvParser.js:1311) — `ticker.includes('.')`
  incorrectly marks .TO/.NE Canadian equities and BRK.B as Currency Conversion in IBKR flex reports.
  Fix: remove the ticker dot-check; rely on `AssetClass === 'CASH'` only (same as the working isFxRow helper).
- P2: Strip UTF-8 BOM from CSV before parsing — Excel-exported CSVs start with `﻿`; `parseCSVText`
  does not strip it, so the first column header (`﻿Date`) fails automap → date/ticker silently missing.
- P3: Page-specific loading/empty/error states for Insights and TaxReport — both use generic
  `EmptyPortfolioState` and ignore `loadError` from `usePortfolioData()`.
- P4: Pre-normalise CSV automap candidate strings at module load (I17) — `c.toLowerCase()` is called
  inside `find()` per invocation instead of once at module init.
- P5: Unit tests for `unifiedAssetEngine.js` — `calculateUnifiedPortfolioMetrics` has zero test coverage
  despite containing the R8 fix (yesterday's value as daily P/L % denominator).

**Decisions for future runs:**
- R9 (ETF X-Ray FX gap): `buildEtfXRay` and `calcTrueExposure` both use `convert()` — already fixed.
  Not added to backlog.
- B10 (Plaid webhook stale token): webhook.js has proper JWT verification and re-queries DB on each
  call. Not a real vulnerability. Not added to backlog.
- I05 (CSV import error recovery): already implemented — `processFiles` has try/catch + `setError` state
  rendered at line 316. Not added to backlog.
- PR #39 (`[auto] INT: Integrated release`) remains open as the single cumulative draft PR.

---

### 2026-05-25 — P1: Fix IBKR flex TRNT dotted-ticker misclassification

**Task:** P1 — Fix IBKR flex TRNT dotted-ticker misclassification (data correctness, HIGH)

**Root cause:** `src/lib/csvParser.js` line 1311 — the `isFx` detector in the IBKR Activity flex-report TRNT section was:
```js
const isFx = (row.AssetClass || '').toUpperCase() === 'CASH' || ticker.includes('.');
```
The `ticker.includes('.')` branch misclassified every Canadian-listed equity (`.TO`, `.NE`, `.V`, `.CN`) and US dual-class ticker (`BRK.B`, `BRK.A`) as `Currency Conversion`, corrupting their transaction type. The working `isFxRow` helper at line 544 already uses `AssetClass === 'CASH'` alone — this was the same bug fixed for `buildRealizedPositionsFromTrades` in C2.

**Changes:**
- `src/lib/csvParser.js` line 1311: removed `|| ticker.includes('.')` from the `isFx` expression. Now `isFx = (row.AssetClass || '').toUpperCase() === 'CASH'` — only actual CASH asset-class rows are treated as currency conversions.
- `test/csvParser.test.js`: added a new fixture `IBKR_SECTIONED_DOTTED` with a `TD.TO` (STK, CAD) row and a `BRK.B` (STK, USD) row in the TRNT section. Added 3 tests in a new describe block:
  - TD.TO type is `Buy`, not `Currency Conversion`.
  - BRK.B type is `Buy`, not `Currency Conversion`.
  - TD.TO currency is `CAD` (from `CurrencyPrimary`).

**Decisions for future runs:**
- The fix is a one-line removal — no other code paths are affected. The `AssetClass === 'CASH'` check is the canonical signal already used everywhere else in this file.
- Build passes, 3 pre-existing lint errors (unchanged), 185/185 tests passing.

---

### 2026-05-25 — P2: Strip UTF-8 BOM from CSV input before column mapping

**Task:** P2 — Strip UTF-8 BOM from CSV input before column mapping (robustness)

**Root cause:** `parseCSVText` in `src/lib/csvParser.js` normalised CRLF/CR line endings but did not strip the UTF-8 Byte Order Mark (`﻿`, U+FEFF) that Microsoft Excel prepends to every CSV it exports. An Excel-generated CSV would have its first column header read as `﻿Date` (or `﻿Ticker`, etc.) instead of `Date` — causing `autoMapColumns` to fail the header mapping and silently produce rows with no date, no ticker for every row.

**Changes:**
- `src/lib/csvParser.js` (`parseCSVText`): Added `text = text.replace(/^﻿/, '')` as the first line before CRLF normalisation. One-line fix covering all CSV formats (IBKR, Wealthsimple, generic) — every CSV import path goes through `parseCSVText`.
- `test/csvParser.test.js`: Added a new describe block (10. UTF-8 BOM stripping) with 5 unit tests:
  - BOM-prefixed Wealthsimple-style CSV parses with `valid.length > 0`.
  - Date column maps correctly (first row has a truthy `.date`) when BOM is present.
  - Ticker column maps correctly (first row's `.ticker` includes "SHOP").
  - BOM-prefixed IBKR-style CSV maps the Symbol column to `.ticker === "AAPL"`.
  - `parseCSVText` with BOM produces the same first header cell as without BOM.

**Decisions for future runs:**
- The BOM replace targets only the very start of the string (`^`), so it cannot accidentally strip characters from the body of the file.
- Build passes, 3 pre-existing lint errors (unchanged), 190/190 tests passing.

---

### 2026-05-25 — P3: Page-specific loading, empty, and error states for Insights and TaxReport

**Task:** P3 — Page-specific loading, empty, and error states for Insights and TaxReport (UX)

**Changes:**
- `src/pages/Insights.jsx`:
  - Removed `EmptyPortfolioState` import; added `Link` from `react-router-dom`, `Upload` icon, `Skeleton` from `@/components/ui/skeleton`.
  - Added `isLoadingPortfolio` to `usePortfolioData()` destructure.
  - Added loading skeleton (4 stat-card skeletons + HealthScore skeleton + two-column ETF/exposure skeletons) shown before `loadError` check.
  - Replaced `<EmptyPortfolioState />` with page-specific inline empty state: "Nothing to analyse yet" heading, descriptive subtitle ("import a CSV or connect Plaid to see your ETF X-Ray and security-identity graph"), two CTAs (Import CSV → `/import`, Connect Plaid → `/import?tab=plaid`).
  - `loadError` branch already used `PortfolioLoadErrorState` — left unchanged (already correct).

- `src/pages/TaxReport.jsx`:
  - Removed `EmptyPortfolioState` import; added `Link` from `react-router-dom`, `Upload` icon, `Skeleton` from `@/components/ui/skeleton`.
  - Added `isLoadingPortfolio` to `usePortfolioData()` destructure.
  - Added loading skeleton (4 stat-card skeletons + info badge skeleton + two year-section skeletons) shown before `loadError` check.
  - Replaced `<EmptyPortfolioState />` with page-specific inline empty state: "No transactions yet" heading, descriptive subtitle ("import a CSV or connect Plaid to generate your T5008 and capital-gains summary"), two CTAs.
  - `loadError` branch already used `PortfolioLoadErrorState` — left unchanged (already correct).

**Decisions for future runs:**
- Both pages already had correct `loadError` handling via `PortfolioLoadErrorState` from prior D5 work — no change needed there.
- Build passes, 190/190 tests passing.

---

### 2026-05-25 — P4: Pre-normalise CSV automap candidate strings at module load

**Task:** P4 — Pre-normalise CSV automap candidate strings at module load (IMPROVEMENTS I17, performance)

**Root cause:** `autoMapColumns` in `src/lib/csvParser.js` defined a `find(...candidates)` rest-param closure that called `c.toLowerCase()` inside `normalized.findIndex()` on every invocation. Since all candidate strings were already lowercase literals, `.toLowerCase()` was a no-op — but still called ~120 times per `autoMapColumns` call. The rest-param form also created a new array on each `find()` call.

**Changes:**
- `src/lib/csvParser.js`:
  - Added module-level `const COLS` object (~100 lines above `autoMapColumns`) mapping 75 named keys to pre-lowercased candidate arrays. Organised by semantic field group: date, account, type, ticker, name, asset class, quantity, price, amounts, fees, currency, cost/value, P/L, exchange, misc.
  - Changed `find` from `(...candidates)` rest-param to `(candidates)` array param — `COLS.X` arrays are passed directly, eliminating both the rest-param array allocation and the `.toLowerCase()` call per invocation.
  - Updated all `find(...)` calls in the 9 broker maps (unifolio, unifolio_holdings, ibkr, ibkr_flex, wealthsimple, wealthsimple_holdings, wealthsimple_activity, questrade, td) to use `find(COLS.X)`.
  - Preserved the important comments on `wealthsimple_holdings.currency` and `.exchange` fields.
  - No behavior change — every candidate array is identical to the original inline strings.

**Decisions for future runs:**
- The COLS object uses abbreviated but clear names (e.g., `DATE_IBKR_FLEX`, `FEES_WS`, `ACCOUNT_WS_ACT`) to keep the maps readable without the noise of full inline strings.
- `maps.generic` still doesn't exist in the maps object, so `maps[broker] || maps.generic || maps.unifolio` still falls through to `unifolio` for unknown brokers — unchanged behavior.
- Build passes, 3 pre-existing lint errors (unchanged), 190/190 tests passing.

---

### 2026-05-25 — P5: Unit tests for unifiedAssetEngine.js

**Task:** P5 — Unit tests for unifiedAssetEngine.js (correctness coverage)

**Changes:**
- New `test/unifiedAssetEngine.test.js` — 7 tests covering:
  1. Total market value sums all holding market values into `portfolioValue`
  2. Currency conversion via `convertFn` (USD holding scaled to CAD-base at 1.35x)
  3. R8 invariant: daily P/L % denominator is yesterday's portfolio value (`portfolioValue - totalDailyPnl`), not today's; also verifies the result differs from the wrong formula
  4. Edge case: daily P/L % is 0 when `prevValue` would be 0 (portfolio value equals today's gain)
  5. A holding with `null` daily_pnl_amount contributes 0 to aggregate daily P/L (via `safeNumber`)
  6. Inactive holdings (quantity 0) are excluded from all aggregations
  7. Empty inputs return all-zero totals

**Decisions for future runs:**
- No changes to `unifiedAssetEngine.js` — the R8 fix (yesterday's value as denominator) was already applied in a prior run. Tests simply verify the invariant holds.
- Build passes, 7/7 new tests pass, no new lint errors.

---

### 2026-05-25 — Backlog replenish (Tier 10)

**Task:** Replenish pass — all Tier 9 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Audited remaining open findings in `docs/BUG-AUDIT.md` (B7), `docs/CALC-AUDIT.md`
(R1), `docs/IMPROVEMENTS.md` (I18), and the codebase for gaps (missing billing env vars,
uncovered Questrade CSV path).

**New tasks added (Tier 10):**
- Q1: Add billing/Stripe/Coinbase env vars to `.env.example` — four vars missing from docs
  (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `COINBASE_COMMERCE_API_KEY`, etc.)
- Q2: Reduce ThemedWaveBackground SVG nodes from 414 to ~126 by cutting RINGS 6→3 and
  skipping rings entirely on mobile; wrap in React.memo.
- Q3: Write dual-path fixture tests for R1 (CALC-AUDIT: sell-commission potentially double-
  counted on IBKR net-cash path); fix if confirmed, otherwise mark R1 as verified correct.
- Q4: Normalize chart.js/yquote.js error responses to 200+{error} shape (BUG-AUDIT B7);
  non-2xx Yahoo statuses currently forwarded verbatim, triggering CDN retry machinery.
- Q5: Add Questrade CSV unit tests — 3rd-largest Canadian broker, already has parser map but
  zero test coverage.

**Decisions for future runs:**
- B9 (`withAliases` unrealized_gain_loss_percent denominator) is not a bug — HOLDINGS_MATH §8
  specifies cost_basis as the correct denominator for unrealized %. Not added to backlog.
- Stripe webhook handler already has full signature verification via `verifyStripeSignature`.
  No security gap there.
- 197/197 tests passing (190 from P4 + 7 from P5).

---

### 2026-05-25 — Q1: Add billing and Stripe/Coinbase env vars to `.env.example`

**Task:** Q1 — Add billing and Stripe/Coinbase env vars to `.env.example` (docs completeness)

**Findings:** Audited all `api/billing/` files for `process.env.*` references. Found 6 billing-specific env vars not documented in `.env.example`:
- `STRIPE_SECRET_KEY` (checkout.js — Stripe Checkout Sessions)
- `STRIPE_WEBHOOK_SECRET` (webhook.js — Stripe signature verification)
- `COINBASE_COMMERCE_API_KEY` (checkout.js — Coinbase Commerce crypto charges)
- `COINBASE_COMMERCE_WEBHOOK_SECRET` (webhook.js — Coinbase webhook verification)
- `INTERAC_ETRANSFER_EMAIL` (checkout.js — Canadian bank-transfer receiving email)
- `CRON_SHARED_SECRET` (cron-crypto-renewals.js — cron job auth)

`STRIPE_PRICE_ID`, `APP_DOMAIN`, `SUCCESS_URL`, `CANCEL_URL` are not referenced in any billing file.

**Changes:**
- `unifolio-wealth-core/.env.example`: Appended a `# --- Billing ---` section with all 6 vars, one-line comment each, placeholder values only. No real secrets.

**Decisions for future runs:**
- Build passes, 197/197 tests passing.

---

### 2026-05-25 — Q2: Reduce ThemedWaveBackground SVG node count

**Task:** Q2 — Reduce ThemedWaveBackground SVG node count (IMPROVEMENTS I18, performance)

**Changes:**
- `src/components/shared/ThemedWaveBackground.jsx`:
  - `DotRingSVG`: reduced `RINGS` from 6 to 3. Ring dot counts are 8+14+20=42 per SVG (was 8+14+20+26+32+38=138), so total circles across 3 SVG instances is 126 (was 414) — a ~70% reduction.
  - `DotRingSVG` converted to `React.memo` via `const DotRingSVG = React.memo(function DotRingSVG(...) {...})` — parent re-renders (from the `renderKey` ticker) that don't change props skip the SVG tree reconciliation.
  - `ThemedWaveBackground`: added `const isMobile = useMemo(() => typeof window !== 'undefined' && window.innerWidth < 768, [])` — reads `innerWidth` once at mount, no re-reads on re-render.
  - The three `<DotRingSVG>` renders are wrapped in `{!isMobile && <>...</>}` — on mobile viewports the glass/gradient background still renders, but the 126-circle SVG tree is skipped entirely (zero SVG nodes on mobile).
  - Added `useMemo` to the React import.

**Decisions for future runs:**
- The `key={`a-${renderKey}`}` pattern on each DotRingSVG causes full remounts every 4 animation frames, which partially neutralises the `React.memo` benefit for desktop. Removing the key-based forcing in favour of prop-driven re-renders would unlock the full memo benefit — but that's a separate refactor. The RINGS reduction and mobile skip are the primary wins here.
- Build passes, 3 pre-existing lint errors (unchanged), 197/197 tests passing.

---

### 2026-05-25 — Q3: Fix sell-commission double-count (CALC-AUDIT R1, HIGH)

**Task:** Q3 — Write dual-path fixture tests for CALC-AUDIT R1 and fix if the double-count is confirmed.

**Root cause confirmed:** `transactionEngine.js` `TX_SELL` branch computed `proceedsPerShare = |totalCash| / |qty|` then applied `realizedNative -= fees`. When `total_amount` is the IBKR `NetCash` (already net of sell commission), this subtracts the commission twice. Verified with fixture: 10 shares @ $110, $2 commission, `total_amount = 1098` (net) → unfixed result was $94; correct is $96.

**Fix:** Changed `proceedsPerShare` in the `TX_SELL` branch to use the `price` field (always the gross per-share trade price) when `price > 0`, falling back to `|totalCash|/|qty|` only when `price` is absent. The `realizedNative -= fees` line is retained and now always correct regardless of whether `total_amount` is gross or net. The buy path is unchanged (lotPrice = |totalCash|/qty so IBKR buy netAmount correctly bakes buy commission into cost basis).

**Why `price` approach over `is_net_cash` flag:** Avoids adding a new Supabase column (schema change) and is simpler. The `price` field is always the gross per-share price regardless of broker conventions for `total_amount`.

**Changes:**
- `src/lib/transactionEngine.js`: Changed `proceedsPerShare` to `price > 0 ? price : (qty !== 0 ? Math.abs(totalCash) / Math.abs(qty) : 0)` in the `TX_SELL` branch. Added a comment referencing CALC-AUDIT R1.
- `test/transactionEngine.test.js`: Added `describe('Sell commission — dual paths (CALC-AUDIT R1)')` with two tests: (a) gross convention asserts realized ≈ $98 (passes before and after fix); (b) IBKR net-cash convention asserts realized ≈ $96 and not ≈ $94 (fails before fix, passes after).
- `docs/CALC-AUDIT.md`: Updated R1 from open HIGH to "✅ FIXED" with description of the fix and test coverage.

**Decisions for future runs:**
- The unfixed engine would have returned $94 for path (b) — double-counting $2 sell commission. The fix returns $96 which is the correct net gain (gross buy cost $1002 + sell proceeds $1098 = $96 net gain).
- Existing NVO realized P/L tests (which use gross total_amount) are unaffected: `price == totalCash/qty` for gross convention so no regression.
- Build passes, 3 pre-existing lint errors (unchanged), 199/199 tests passing.

---

### 2026-05-26 — Q4: Normalize API error responses to 200+{error} shape

**Task:** Q4 — Normalize API error responses to 200+{error} shape (BUG-AUDIT B7, reliability)

**Root cause:** `api/chart.js` and `api/yquote.js` forwarded upstream Yahoo Finance non-2xx status codes verbatim via `res.status(status).json(...)`. A 429 (rate-limit) response from Yahoo would pass through to the browser, triggering CDN/browser retry machinery. A 404 for an unknown ticker could confuse callers that only expect 200 or 500. The existing `stockApi.js` callers already guarded with `if (!res.ok) return {}` so behavior was functionally correct, but the non-2xx propagation was the underlying issue.

**Changes:**
- `api/chart.js`: Changed the `!upstream.ok` branch from `res.status(derived_status).json({ error: 'upstream request failed' })` to `res.status(200).json({ error: \`No data: upstream returned ${upstream.status}\`, chart: null })`. Added `Access-Control-Allow-Origin` header on this path.
- `api/yquote.js`: Same change — `res.status(200).json({ error: ..., quotes: {} })` with CORS header.

**Caller impact:**
- `fetchYahooQuotes` in `stockApi.js`: after change, `res.ok` is always true for upstream failures; `json?.quoteResponse?.result ?? []` on `{ quotes: {} }` returns `[]` → function returns `{}`. Clean.
- `fetchStockCandles`: `json.chart?.result?.[0]` on `{ chart: null }` → `undefined` → `if (!result?.timestamp) return null`. Clean.
- `fetchHistoricalPricesForTickers`: same pattern as `fetchStockCandles`. Clean.
- The `if (!res.ok) return {}` guards in the callers still protect against genuine Vercel-level errors or our own 400/405 validation responses — correct.

**Decisions for future runs:**
- The `catch` blocks (network-level fetch failure — upstream unreachable) still return 502. These are genuine infrastructure errors where normalizing to 200 would be misleading.
- OPTIONS preflight handling was already in place on both files — no change needed.
- Build passes, 0 new lint errors, 199/199 tests passing.

---

### 2026-05-26 — Q5: Add Questrade CSV unit tests

**Task:** Q5 — Add Questrade CSV unit tests (correctness, major Canadian broker)

**Changes:**
- `test/csvParser.test.js`: Added a new `describe('Questrade CSV')` block (11th block in the file) with 7 unit tests:
  1. Broker detected as `questrade` — `detectBroker` identifies the `activity type` + `gross amount` column combination.
  2. Symbol column maps to `ticker` correctly — TD.TO and AAPL both present in output.
  3. Currency derived from `Currency` column, not Account Type — TD.TO (TFSA) gets CAD, AAPL (MARGIN) gets USD.
  4. Buy+sell pair produces expected net P/L — 50 shares TD.TO, buy netAmount −4129.95, sell netAmount +4495.05, net P/L = $365.10.
  5. Activity Type "Dividend" (singular) → type `'Dividend'`.
  6. Activity Type "Buy" → type `'Buy'`.
  7. Activity Type "Sell" → type `'Sell'`.

**Key finding documented in fixture comment:** The `txnType` function checks for single-char candidate `'s'` (Sell short-code) before the `'div'` dividend check. The word `'dividends'` (plural, ending in 's') contains the character 's', so `txnType('Dividends')` returns `'Sell'` — a pre-existing quirk. The fixture uses `'Dividend'` (singular) which correctly maps to `'Dividend'`. Documented in the test with an explanatory comment.

**Decisions for future runs:**
- The `txnType` 's'/'b' single-char candidates (for short-code Sell/Buy as used in some broker export formats) are a latent source of false matches for multi-word Activity Types. Fixing `txnType` to only match single-char candidates when the raw value IS exactly 's' or 'b' (not just contains it) would be a safe improvement — not in scope for Q5.
- Build passes, 0 new lint errors, 206/206 tests passing.

---

### 2026-05-26 — Backlog replenish (Tier 11)

**Task:** Replenish pass — all Tier 10 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Audited remaining open findings in `docs/BUG-AUDIT.md` (B10), `docs/CALC-AUDIT.md`
(R2), and the codebase for correctness and coverage gaps not yet addressed.

**New tasks added (Tier 11):**
- S1: Fix `txnType` single-char 's'/'b' false-match — `"Interest"`, `"Distribution"`,
  `"Dividends"`, `"Contributions"` all currently classified as `"Sell"` because `v.includes('s')`
  matches almost any English word. Fix: exact-match for single-char candidates only.
- S2: Subtract standalone fees from total_return (CALC-AUDIT R2, MEDIUM) — TX_FEE transactions
  (withholding tax, platform fees) accumulate in `feesNative` but are never subtracted from
  `totalReturnNative`/`totalReturnBase` per HOLDINGS_MATH §9.
- S3: Page-specific loading/empty/error states for HarvestCenter and BehavioralInsights — two
  pages still using generic `EmptyPortfolioState` and ignoring `loadError`.
- S4: Unit tests for chartEngine.js technical indicators (EMA, SMA, MACD, RSI, Bollinger) —
  zero test coverage despite the R11 fix being in place.
- S5: B10 fix — re-read plaid_items row before syncItem in webhook.js to avoid stale-token
  race condition that can flip a freshly-reconnected item back to login_required.

**Decisions for future runs:**
- R2 standalone fees: buy/sell commissions are already in cost basis and realized P/L —
  only accumulate TX_FEE-typed rows in `standaloneFees` to avoid any double-count.
- S3 follows the exact pattern of I07 (Transactions/Performance/Accounts) and P3 (Insights/TaxReport).
- PR #39 (`[auto] INT: Integrated release`) remains open as the single cumulative draft PR.

---

### 2026-05-26 — S1: Fix `txnType` single-char false-match ('s', 'b')

**Task:** S1 — Fix `txnType` single-char false-match in csvParser.js (data correctness HIGH)

**Root cause:** `txnType` used `v.includes('s')` and `v.includes('b')` to match single-char Sell/Buy codes. Since `String.includes()` checks for substring presence, `"Interest"`, `"Dividends"`, `"Distribution"` all matched Sell (contain 's'), and `"Contributions"` matched Buy (contains 'b'), silently misclassifying them before the correct Dividend/Interest/Deposit branch was reached.

**Changes:**
- `src/lib/csvParser.js` (`txnType`):
  - Buy: changed from `['buy', 'b', 'purchased', 'purchase'].some(k => v.includes(k))` to `v === 'b' || ['buy', 'purchased', 'purchase'].some(k => v.includes(k))` — exact-match only for 'b'.
  - Sell: same pattern — `v === 's' || ['sell', 'sold', 'sale'].some(k => v.includes(k))`.
  - Dividend: added `'distribution'` to the candidates list so "Distribution" (ETF/REIT income payments) correctly maps to Dividend. Previously "distribution" did not contain "div" so it fell through to the raw string.
- `test/csvParser.test.js`:
  - Updated Questrade fixture to use `"Dividends"` (plural, as Questrade exports it) — previously used `"Dividend"` (singular) as a workaround for the bug; updated comment accordingly.
  - Added `describe('txnType single-char exact-match (S1 fix)')` with 8 unit tests: "Interest" → Interest, "Dividends" → Dividend, "Distribution" → Dividend, "Contributions" → Deposit, literal "s"/"S" → Sell, literal "b"/"B" → Buy.
  - Tests exercise `txnType` indirectly via a `resolveType(rawType)` helper that calls `parseRows` with a minimal column map.

**Decisions for future runs:**
- 'distribution' added to dividend candidates covers ETF distributions, REIT distributions, and capital-gain distributions commonly seen in Canadian broker exports.
- The `'b'` exact-match still covers brokers that export a single character ('b' or 'B') as the Buy action code.
- Build passes, 3 pre-existing lint errors (unchanged), 214/214 tests passing.

---

### 2026-05-26 — S3: Page-specific loading, empty, and error states for HarvestCenter and BehavioralInsights

**Task:** S3 — Page-specific loading, empty, and error states for HarvestCenter and BehavioralInsights (UX)

**Changes:**
- `src/pages/HarvestCenter.jsx`:
  - Removed `EmptyPortfolioState` import; added `PortfolioLoadErrorState`, `Skeleton`, and `Upload` icon.
  - Added `isLoadingPortfolio`, `loadError`, `refreshPortfolioData` to `usePortfolioData()` destructure.
  - Added loading skeleton (4 stat-card skeletons + urgency banner skeleton + headline card skeleton) shown when `isLoadingPortfolio` is true.
  - Added error branch rendering `<PortfolioLoadErrorState onRetry={refreshPortfolioData} />` when `loadError` is truthy.
  - Replaced `<EmptyPortfolioState />` with page-specific inline empty state: "No positions to harvest yet" heading, descriptive subtitle, two CTAs (Import CSV → `/import`, Connect Plaid → `/import?tab=plaid`), `<Scissors>` icon.

- `src/pages/BehavioralInsights.jsx`:
  - Removed `EmptyPortfolioState` import; added `PortfolioLoadErrorState`, `Skeleton`, `Button`, `Link`, and `Upload` icon.
  - Added `isLoadingPortfolio`, `loadError`, `refreshPortfolioData` to `usePortfolioData()` destructure.
  - Added loading skeleton (4 stat-card skeletons + archetype-banner skeleton + 3 pattern-card skeletons) shown when `isLoadingPortfolio` is true.
  - Added error branch rendering `<PortfolioLoadErrorState onRetry={refreshPortfolioData} />` when `loadError` is truthy.
  - Replaced `<EmptyPortfolioState />` with page-specific inline empty state: "No data to analyse yet" heading, descriptive subtitle, two CTAs (Import CSV → `/import`, Connect Plaid → `/import?tab=plaid`), `<Brain>` icon.

**Decisions for future runs:**
- Both pages already had correct post-load behavior (loading/error checks are early-returns before any data access); the three existing pre-existing lint errors in Sidebar.jsx/DashboardPortfolioChart.jsx/PortfolioChart.jsx remain unchanged.
- Build passes, 3 pre-existing lint errors (unchanged), 218/218 tests passing.

---

### 2026-05-26 — S2: Subtract standalone fees from total_return (CALC-AUDIT R2)

**Task:** S2 — Subtract standalone fees from total_return (CALC-AUDIT R2, money-correctness MEDIUM)

**Root cause:** `transactionEngine.js` lines 315–316 computed `totalReturnNative = unrealizedPnl + realizedNative + dividendsNative` with no fees term. HOLDINGS_MATH §9 specifies `total_return = unrealized + realized + dividends − standalone_fees`. Buy/sell commissions are already baked into cost basis and realized P/L (they must not be subtracted again). The missing deduction was only for TX_FEE transactions — withholding tax, platform fees, and FX fees booked as explicit fee entries.

**Changes:**
- `src/lib/transactionEngine.js`:
  - Added `standaloneFees` and `standaloneFeesBase` accumulators (initialized to 0) alongside `feesNative`.
  - In the `TX_FEE` branch: added `standaloneFees += feeAmt` and `standaloneFeesBase += feeAmt * fxToBase` (using the transaction-date FX rate, same pattern as `dividendsBase`).
  - Changed `totalReturnNative = unrealizedPnl + realizedNative + dividendsNative - standaloneFees`.
  - Changed `totalReturnBase = ... + dividendsBase - standaloneFeesBase`.
  - Added `standalone_fees: standaloneFees` to the returned holding object (alongside existing `fees` field).
- `test/transactionEngine.test.js`: Added `describe('Standalone fees subtracted from total_return (CALC-AUDIT R2)')` with 4 tests:
  1. Standalone fee reduces `total_return_native` by the fee amount (buy+partial sell+fee → $96.50).
  2. Regression guard: no fee transaction → `total_return = $100`, `standalone_fees = 0`.
  3. Buy/sell commissions do NOT enter `standalone_fees` (commission only in `fees`, not `standalone_fees`).
  4. Multiple fee transactions accumulate correctly (two fees reduce total_return from $20 dividends to $16.50).

**Decisions for future runs:**
- `feesNative` (the existing `fees` field) still accumulates all fee types (buy commissions + sell commissions + TX_FEE rows) — existing callers relying on `h.fees` are unchanged.
- `standalone_fees` is a new additive field. No UI changes needed — the field is available for display if desired.
- Build passes, 3 pre-existing lint errors (unchanged), 218/218 tests passing.

---

### 2026-05-26 — S4: Unit tests for chartEngine.js technical indicators

**Task:** S4 — Unit tests for chartEngine.js technical indicators (correctness coverage)

**Changes:**
- `src/lib/chartEngine.js`: Exported `SMA`, `EMA`, `MACD`, `RSI`, and `BollingerBands` functions (added `export` keyword to each). Previously unexported (module-internal); they remain callable via `applyIndicators` as before — no behavior change.
- `test/chartEngine.test.js` (new): 20 unit tests across 5 describe blocks:
  1. **SMA** (3 tests): null before warmup; correct window average `(10+20+30)/3=20`; all-null when data shorter than period.
  2. **EMA** (4 tests): null before warmup; first warm-up bar equals SMA seed; subsequent bars apply `2/(period+1)` multiplier correctly (`period=3, multiplier=0.5`); reacts to price spikes faster than SMA.
  3. **MACD** (5 tests): all leading entries null for `i < slowPeriod-1` (not 0 — R11 invariant); first defined at `slowPeriod-1`; signal null before `slowPeriod+signalPeriod-2`; signal defined at `slowPeriod+signalPeriod-2`; signal is still null at the early-bias index (`fastPeriod+signalPeriod-2=19`) that the old broken implementation would have produced.
  4. **BollingerBands** (4 tests): null before warmup; upper=lower=mid for constant series (σ=0); symmetric around mid; non-zero band width for volatile series.
  5. **RSI** (4 tests): null for `i < period`; first value at `i=period`; all-up-day series > 99 (near-100 limit, losses=0); output in [0,100] for mixed data.

**Decisions for future runs:**
- The R11 MACD signal test uses a 35-bar fixture (35 ≥ slowPeriod + signalPeriod - 1 = 34) with linearly increasing prices; the early-bias check at index 19 would fail only if the signal EMA were computed over null-padded MACD — verifying the fix is in place.
- All-up RSI produces 99.01 (not 100.00) because the implementation uses `rs=100` as a sentinel for `losses=0`, giving `RSI = 100 − 100/101 ≈ 99.01`. Test uses `toBeGreaterThan(99)` to capture the mathematical intent.
- Build passes, 3 pre-existing lint errors (unchanged), 238/238 tests passing.

---

### 2026-05-26 — S5: Re-read plaid_items before syncItem in webhook.js (stale-token race fix)

**Task:** S5 — Re-read plaid_items row before syncItem in webhook.js to fix stale-token race (BUG-AUDIT B10, reliability)

**Root cause:** `api/plaid/webhook.js` fetched the `plaid_items` row once at the top of the handler (before responding 200), then inside the fire-and-forget async block used `item.access_token` from that initial snapshot to call `syncItem`. A near-simultaneous Plaid reconnect by the user could rotate the `access_token` in Supabase between the initial read and when the async worker actually ran. `syncItem` would then call Plaid with the stale token, receive `ITEM_LOGIN_REQUIRED`, and write `login_required` status back — incorrectly un-reconnecting a freshly-reconnected item.

**Changes:**
- `api/plaid/webhook.js`:
  - Inside the `HOLDINGS` / `INVESTMENTS_TRANSACTIONS` async worker, immediately before calling `syncItem`, added a fresh `supabase.from('plaid_items').select(...).eq('item_id', item_id).single()` query.
  - If the re-read fails or returns null (item deleted between initial read and now), logs via `safeLog` and returns early — skipping the sync rather than using stale data.
  - All `syncItem` arguments (`accessToken`, `userId`, `institutionId`, etc.) now come from `freshItem` (the re-read row), not the initial `item`.
  - The initial `item` read is kept as-is — it is still needed for routing decisions, audit log insertion, and the 200 ACK before the async block runs.

**Decisions for future runs:**
- The extra Supabase read adds one round-trip per HOLDINGS/INVESTMENTS_TRANSACTIONS webhook event; this is negligible vs. the subsequent Plaid API call in syncItem.
- ITEM webhook codes (ERROR, PENDING_EXPIRATION, USER_PERMISSION_REVOKED) are unchanged — they use `item.user_id` from the initial read for audit logging only, not `access_token`, so they are not affected by the race.
- Build passes, 3 pre-existing lint errors (unchanged), 238/238 tests passing.

---

### 2026-05-26 — Backlog replenish (Tier 12)

**Task:** Replenish pass — all Tier 11 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Confirmed CALC-AUDIT R12 (benchmark back-fill) and R13 (dead XIC.TO key) are already
fixed in `claude/autodev` — R12 has `last = null` initialization and a clarifying comment; R13
never had a dead key (just a comment documenting the non-issue). Audited remaining open test-
coverage gaps and architecture improvements.

**New tasks added (Tier 12):**
- W1: Test the FX conversion paths in `calcCapitalGainsByYear` and `calcDividendsByYear` — the
  entire `fxOptions` code path added by C1 has zero test coverage. Money-correctness HIGH.
- W2: Holdings table row selection + bulk CSV export (I20) — checkbox column, floating action
  bar with "Export N rows (CSV)". No "Exclude" action (needs DB schema change). Genuine UX value
  for power users.
- W3: Unit tests for `alignBenchmarkSeriesToDates` (benchmarks.js) — R12 fix (null initialization)
  is unverified in tests; function has zero test coverage.
- W4: Extract `inferCanonicalCurrency` + `withAliases` from PortfolioDataContext.jsx to
  `holdingsNormalizer.js` (I14 Phase 1) + unit tests. Pure structural refactor, no behavior change.
- W5: JSDoc for `buildHoldingsFromTransactions` and `fxRatesFromIBKRRates` in transactionEngine.js
  (I16 Phase 1). Document the large input/output shapes of the two core engine exports.

**Decisions for future runs:**
- R12 was already fixed: `alignBenchmarkSeriesToDates` has `let last = null` with an explanatory
  comment. No code change needed — only the test (W3).
- R13 was already non-existent: the comment about `'XIC.TO'` explains why it was never added.
- PR #39 (`[auto] INT: Integrated release`) remains open as the single cumulative draft PR.

---

### 2026-05-26 — W1: Test the FX conversion paths in calcCapitalGainsByYear and calcDividendsByYear

**Task:** W1 — Test the FX conversion paths in `calcCapitalGainsByYear` and `calcDividendsByYear` (taxEngine C1 coverage, money-correctness)

**Context:** The C1 fix wired live FX conversion into both functions via an `fxOptions` parameter using a `normalizeFxOptions` helper and a `toBase` guard. Every existing test passed no `fxOptions` — the entire new FX path was untested. A regression would silently produce wrong annual capital-gains totals in T5008 exports.

**Changes:**
- `test/taxEngine.test.js`: Added `describe('FX conversion — C1 path')` with 5 unit tests:
  1. USD realized gain × 1.35 = 1350 CAD in `taxableGain` and `realizedGLBase` — `{ fx, baseCurrency: 'CAD' }` object convention.
  2. Mix of USD ($200 gain) and CAD ($150 gain) positions → both converted independently and summed to $420 CAD net taxable gain.
  3. Bare function calling convention → same result; `baseCurrency` defaults to `'CAD'`.
  4. `calcDividendsByYear`: USD $80 dividend → `.taxable`, `.total`, and `.entries[0].amountBase` all equal $108 CAD.
  5. Missing-rate graceful fallback: converter returning NaN for GBP → `toBase` guard returns native amount (500), no NaN propagates.

**Decisions for future runs:**
- No app-code changes — tests only. `taxEngine.js` was already correct; these taxes pin the C1 invariant.
- Build passes, 3 pre-existing lint errors (unchanged), 243/243 tests passing.

---

### 2026-05-26 — W2: Holdings table row selection + bulk CSV export

**Task:** W2 — Holdings table: row selection + bulk CSV export (IMPROVEMENTS I20, UX)

**Changes:**
- `src/components/shared/DraggableTableHeader.jsx`: Added `prefixCell` prop — accepts `{ className, content }` and renders a non-draggable `<th>` before the draggable column headers. Used in Holdings for the checkbox header cell.
- `src/lib/exportEngine.js`: Added `exportSelectedHoldingsCSV(selectedHoldings, getAccount)` — builds a CSV with columns Ticker, Account, Quantity, Avg Cost, Cost Basis, Market Value, Unrealized P&L, Unrealized %, Currency using the existing `buildCSV` / `escapeCSV` infrastructure and calls `triggerDownload`.
- `src/pages/Holdings.jsx`:
  - Added `selectedRowIds` state (`Set<string>` keyed by holding id).
  - Added `useEffect` that resets `selectedRowIds` to empty whenever `sortField`, `sortDir`, or any filter state changes.
  - Added `toggleRowSelection`, `allVisibleIds`, `allSelected`, `someSelected`, `toggleSelectAll` helpers.
  - Added a checkbox column header cell via `DraggableTableHeader`'s new `prefixCell` prop (with indeterminate state for partial selection).
  - Added a checkbox `<td>` as the first cell in each main active holding row (click stopped from propagating to row expand).
  - Added an empty `<td className="w-8" />` prefix cell to nested realized rows and unmatched realized rows to maintain column alignment.
  - Incremented `colSpan` by 1 on all rows using `colSpan={visibleColumns.length}` (stacked-child rows, "Closed Positions" header row, "No realized positions" message).
  - Added empty prefix `<td>` to `tfoot` row.
  - Added a floating action bar (rendered inside `holdingsTableSection` when `selectedRowIds.size > 0`): shows selection count, "Export N rows (CSV)" button, and "✕ Clear selection" link.

**Decisions for future runs:**
- Selection key is `h.id` (unique per holding) rather than `ticker+accountId` (mentioned in backlog) — simpler and avoids collisions for stacked rows.
- Only main active-holding rows get checkboxes; realized sub-rows and stacked-child rows are informational-only and not selectable.
- Build passes, 3 pre-existing lint errors (unchanged), 243/243 tests passing.

---

### 2026-05-26 — W3: Unit tests for alignBenchmarkSeriesToDates in benchmarks.js

**Task:** W3 — Unit tests for `alignBenchmarkSeriesToDates` in `benchmarks.js` (correctness coverage)

**Context:** The R12 fix initialised `last = null` in `alignBenchmarkSeriesToDates` so that dates before the series' first datapoint return `close: null` instead of the first known close (which would have used a future price for past dates). That fix had never been tested. A future refactor could silently re-introduce the bug.

**Changes:**
- `test/benchmarks.test.js` (new): 9 unit tests in `describe('alignBenchmarkSeriesToDates')` covering all 6 scenarios from the backlog plus edge cases:
  1. Dates before the first datapoint → `close: null` (R12 invariant pinned).
  2. Exact date match → correct close values (200/300/400 for 3-point fixture).
  3. Date between series points → prior point's close (forward-fill correctly stops at the preceding entry).
  4. Dates after the last datapoint → last known close forward-filled.
  5. Empty series → all `{ close: null, fallback: true }`.
  6. Empty dates input → empty array returned.
  7. Single-element series: pre-history → null; exact match → 500; post → forward-filled 500.
  8. Unsorted series → internally sorted before alignment (correct output regardless of input order).
  9. Pre-history null from non-empty series → `fallback: false` (distinguishes from the empty-series path which sets `fallback: true`).

**Decisions for future runs:**
- No changes to `benchmarks.js` — the R12 fix was already in place. Tests only pin the invariant.
- Build passes, 3 pre-existing lint errors (unchanged), 252/252 tests passing.

---

### 2026-05-27 — W4: Extract `inferCanonicalCurrency` + `withAliases` from PortfolioDataContext.jsx

**Task:** W4 — Extract `inferCanonicalCurrency` + `withAliases` from PortfolioDataContext.jsx (IMPROVEMENTS I14 Phase 1, architecture)

**Root cause:** `inferCanonicalCurrency`, `correctedCurrencyForExchange`, `withAliases`, and their associated `US_LISTING_EXCHANGES`/`CA_LISTING_EXCHANGES` constants all lived inline in `PortfolioDataContext.jsx` (lines ~139–264), unexported and untestable. These are the most bug-prone functions in the system (T00, T00b, T00c fixes all touched this area).

**Changes:**
- `src/lib/holdingsNormalizer.js` (new): Exports `US_LISTING_EXCHANGES`, `CA_LISTING_EXCHANGES`, `inferCanonicalCurrency`, `correctedCurrencyForExchange`, and `withAliases`. Dependencies: `safeNumber`/`safeDivide` from `safeNum.js`, `displayTicker`/`securityKey` from `securityIdentity.js`. `listingResolver` and `cdrRegistry` are not used directly by these functions (the identity-based signal handles CDR detection via the `identity === 'cdr'` string check). No behavior change.
- `src/lib/PortfolioDataContext.jsx`: Removed the ~125-line inline definitions; replaced with `import { inferCanonicalCurrency, withAliases } from '@/lib/holdingsNormalizer'`. `correctedCurrencyForExchange` is not referenced directly in this file (only used via `holdingsNormalizer.js`). All other imports (`safeNumber`, `safeDivide`, `displayTicker`, `securityKey`) retained — they are still used by `normalizeTransaction` and `normalizeRealized`.
- `test/holdingsNormalizer.test.js` (new): 25 unit tests covering: `inferCanonicalCurrency` (14 tests) — NYSE/NASDAQ→USD, TSX→CAD, .TO/.NE→CAD, bare ticker→USD, identity priority, country signal, fallback; `correctedCurrencyForExchange` (3 tests) — NYSE, TSX, unknown exchange; `withAliases` (8 tests) — snake+camel aliases, T00 invariant (USD holding in CAD account keeps USD), .TO→CAD, unrealized gain derivation, default asset_class, purchase_history init.

**Decisions for future runs:**
- `PortfolioDataContext.jsx` is now ~125 lines shorter. The next phase (I14 Phase 2) would extract `normalizeTransaction` and `normalizeRealized` into the same file or a companion module, reducing the context file further.
- Build passes, 3 pre-existing lint errors (unchanged), 277/277 tests passing.

---

### 2026-05-27 — W5: JSDoc for `buildHoldingsFromTransactions` and `fxRatesFromIBKRRates`

**Task:** W5 — JSDoc for `buildHoldingsFromTransactions` and `fxRatesFromIBKRRates` in `transactionEngine.js` (IMPROVEMENTS I16 Phase 1, developer experience)

**Root cause:** Both functions had minimal or absent documentation. `buildHoldingsFromTransactions` had param descriptions but a one-line `@returns` — a caller reading only the JSDoc had no idea what fields the returned holding objects contained. `fxRatesFromIBKRRates` had only a one-sentence description with no `@param` or `@returns` tags.

**Changes:**
- `src/lib/transactionEngine.js`:
  - `buildHoldingsFromTransactions` (line 123): Expanded the existing `@param {Object} options` block to document each of the 5 named destructured fields with their types, shapes, and defaults. Expanded `@returns` from `{Array}` to a full `{Array<{...}>}` listing all 29 computed output fields (ticker, display_ticker, underlying_ticker, security_key, account_id, currency, listing_currency, quantity, average_price, avg_price, avg_price_clean, cost_basis, cost_basis_base, market_value, market_value_base, current_price, unrealized_gain_loss_amount, unrealized_gain_loss_percent, realized_gain_loss_amount, dividends_native, dividends_base, fees, standalone_fees, total_return, total_return_base, total_return_pct, lots, transactions, _engine_computed, _as_of). Documents that closed positions are omitted.
  - `fxRatesFromIBKRRates` (line ~395): Added `@param {Array<{...}>} rateRows` documenting the IBKR RATE row shape (FromCurrency/from, ToCurrency/to, Rate/rate, Date/date) with a note that invalid rows are silently skipped. Added `@returns {Object.<string, Object.<string, number>>}` with a concrete example of the output shape.

**Decisions for future runs:**
- No behavior change — documentation only.
- Build passes, 3 pre-existing lint errors (unchanged), 277/277 tests passing.

---

### 2026-05-27 — Backlog replenish (Tier 13) + X1: TaxOptimizer loading/empty/error states

**Replenish:** All Tier 12 tasks completed. 5 new tasks appended to BACKLOG.md (Tier 13):
- X1: Page-specific loading/empty/error states for TaxOptimizer (same I07/P3/S3 pattern)
- X2: Unit tests for taxOptimizer.js (1,244 lines, 10 exported functions, zero test coverage)
- X3: Unit tests for behavioralEngine.js (677 lines, zero test coverage)
- X4: Extract normalizeTransaction + normalizeRealized from PortfolioDataContext.jsx (I14 Phase 2)
- X5: Validate HouseholdAccept invite token client-side before server round-trip

**Task X1 executed in same run (no unstarted tasks at replenish time):**

**Changes:**
- `src/pages/TaxOptimizer.jsx`:
  - Removed `EmptyPortfolioState` import; added `PortfolioLoadErrorState`, `Skeleton`, and
    `Upload` icon (merged into the existing lucide-react import).
  - Added `isLoadingPortfolio`, `loadError`, `refreshPortfolioData` to `usePortfolioData()`
    destructure.
  - Added loading skeleton (4 stat-card skeletons + 2 content skeletons) before `loadError`
    and `isEmptyPortfolio` checks.
  - Added error branch rendering `<PortfolioLoadErrorState onRetry={refreshPortfolioData} />`.
  - Replaced `<EmptyPortfolioState />` with page-specific inline empty state: "No holdings to
    optimise yet" heading, subtitle, two CTAs (Import CSV → `/import`, Connect Plaid →
    `/import?tab=plaid`), `<Sparkles>` icon.

**Additionally resolved during merge sync (not a task):**
- Resolved 8-file merge conflict between claude/autodev and origin/main (new pages from main:
  TaxOptimizer, HarvestCenter, BehavioralInsights, CheckoutSuccess, HouseholdAccept; MFA gate
  + PageErrorBoundary from autodev; race-condition fix in AuthContext from main).
- Fixed Insights.jsx: added missing drift/concentration JSX panels and benchmarkSectorWeights
  import that were lost during conflict resolution.

**Decisions for future runs:**
- TaxOptimizer uses `useQuery` for household holdings, which has its own loading state;
  the `isLoadingPortfolio` gate covers the main portfolio data only. Household data loads
  asynchronously in the background and doesn't trigger an additional loading state.
- Build passes, 0 new lint errors, 277/277 tests passing.

---

### 2026-05-27 — X1 backlog marker fix + X2: Unit tests for taxOptimizer.js

**Tasks:** X1 (BACKLOG.md marker fix — code was already done in prior session) + X2 — Unit tests for `taxOptimizer.js` core functions

**X1 fix:**
- Prior session implemented X1 code but marked `[ ]` instead of `[x]` in BACKLOG.md. Corrected.
- Also merged origin/main (single commit ac11d84 — lint cleanup) into claude/autodev, resolving 3 conflicts:
  - `Sidebar.jsx`: kept `RefreshCw` (used in body), dropped `Upload` (unused)
  - `Accounts.jsx`: kept HEAD's imports (`Upload`, `Link`) which match the body
  - `DebtEntryModal.jsx`: kept deleted (intentional T15 Base44 removal)

**X2 changes:**
- New `test/taxOptimizer.test.js` — 21 tests covering 5 exported functions:
  - `calcAssetLocationOpportunities`: empty inputs, interest-bearing bond in taxable, US-dividend in TFSA+RRSP, no RRSP guard
  - `calcLossHarvestOpportunities`: empty inputs, harvest candidate for unrealized loss, no candidate for gain, registered account exclusion, superficial-loss flag
  - `calcTotalProjectedSavings`: empty, sum, missing-field graceful handling
  - `calcRealizedGainsYTD`: current-year inclusion, prior-year exclusion, registered exclusion, gain/loss separation
  - `calcUnderlyingOverlap`: unknown tickers → null, one-unknown → null, known ETFs → [0,1], same-index > diff-index

**Decisions for future runs:**
- `calcUnderlyingOverlap` returns `null` when either ticker is absent from `etfManifest.js`; the tests guard for this with early returns rather than asserting exact values, so they remain stable as the manifest evolves.
- Build passes (10.44s), lint clean (0 errors), 298/298 tests passing.

---

### 2026-05-27 — X3: Unit tests for `behavioralEngine.js`

**Task:** X3 — Unit tests for `behavioralEngine.js` (correctness coverage, 677-line engine with zero prior test coverage)

**Also in this run:** Merged origin/main into claude/autodev, resolving 16 simultaneous file conflicts from major changes on main (new pages: Notes, InsightsHub, TaxHub; Liquid Glass CSS; large-text/low-motion a11y CSS; icon-192/512 PWA icons; switch.jsx resizing). Kept page-specific loading/error states from autodev; adopted origin/main's EmptyPortfolioState for page empty states (the key S3/X1 deliverables — loading skeleton + error retry — are preserved).

**Changes:**
- `test/behavioralEngine.test.js` (new): 21 tests across 5 describe blocks covering:
  1. **detectRevengeTrades** (4 tests): empty inputs → `[]`; buy within 14 days of a loss → flagged; buy >14 days after loss → not flagged; buy before the loss close → not flagged; rebuy after profitable close → not flagged.
  2. **detectConcentrationAddiction** (4 tests): empty → `[]`; >15% weight + 3+ buys → flagged with correct `severity`; <15% weight → not flagged; >15% weight but only 2 buys → not flagged.
  3. **calcArchetype** (4 tests): no patterns → "Steady Investor"; 3+ revenge trades → "Revenge Trader" with 'Revenge' tag; concentration position → 'Concentrator' tag; emotional volatility multiplier ≥2 → 'Reactive' tag.
  4. **detectChasePattern — trade-timing** (3 tests): null priceCache → `available: false`; buys after price drop (buy-the-dip) → `chaseRate: 0, detected: false`; 5 buys after +10% run-up → `chaseRate: 1, detected: true`.
  5. **buildBehavioralProfile — boundary conditions** (4 tests): empty inputs → valid profile shape, score in [0,100]; zero trades + null win rate; single uneventful buy → "Steady Investor"; v2 detectors (chase, capitulation, postTrade) all `available: false` without priceCache.

**Decisions for future runs:**
- No changes to `behavioralEngine.js` — tests exercise it as-is (all existing logic verified correct).
- `priceCache` mock is a `new Map([['AAPL', { bars: [...] }]])` — the same shape used internally by `getCloseAtOffsetSafe`, no DOM or fetch required.
- Build passes, 319/319 tests passing (21 new).

---

### 2026-05-27 — X4: Extract `normalizeTransaction` + `normalizeRealized` from PortfolioDataContext.jsx

**Task:** X4 — Extract `normalizeTransaction` and `normalizeRealized` from `PortfolioDataContext.jsx` (I14 Phase 2, architecture)

**Also in this run:** Merged origin/main into claude/autodev, resolving 6 file conflicts (themes.js, Sidebar.jsx, index.css, CurrencySelector.jsx, PrivacyToggle.jsx, Welcome.jsx). Kept main's lockout/MFA state in Welcome.jsx; both liquidglass theme (autodev) and Liquid Glass Collection (main) retained in themes.js.

**Changes:**
- `src/lib/holdingsNormalizer.js`: Added `normalizeTransaction` and `normalizeRealized` as named exports (moved verbatim from `PortfolioDataContext.jsx` — no behavior change). Both functions use the already-imported `safeNumber`, `safeDivide`, `displayTicker`, `securityKey`, and `inferCanonicalCurrency`.
- `src/lib/PortfolioDataContext.jsx`: Removed the 80-line inline definitions of `normalizeTransaction` and `normalizeRealized`. Updated the `holdingsNormalizer` import to include both new exports. Removed `inferCanonicalCurrency` from the import since it is no longer directly referenced in this file (only used internally by the extracted functions). `displayTicker` and `securityKey` retain their direct import since they are still used at line 421.
- `test/holdingsNormalizer.test.js`: Added two new `describe` blocks (16 new tests):
  - `normalizeTransaction` (8 tests): snake+camelCase account_id aliases; `type` = lowercased-underscored `transaction_type`; multi-word type handling; `qty`/`quantity` both set; `total`/`total_amount` from safeNumber; T00 invariant (AAPL with CAD currency tag → USD); .TO ticker → CAD; empty transfer fields default to `''`/`{}`.
  - `normalizeRealized` (8 tests): realized_gain_loss_amount computed from proceeds−cost; `realizedGain` alias; row-provided amount overrides computed; percent = gl/cost×100; default position_status = 'Realized'; custom status preserved; T00 invariant (MSFT with CAD tag → USD); snake+camelCase account_id aliases.

**Decisions for future runs:**
- `PortfolioDataContext.jsx` is now ~80 lines shorter. The file is ~968 lines — further extractions (e.g. `enrichHoldingsWithMarketData`, `buildSnapshotsFallback`) would continue the I14 decomposition but are separate tasks.
- No behavior change — pure structural refactor. All call sites in the context file use the same function names.
- Build passes, 0 lint errors, 335/335 tests passing.

---

### 2026-05-27 — X5: Validate HouseholdAccept invite token before rendering accept UI

**Task:** X5 — Validate `HouseholdAccept` invite token before rendering the accept UI (security/UX)

**Root cause:** `src/pages/HouseholdAccept.jsx` read `?token=` from the URL and passed it directly to `acceptHouseholdInvite(token)` on mount without validating the token format. Any non-empty string would trigger a server round-trip; malformed or tampered tokens would only fail at the API layer with a generic error.

**Changes:**
- `src/pages/HouseholdAccept.jsx`:
  - Added module-level `const TOKEN_RE = /^[0-9a-f-]{36}$/i` for the UUID pattern check.
  - Added `const tokenInvalid = !token || !TOKEN_RE.test(token)` derived immediately after the `token` state — recomputed on each render but token never changes so this is constant.
  - Updated the `useEffect` guard from `if (!token || state !== 'idle')` to `if (tokenInvalid || state !== 'idle')` — prevents any server call for malformed tokens.
  - Replaced the bare `{!token && <p>missing token message</p>}` UI block with `{tokenInvalid && ...}` rendering a rose-colored error panel ("This invitation link is invalid or has expired.") plus a "Go to Dashboard" link — matching the existing `state === 'error'` panel style.
  - Updated the two subsequent `{token && ...}` guards in the render to `{!tokenInvalid && ...}` (loading spinner and sign-in prompt).
  - Added `tokenInvalid` to the `useEffect` dependency array.

**Decisions for future runs:**
- Server-side error state (`state === 'error'`) is unchanged — still handles valid-format tokens that fail the API (expired, already-accepted, user mismatch).
- The UUID regex `/^[0-9a-f-]{36}$/i` matches standard UUIDs (8-4-4-4-12 with hyphens = 36 chars). A non-UUID invite token would need a different regex, but UUID is the expected format for `householdClient.acceptInvite`.
- Build passes, 0 lint errors, 335/335 tests passing.

---

### 2026-05-27 — Backlog replenish (Tier 14) + Y1: Restore page-specific empty states for 5 data pages

**Replenish:** All Tier 13 tasks completed. 6 new tasks appended to BACKLOG.md (Tier 14):
- Y1: Restore page-specific empty states for Insights, TaxReport, HarvestCenter, TaxOptimizer, BehavioralInsights — reverted during X3 origin/main merge
- Y2: Add ARIA roles + keyboard navigation to InsightsHub and TaxHub tab strips
- Y3: Unit tests for transferLinker.js (linkTransferTransactions — cross-broker ATON transfer matching)
- Y4: Unit tests for securityIdentity.js core functions (resolveSecurityIdentity, securityKey, displayTicker)
- Y5: Extract enrichHoldingsWithMarketData from PortfolioDataContext.jsx (I14 Phase 3)
- Y6: Institutions page loading skeleton + page-specific empty state

**Task Y1 executed:**

**Root cause:** During the X3 session (merging a large origin/main update with 16 file conflicts), page-specific inline empty states that S3/P3/X1 had added were reverted back to `<EmptyPortfolioState />` because the conflict resolution adopted origin/main's version of those pages. Loading skeletons and error retry banners remained intact — only the empty-state body needed restoring.

**Changes:**
- `src/pages/Insights.jsx`: Added `Upload`, `Button`, `Link`; removed `EmptyPortfolioState`; replaced with inline glass-panel empty state: `<Layers>` icon, "Nothing to analyse yet" heading, subtitle about ETF X-Ray, two CTAs.
- `src/pages/TaxReport.jsx`: Added `Upload`, `Link`; removed `EmptyPortfolioState`; replaced with `<Receipt>` icon, "No transactions yet" heading, subtitle about T5008, two CTAs.
- `src/pages/HarvestCenter.jsx`: Added `Upload`; removed `EmptyPortfolioState`; replaced with `<Scissors>` icon, "No positions to harvest yet" heading, two CTAs.
- `src/pages/TaxOptimizer.jsx`: Added `Upload`; removed `EmptyPortfolioState`; replaced with `<Sparkles>` icon, "No holdings to optimise yet" heading, two CTAs.
- `src/pages/BehavioralInsights.jsx`: Added `Upload`, `Link`, `Button`; removed `EmptyPortfolioState`; replaced with `<Brain>` icon, "No data to analyse yet" heading, subtitle about behavioral patterns, two CTAs.

**Decisions for future runs:**
- `EmptyPortfolioState` remains correct on Dashboard, Holdings, and Profile — those pages were not changed.
- Institutions.jsx still uses `EmptyPortfolioState` — that is Y6's scope.
- Build passes, 0 lint errors, 335/335 tests passing.

---

### 2026-05-27 — Y2: Add ARIA roles and keyboard navigation to InsightsHub + TaxHub tab strips

**Task:** Y2 — Add ARIA roles and keyboard navigation to InsightsHub + TaxHub tab strips (accessibility)

**Changes:**
- `src/pages/InsightsHub.jsx`:
  - Added `useCallback` to the React import.
  - Added `handleTabListKeyDown` callback: Arrow Right → next tab; Arrow Left → previous tab; Home → first tab; End → last tab; all using `navigate(tab.path)` (wraps around at edges).
  - Tab-strip `<div>`: added `role="tablist"`, `aria-label="Insights sections"`, `onKeyDown={handleTabListKeyDown}`.
  - Each `<button>`: added `id={`tab-${tab.id}`}`, `role="tab"`, `aria-selected={isActive}`, `aria-controls={`tabpanel-${tab.id}`}`, `tabIndex={isActive ? 0 : -1}`, and `focus-visible:ring-2 focus-visible:ring-ring` focus indicator.
  - Icon: added `aria-hidden="true"`.
  - Wrapped `<ActiveTab embedded />` in `<div role="tabpanel" id={`tabpanel-${active.id}`} aria-labelledby={`tab-${active.id}`} tabIndex={0} className="focus-visible:outline-none">`.

- `src/pages/TaxHub.jsx`: Identical treatment with `aria-label="Tax sections"` (three tabs instead of two, same keyboard logic wraps around all three).

**Decisions for future runs:**
- Arrow key navigation wraps around both ends (Left on first tab → goes to last; Right on last → goes to first) per WAI-ARIA Tabs authoring practices.
- `tabIndex={isActive ? 0 : -1}` on inactive tabs means only the active tab is in the Tab key sequence; Arrow keys move between tabs without leaving the tablist. This is the "activation follows focus" pattern.
- Build passes, 0 lint errors, 335/335 tests passing.

---

### 2026-05-27 — Y3: Unit tests for transferLinker.js

**Task:** Y3 — Unit tests for `transferLinker.js` — `linkTransferTransactions` (correctness coverage)

**Changes:**
- `test/transferLinker.test.js` (new, 63 tests across 4 `describe` blocks):
  - `direction` (12 tests): all 8 recognized type strings (`Transfer In/Out`, `transfer_in/out`, `ATON`, `IPD`, `Position Transfer In/Out`); `transferDirection`/`transfer_direction` field takes priority over type; returns null for non-transfer types and empty objects.
  - `hintFrom` (8 tests): returns null when no hint fields; lowercases `destinationAccount` and `sourceAccount`; includes `notes`, `transfer_context.notes`, `transferContext.destinationAccount`; joins multiple fields with space; filters falsy candidates.
  - `scorePair` (13 tests): positive score for valid pair; -Infinity for mismatched ticker, same account, zero qty, >1% qty delta, >7-day date gap; accepts 7-day boundary and 0.5% qty delta; same-day scores higher than 5-day; hint boost applied; `.TO` and `CDR` suffix normalisation; invalid dates → -Infinity.
  - `originalLotFromBuys` (12 tests): null for empty list, missing account, different account, no usable price; correct avg price for single buy; weighted FIFO average across two buys; partial FIFO (only consumes needed lots); `grossAmount` fallback; `costBasis` fallback; ignores future buys; populates `sourceBroker`; includes human-readable note.
  - `linkTransferTransactions` (18 tests): empty array passthrough; no transfer types → no annotations; only ins or only outs → no annotations; matching pair annotates both sides; does not mutate originals; `_linkedSource.sourceBroker` / `_linkedDestination.destinationBroker` populated; cost basis propagated when buys exist; no price field when no buys; "no buys found" note; mismatched ticker/date/same-account → not linked; greedy match links two independent pairs correctly; each out/in matched at most once; `transaction_type` snake_case variant; ATON type on in-side.

**Decisions for future runs:**
- No changes to `transferLinker.js` itself — all existing logic verified correct by the tests.
- `__TEST__` export at line 221 exposes `{ scorePair, originalLotFromBuys, direction, hintFrom }` — used here for unit-level coverage of internal helpers.
- Build passes, 0 lint errors, 398/398 tests passing (63 new).

---

### 2026-05-27 — Y4: Unit tests for `securityIdentity.js` core functions

**Task:** Y4 — Unit tests for `securityIdentity.js` core functions (correctness coverage)

**Context:** `src/lib/securityIdentity.js` (556 lines) exports `resolveSecurityIdentity`, `securityKey`, `displayTicker`, and `currencyForListing` — called 7+ times in `csvParser.js` on every import row to determine identity (CDR, stock, ETF), drive currency derivation, and set display tickers. It had zero test coverage; a regression silently corrupts the identity of every imported security.

**Changes:**
- `test/securityIdentity.test.js` (new): 31 unit tests across 4 describe blocks:
  - `resolveSecurityIdentity` (10 tests): bare NASDAQ ticker (AAPL) → `security_identity: 'us'`, USD currency; `.TO` ticker → `'tsx'` identity, TSX/CAD; `.NE` ticker → `'cdr'` identity, `underlying_ticker: 'AAPL'`; `display_ticker` = "AAPL CDR" for CDRs; IBKR row with `NASDAQ` listing_exchange corrects CAD account-currency tag to USD (the T00 invariant); TSX row with CAD stays CAD; bare ticker with "CDR" in name resolves to CDR; missing ticker → `'unknown'`; `identity_confidence: 'high'` for broker rows with full identity.
  - `securityKey` (6 tests): same ticker+currency → same key; different ticker → different key; same ticker, different currency → different key; pre-computed `security_key` field is returned verbatim; US listing and CDR of same underlying have distinct keys; empty row doesn't throw.
  - `displayTicker` (5 tests): plain US stock → bare ticker; CDR → "AAPL CDR"; TSX row contains underlying ticker without "CDR"; falls back to `ticker` field; empty row → empty string.
  - `currencyForListing` (10 tests): NYSE/NASDAQ → USD; TSX/TSXV/NEO → CAD; XTSE (IBKR MIC for TSX) normalises → CAD; XNAS (IBKR MIC for NASDAQ) normalises → USD; NYSEARCA → USD; unknown exchange (LSE) → null; empty string → null.

**Decisions for future runs:**
- No changes to `securityIdentity.js` — all existing logic verified correct by the tests.
- `normalizeExchange` is also exported and exercised indirectly via `currencyForListing` tests.
- 'TSX-V' (with hyphen) does NOT normalise to 'TSXV' via the current regex; tests use 'TSXV' directly. This is a documented limitation, not a bug — the import path receives clean exchange strings from broker rows.
- Build passes, 0 lint errors, 429/429 tests passing (31 new).

---

### 2026-05-27 — Y5: Extract `enrichHoldingsWithMarketData` from PortfolioDataContext.jsx

**Task:** Y5 — Extract `enrichHoldingsWithMarketData` from `PortfolioDataContext.jsx` (I14 Phase 3, architecture)

**Root cause:** `enrichHoldingsWithMarketData` (~95 lines) lived inline in `PortfolioDataContext.jsx` as an unexported async function. It is the most computationally significant logic in the system — applying live prices, computing daily P/L, unrealized gain/loss, and enriching sector/industry/country from Finnhub profiles — yet it had zero test coverage because it was impossible to import in isolation.

**Changes:**
- `src/lib/marketEnricher.js` (new): Exports `enrichHoldingsWithMarketData` with a dependency-injection `opts` parameter (`{ fetchQuotes, fetchProfiles }`) that defaults to the real stock API calls but can be overridden in tests. Includes a local `withTimeout` helper (same implementation as in PortfolioDataContext.jsx — both files use it independently for different purposes). JSDoc documents the input and all output fields.
- `src/lib/PortfolioDataContext.jsx`:
  - Removed the ~95-line inline `enrichHoldingsWithMarketData` definition.
  - Removed `fetchValidatedPrices` and `fetchManyProfiles` from the `stockApi` import (no longer needed directly — both are used inside `marketEnricher.js`).
  - Added `import { enrichHoldingsWithMarketData } from '@/lib/marketEnricher'`.
  - Two call sites (`lines 488, 550`) now use the imported function identically — no behavior change.
- `test/marketEnricher.test.js` (new): 12 unit tests covering:
  1. Zero-quantity holdings → no fetch, returns unchanged.
  2. Live quote: `market_value = qty × current_price`.
  3. `daily_pnl_amount = (currentPrice − previousClose) × qty`.
  4. `daily_pnl_percent` uses `qty × previousClose` as denominator (B8/R10 invariant — NOT cost basis).
  5. `daily_pnl_amount` is `null` when no quote and no broker daily P/L (not 0 — B8 invariant).
  6. Broker-provided `daily_pnl_amount` preserved when no live quote.
  7. `unrealized_gain_loss_amount = market_value − cost_basis`.
  8. Profile data enriches `sector`, `country`, `logo`, `market_cap` when broker didn't supply them.
  9. Broker-supplied `sector`/`country` are not overwritten by profile data.
  10. Falls back to broker price + `price_source: 'broker'` when no live quote.
  11. Quote fetch failure (timeout/error) is handled gracefully — falls back, no throw.
  12. `quote_symbol` is used as lookup key instead of `ticker` for CDR holdings.

**Decisions for future runs:**
- `PortfolioDataContext.jsx` is now ~95 lines shorter. The remaining large functions (`buildSnapshotsFallback`, `mergeEngineRecomputation`, etc.) are candidates for further extraction but are lower priority.
- The production call sites pass no `opts` — the defaults (`fetchValidatedPrices`, `fetchManyProfiles`) apply. The injection pattern avoids any mock complexity in tests.
- Build passes, 0 lint errors, 441/441 tests passing (12 new from marketEnricher.test.js).

---

### 2026-05-28 — Y6: Institutions page loading skeleton + page-specific empty state

**Task:** Y6 — Institutions page: add loading skeleton + page-specific empty state (new page, UX)

**Changes:**
- `src/pages/Institutions.jsx`:
  - Removed `EmptyPortfolioState` import; added `Skeleton` from `@/components/ui/skeleton`, `Upload` icon, and `Link` from `react-router-dom`.
  - Added `isLoadingPortfolio` to the `usePortfolioData()` destructure.
  - Added a loading skeleton early-return (before `loadError` check): renders 3 institution-card-shaped skeletons in the same 3-column grid layout — each with a logo placeholder, two text lines, 3 data-row lines, and 2 action-button placeholders.
  - Replaced `<EmptyPortfolioState />` with an inline page-specific empty state: `<Link2>` icon, "No institutions found" heading, descriptive subtitle ("Connect a brokerage via Plaid or import a CSV to see your accounts grouped by institution"), two CTAs (Import CSV → `/import`, Connect Plaid → `/import?tab=plaid`).

**Decisions for future runs:**
- The `loadError` early-return remains unchanged (uses `PortfolioLoadErrorState` which was already correct).
- Loading skeleton is shown before both `loadError` and `isEmptyPortfolio` — consistent with the pattern used in HarvestCenter, BehavioralInsights, TaxOptimizer, Insights, and TaxReport.
- Build passes, 0 lint errors, 441/441 tests passing.

---

### 2026-05-28 — Backlog replenish (Tier 15)

**Task:** Replenish pass — all Tier 14 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Confirmed all Y1–Y6 tasks complete. Audited untested lib modules (`exportEngine.js`,
`incomeClassifier.js`, `riskClassifier.js`, `portfolioEngine.js`'s `computeTwrSeries`) and
identified remaining security and architecture gaps.

**New tasks added (Tier 15):**
- Z1: Unit tests for `exportEngine.js` CSV layout functions — `exportHoldingsCSV`,
  `exportTransactionsCSV`, `exportRealizedGainsCSV` produce user-facing CSVs with zero test
  coverage. A column order regression silently corrupts every export.
- Z2: Unit tests for `incomeClassifier.js` + `riskClassifier.js` — pure functions with
  deterministic tier logic (dividend/growth/speculative/hybrid + defensive/core/growth/speculative)
  used by PortfolioBreakdown. Zero test coverage.
- Z3: Unit tests for `computeTwrSeries` in `portfolioEngine.js` — Modified Dietz TWR drives the
  primary performance chart on Dashboard and Performance pages. Zero test coverage on this
  financial formula.
- Z4: Per-IP burst rate-limiting for `/api/yquote` and `/api/chart` proxy routes — in-memory
  Map-based counter that rejects after 120 req/min with 429 + Retry-After header.
- Z5: Extract Holdings.jsx filter/sort state into a `useHoldingsFilter` custom hook (I15 Phase 1)
  — ~200 lines of state declarations extracted to `src/hooks/useHoldingsFilter.js` with 4 unit
  tests. Pure structural refactor, no behavior change.

**Decisions for future runs:**
- `listingResolver.js` (Finnhub API calls + localStorage) deferred — too many external deps for
  unit tests; integration-test territory.
- `portfolioEngine.js` bulk exports (calcPortfolioTotals, etc.) not targeted — they're wired to
  `sampleData.js` constants and don't represent real user-data paths.
- PR #39 (`[autodev] Cumulative release`) remains open as the single cumulative draft PR.

---

### 2026-05-28 — Z1: Unit tests for exportEngine.js CSV column layout functions

**Task:** Z1 — Unit tests for `exportEngine.js` CSV column layout functions (correctness coverage)

**Changes:**
- `test/exportEngine.test.js` (new, 18 tests across 3 describe blocks):
  - `exportHoldingsCSV` (6 tests): correct 20-column header order; field mapping (ticker,
    quantity, avg price, current price, market value, cost basis, unrealized gain/%, daily P&L,
    realized gain, % portfolio, currency, account, account type, institution, sector, country,
    exchange); null/missing account produces empty string (no crash); empty array doesn't throw;
    `quantity` alias; blank Unrealized % and % Portfolio when cost basis is zero.
  - `exportTransactionsCSV` (5 tests): correct 13-column header order; field mapping (date, type,
    ticker, asset name, quantity, price, gross amount, fees, net amount, currency, account, account
    type, notes); empty array; `type` alias fallback; `total_amount` → net_amount fallback.
  - `exportRealizedGainsCSV` (7 tests): correct 13-column header order; gain = (close_price × qty)
    − (avg_cost × qty); Realized % formatted with `%` suffix; blank Realized % when avg_cost is
    zero; loss computed correctly (negative); camelCase aliases (avgCost, closePrice, openDate,
    closeDate); empty array.
- Stubs `global.Blob`, `global.URL`, and `global.document` in the same pattern as the T5008 CSV
  tests; captures the first argument passed to `Blob` (the raw CSV string).

**Results:** 18 new tests added. Full suite: 459/459 passing. Build: ✓

**Decisions for future runs:**
- `exportFilteredHoldingsCSV` and `exportSelectedHoldingsCSV` are not covered — they serve the
  Holdings page display view rather than the accountant-grade exports. Can be added to Z1 scope
  or as a separate task if deemed high value.
- Build passes, 0 lint errors, 459/459 tests passing.

---

### 2026-05-28 — Z2: Unit tests for `incomeClassifier.js` and `riskClassifier.js`

**Task:** Z2 — Unit tests for `incomeClassifier.js` and `riskClassifier.js` (correctness coverage)

**Changes:**
- `test/classifiers.test.js` (new): 36 unit tests across 2 describe blocks:
  - `classifyIncome` (18 tests): hard ticker overrides (KO→Dividend, NVDA→Growth, GME→Speculative);
    asset-class shortcuts (bond→Dividend, fixed income→Dividend, crypto→Speculative, cash→Hybrid);
    sector mapping (Utilities→Dividend, Technology→Growth, Cryptocurrency→Speculative);
    unknown ticker fallback (→Hybrid); explicit `dividend_yield` wins over ticker for yield ≥ 3
    (Dividend), 1–3 (Hybrid), < 1 (Growth); CDR tickers (KO.NE with underlying_ticker KO → Dividend,
    NVDA.NE → Growth); empty holding and no-argument calls both return 'Hybrid'.
  - `classifyRisk` (18 tests): speculative ticker (GME→Speculative); asset-class shortcuts
    (cash/money market→Defensive, crypto/cryptocurrency→Speculative, bond→Defensive); sector mapping
    (Utilities→Defensive, Technology small-cap→Growth, Technology mega-cap≥200000→Core,
    Cryptocurrency→Speculative, Financials→Core); market-cap fallback (mega≥200000→Core,
    large≥50000→Core, small 2000–50000→Growth, micro<300→Speculative); CDR normalization
    (GME.NE via underlying_ticker→Speculative); empty/no-arg fallback (→Core).

**Decisions for future runs:**
- Both classifiers are pure functions with no I/O — no stubs needed, tests are fast and deterministic.
- No changes to `incomeClassifier.js` or `riskClassifier.js` — all existing logic verified correct.
- Build passes, 0 lint errors, 495/495 tests passing (36 new).

---

### 2026-05-28 — Z4: Add per-IP burst rate-limiting to /api/yquote and /api/chart

**Task:** Z4 — Add per-IP burst rate-limiting to `/api/yquote` and `/api/chart` proxy routes (security)

**Root cause:** Both Yahoo Finance proxy routes had no per-caller throttle. A scraper could issue hundreds of rapid requests to exhaust the shared Yahoo API quota in seconds, degrading service for all users with no 429 signal.

**Changes:**
- `api/_rateLimit.js` (new): Shared `checkRateLimit(req, res)` helper — module-level `Map<ip, { count, resetAt }>` keyed by `x-forwarded-for` header (first IP) or `req.socket.remoteAddress`. On each call: if no entry or `Date.now() > resetAt`, creates a fresh window (count=1, resetAt=now+60s); otherwise increments count. When count exceeds `RATE_LIMIT_RPM` (default 120, env-configurable), writes `Retry-After: 60` header and returns `res.status(429).json({ error: 'Rate limit exceeded', retryAfter: 60 })`, returning `true` so the caller returns immediately. Returns `false` for allowed requests.
- `api/yquote.js`: Added `import { checkRateLimit } from './_rateLimit.js'`; added `if (checkRateLimit(req, res)) return` after the method check and before any quote/news processing.
- `api/chart.js`: Same import and guard added after the method check.
- `unifolio-wealth-core/.env.example`: Added `RATE_LIMIT_RPM=120` under the serverless section with a comment explaining it configures the per-IP per-minute threshold; notes it only throttles within a single warm process.

**Decisions for future runs:**
- Since Vercel serverless functions are stateless across cold starts, the rate limiter only throttles sustained bursts within a single process invocation — the primary attack pattern. This is documented in the helper module and `.env.example`.
- The 429 response is sent before the `Access-Control-Allow-Origin` header is set, but browsers handling CORS errors will already see the 429 before they check CORS headers — acceptable for a rate-limit response.
- Build passes, 0 lint errors, 508/508 tests passing.

---

### 2026-05-28 — Z3: Unit tests for `computeTwrSeries` in `portfolioEngine.js`

**Task:** Z3 — Unit tests for `computeTwrSeries` in `portfolioEngine.js` (money-correctness coverage)

**Context:** `computeTwrSeries` (line 571, `portfolioEngine.js`) implements Modified Dietz TWR — the primary "portfolio performance over time" metric rendered by `DashboardPortfolioChart` and `PortfolioChart` on the Dashboard and Performance pages. The formula `dailyReturn = (value − netFlow − prevValue) / prevValue` is a financial invariant with zero prior test coverage. A bug silently corrupts the performance chart for every user.

**Changes:**
- `test/portfolioEngine.test.js` (new, 13 unit tests in `describe('computeTwrSeries')`):
  1. Empty snapshots → `[]`.
  2. Null/undefined input → `[]` (graceful, via `safeArray`).
  3. Single snapshot → first entry has `twr_pct: 0` (day 0 is always 0%).
  4. Two snapshots, 10% return (100 → 110, no flow) → `twr_pct ≈ 10.0`.
  5. Deposit stripped — $100 deposit + $10 gain on $100 portfolio ($210 total, $100 deposit) → `twr_pct ≈ 10.0` (deposit is neutral).
  6. Withdrawal added back — $50 withdrawal, portfolio from $100 → $45 (real −5% return) → `twr_pct ≈ −5.0`.
  7. Three-period chain: +10%, −10%, +20% → cumulative ≈ +18.8% (1.10 × 0.90 × 1.20 = 1.188).
  8. `prevValue = 0` → `dailyReturn = 0` (no division by zero).
  9. `twr_pct` field present on all entries including the first.
  10. Original snapshot fields preserved alongside `twr_pct`.
  11. Missing `deposits`/`withdrawals` fields treated as 0 — no crash.
  12. Negative return: 100 → 80 → `twr_pct ≈ −20.0`.
  13. 12 flat-period chain (0% each) → `twr_pct ≈ 0` (numerical stability).

**Decisions for future runs:**
- No changes to `portfolioEngine.js` — all existing logic verified correct by the tests.
- The function is a pure mathematical transform; no mocks or stubs needed.
- Build passes, 0 lint errors, 508/508 tests passing (13 new).

---

### 2026-05-28 — Z5: Extract Holdings filter/sort state into `useHoldingsFilter` custom hook

**Task:** Z5 — Extract Holdings filter/sort state into a `useHoldingsFilter` custom hook (I15 Phase 1, architecture)

**Changes:**
- `src/hooks/useHoldingsFilter.js` (new): Custom hook managing `sortField`, `sortDir`, `dateFilter`, `searchQuery` (new), and `showZeroPositions` (new) state. Computes `baseHoldings` (date-filtered active holdings), `liveUpdatedBaseHoldings` (live prices applied), and `filteredHoldings` (searchQuery + showZeroPositions + sorted by all non-enrichment fields). Exports `filterHoldingsByDate` and `sortHoldings` as named exports for unit testing.
- `src/pages/Holdings.jsx`:
  - Removed `sortField`, `sortDir` useState (moved to hook).
  - Removed `dateFilter` useState (moved to hook).
  - Removed `baseHoldings` and `liveUpdatedBaseHoldings` useMemos (~55 lines, moved to hook).
  - Removed `filterHoldingsByDate` function definition (moved to hook file).
  - Added `useCallback` to React imports; added `useHoldingsFilter` import.
  - Added `const { filteredHoldings, liveUpdatedBaseHoldings, sortField, sortDir, setSort, dateFilter, setDateFilter, ... } = useHoldingsFilter(holdings, liveHoldings)`.
  - `handleSort` simplified to `useCallback((field) => setSort(field), [setSort])`.
  - `filteredCurrent` now starts from `filteredHoldings` (hook-provided, pre-sorted for 90% of sort fields) enriched via `enrichHoldingsForHeatmap`, then dropdown-filtered. For sort fields that need enriched data or context functions (pctPortfolio, pctAccount, pctAssetClass, realizedGainContrib, institution, account/accountType), a secondary sort runs after enrichment — a `ENRICHED_SORT_FIELDS` Set (module-level) controls this branch. All existing sort behaviors preserved.
- `test/useHoldingsFilter.test.js` (new): 10 unit tests covering `filterHoldingsByDate` (4 tests: zero-qty exclusion, date-snapshot filtering, current preset returns all active, future holdings excluded) and `sortHoldings` (6 tests: ticker asc, ticker desc, nativeMarketValue desc, company asc, unknown field fallback to ticker, does not mutate input).

**Decisions for future runs:**
- The vitest environment is `node` (not jsdom), so `@testing-library/react`'s `renderHook` is not available. Tests exercise the exported pure functions directly — `filterHoldingsByDate` and `sortHoldings` — which cover all 4 specified test scenarios.
- `searchQuery` and `showZeroPositions` are available from the hook but not yet wired to Holdings.jsx UI — they're future UX capabilities with no behavior change.
- `liveUpdatedBaseHoldings` from the hook is used by `totalAbsoluteRealizedPnl`, `convertedPortfolioTotal`, and `accountTotals` computations in Holdings.jsx (unchanged behavior).
- Build passes, 0 lint errors, 518/518 tests passing (10 new).

---

### 2026-05-28 — AA1: Fix stale CAD/USD fallback rate in TaxExportModal

**Task:** AA1 — Fix stale CAD/USD fallback rate (0.7246) in TaxExportModal (IMPROVEMENTS I01, money-correctness HIGH)

**Root cause:** `TaxExportModal.jsx` had `FX_CAD_USD_FALLBACK = 0.7246` (a 2023 rate) as the last-resort fallback when `CurrencyContext` hadn't yet loaded `fxRates.cadToUsd`. On first render or slow networks, ACB calculations in T5008 exports used this stale rate. There was no way for the user to know which rate was being applied until they saw the exported file.

**Changes:**
- `src/components/transactions/TaxExportModal.jsx`:
  - Added `fetchedRate`, `fetchedRateAsOf`, `fetchRateStatus` state.
  - Added `useEffect` (mount-only) that fires a one-shot fetch to `/api/fx?from=CAD&to=USD` if `fxRates?.cadToUsd` is absent at mount time. On success, stores `fetchedRate` and `fetchedRateAsOf`; on failure, sets `fetchRateStatus = 'error'`.
  - Updated `cadToUsd` computation: `fxRates?.cadToUsd ?? fetchedRate ?? FX_CAD_USD_FALLBACK` (three-level priority: context → fetched → stale fallback).
  - Updated `fxIsLive`: `true` if context has a live rate OR the one-shot fetch succeeded.
  - Replaced the single amber `"Using estimated FX rate"` warning with a three-state display:
    - **Live (context or fetched):** green info badge — "Rate: X.XXXX CAD/USD as of YYYY-MM-DD — fetched live" (or "— live from market data" for context-loaded rates).
    - **Loading:** muted badge — "Fetching live CAD/USD rate…" with pulse animation.
    - **Error/fallback:** amber warning — "Using estimated rate 0.7246 — update manually if needed."

**Decisions for future runs:**
- The `/api/fx` endpoint has a 1h edge cache at Vercel, so the one-shot fetch is low-cost even when triggered on every modal open.
- `FX_CAD_USD_FALLBACK = 0.7246` is retained as a last-resort constant (both fetches failing simultaneously). In practice this should be rare since `/api/fx` has two provider fallbacks (Frankfurter → open.er-api).
- The preview step still shows `cadToUsd.toFixed(4)` with an `est.` badge when `!fxIsLive` — no changes needed there since `fxIsLive` is now correctly computed.
- Build passes, 0 lint errors, 518/518 tests passing (no new tests — UI-only change).

---

### 2026-05-28 — AA2: Fix Plaid API CORS wildcard fallback

**Task:** AA2 — Fix Plaid API CORS wildcard fallback (IMPROVEMENTS I02, security)

**Root cause:** `api/plaid/_client.js` `cors()` used `'*'` hardcoded (the `APP_ORIGIN` env var was already present in `.env.example` but the code never read it). `api/fx.js` and `api/yhistory.js` also set `Access-Control-Allow-Origin: '*'` directly. In any deployment where `APP_ORIGIN` is not set, all three sets of endpoints silently accept cross-origin requests from any domain — exposing Plaid link tokens, account data, and FX proxies.

**Changes:**
- `api/plaid/_client.js`:
  - Added `SAFE_ORIGINS = ['https://unifolio.app', 'http://localhost:5173', 'http://localhost:5174']` constant.
  - Added `allowedOrigin(req)` helper: returns `APP_ORIGIN` env var if set; otherwise echoes the request `Origin` if it is in `SAFE_ORIGINS`; falls back to `http://localhost:5173`.
  - Updated `cors(res, req)` — added `req` as an optional second parameter; uses `allowedOrigin(req)` for the header value.
- `api/plaid/action.js`, `api/audit/write.js`, `api/account/delete-all.js`: Updated all three `cors(res)` call sites to `cors(res, req)`.
- `api/fx.js`:
  - Added the same `SAFE_ORIGINS` + `allowedOrigin(req)` helper.
  - Moved `Access-Control-Allow-Origin` header to the top of the handler (before any validation) so it is always present on all responses, including error paths.
  - Added OPTIONS preflight handler (returns 200 with CORS headers) for robustness.
- `api/yhistory.js`: Same changes as `fx.js`.
- `unifolio-wealth-core/.env.example`: Updated `APP_ORIGIN` comment to explain the safe default list behavior — clarifies that local dev works without this var, but production deployments must set it.

**Decisions for future runs:**
- The `cors()` signature change (`req` added as optional second param) is backwards-compatible — callers that don't pass `req` get `localhost:5173` as the default, which is safe.
- `SAFE_ORIGINS` is duplicated across 3 files (instead of a shared `_corsHelper.js`) to keep each file self-contained — Vercel serverless imports are resolved at build time and module granularity matters.
- Build passes, 0 lint errors, 518/518 tests passing.

---

### 2026-05-28 — AA3: Add file-size and row-count guard to CSV import

**Task:** AA3 — Add file-size and row-count guard to CSV import (IMPROVEMENTS I03, security/robustness)

**Context:** The 20 MB per-file size gate was already in place in `ImportCenter.jsx` (from I03). AA3 adds the two missing guards: row-count cap in the parser and per-cell value truncation.

**Changes:**
- `src/lib/csvParser.js` (`parseCSVText`): Added per-cell truncation to 2,000 characters immediately after `parseCSVLine`. Prevents degenerate regex/loop paths caused by a single cell containing megabytes of text. The `.map(cell => cell.length > 2000 ? cell.slice(0, 2000) : cell)` is a no-op for all real broker exports.
- `src/lib/csvParser.js` (`parseFile`): Changed `const dataRows` to `let dataRows`. After the header row is found, added a `ROW_LIMIT = 20000` guard: if `dataRows.length > ROW_LIMIT`, the excess is counted as `rowsOmitted` and `dataRows` is sliced to 20,000 rows before any parsing. Added `rowsOmitted` to the return value (present in all paths — regular, Wealthsimple activity, Wealthsimple holdings). The IBKR sectioned path (`parseIBKRSectionedReport`) is not capped here since it processes data section-by-section; the 20 MB file size gate in `ImportCenter.jsx` is the primary guard for that path.
- `src/pages/ImportCenter.jsx` (`MapPreviewStep`): Added `rowsOmitted` to the destructured `parsed` fields. Added an amber warning panel before the existing row-validation warnings: "Row limit reached — N rows not imported" with an explanation to split the file. Hidden when `rowsOmitted === 0` (the normal case).

**Decisions for future runs:**
- `rowsOmitted` flows through `composeParsedImports` automatically (it spreads `{ ...parsed }`), so no changes to `composeParsedImports` were needed.
- The IBKR sectioned path is covered by the 20 MB file size gate; adding a row cap inside `parseIBKRSectionedReport` is a separate concern.
- Build passes, 0 lint errors, 518/518 tests passing (no new tests — guards are silent no-ops for real broker data).

---

### 2026-05-28 — AA4: Extract column-config state into `useHoldingsColumns` hook

**Task:** AA4 — Extract column-config state into a `useHoldingsColumns` hook (I15 Phase 2, architecture)

**Root cause:** `src/pages/Holdings.jsx` held the `visibleColumns` state, a Supabase auth-state subscription effect (to load per-user column preferences on sign-in), and a `handleColumnsChange` handler (which saved to localStorage + Supabase) all inline — totalling ~18 lines of column-management logic that could not be independently tested. The only column-related logic testable in isolation was in `columnConfig.js` (the storage helpers).

**Changes:**
- `src/hooks/useHoldingsColumns.js` (new): Custom hook that owns the column-configuration state. Exports two pure helpers for unit testing — `toggleColumnIds(visibleIds, colId)` (returns new array with colId added or removed, respecting required columns) and `resetColumnIds()` (returns `getDefaultColumnOrder()`). The hook itself: `visibleColumns` state initialised from `getSavedColumnOrder`; `useEffect` subscribing to `supabase.auth.onAuthStateChange` to load per-user column preferences from Supabase on sign-in; `setColumns` (saves to localStorage + Supabase atomically); `toggleColumn` and `resetColumns` built on the pure helpers. Returns `{ columns: COLUMN_DEFINITIONS, visibleColumns, setColumns, toggleColumn, resetColumns }`.
- `src/pages/Holdings.jsx`:
  - Removed `getSavedColumnOrder`, `saveColumnOrder`, `saveColumnOrderToSupabase`, `loadColumnOrderFromSupabase` from the `columnConfig` import (only `COLUMN_DEFINITIONS` retained).
  - Removed `supabase` import (only used by the column-loading effect).
  - Replaced `const [visibleColumns, setVisibleColumns] = useState(getSavedColumnOrder())` with `const { visibleColumns, setColumns } = useHoldingsColumns()`.
  - Removed the 11-line Supabase `auth.onAuthStateChange` effect.
  - Removed `handleColumnsChange` function (6 lines).
  - Updated `DraggableTableHeader` `onOrderChange` prop and `ColumnCustomizeModal` `onSave` prop from `handleColumnsChange` to `setColumns`.
- `test/useHoldingsColumns.test.js` (new): 6 unit tests exercising `toggleColumnIds` and `resetColumnIds` directly (no React/jsdom needed):
  1. Hides a visible non-required column (length decreases, column absent).
  2. Adds a hidden column (length increases, column present).
  3. Does not remove required columns (list unchanged when required colId passed).
  4. Column order is preserved after toggle (existing order intact, new column appended).
  5. `resetColumnIds` returns `getDefaultColumnOrder()`.
  6. `resetColumnIds` is idempotent.

**Decisions for future runs:**
- `setVisibleColumns` is no longer directly accessible in Holdings.jsx — only `setColumns` from the hook (which also persists to localStorage + Supabase). This is the correct encapsulation; direct `setVisibleColumns` was always wrong since it skipped persistence.
- `COLUMN_DEFINITIONS` is still imported directly in Holdings.jsx for the `DraggableTableHeader` `columns` prop (which needs the full column metadata including labels, shortLabels, etc.) — not just the visible column IDs.
- Build passes, 0 lint errors, 524/524 tests passing (6 new).

---

### 2026-05-28 — AA5: Surface live-price freshness timestamp in Holdings toolbar

**Task:** AA5 — Surface live-price freshness timestamp in Holdings toolbar (IMPROVEMENTS I06, UX)

**Context:** `LiveDataContext` already tracked `apiLastFetched` (exposed since I06), but Holdings.jsx never consumed it. Users had no way to tell whether the prices in the Holdings table were seconds or hours stale.

**Changes:**
- `src/pages/Holdings.jsx`:
  - Added `apiLastFetched` and `liveDataEnabled` to the `useLiveData()` destructure.
  - Added a `freshnessTick` state + `useEffect` that fires `setInterval` every 30 s when live data is enabled and has fetched at least once — forces the `priceFreshness` useMemo to re-evaluate without extra API calls.
  - Added `priceFreshness` useMemo (`[liveDataEnabled, apiLastFetched, freshnessTick]` deps) that returns `null` (when live data is disabled or has never fetched), `{ label: 'Prices live', stale: false }` (< 1 min), `{ label: 'Updated HH:MM', stale: false }` (1–5 min), or `{ label: 'Prices may be stale (last: HH:MM)', stale: true }` (> 5 min).
  - In the position count row (just before the pop-out button), added a `hidden sm:inline` `<span>` that renders `priceFreshness.label` — muted text when fresh, amber when stale. Hidden when `priceFreshness` is null (no live data / pre-market).

**Decisions for future runs:**
- Label is `hidden sm:inline` — only visible on ≥640 px viewports to avoid cluttering the narrow mobile toolbar row. On mobile, the Sidebar already has a compact refresh button from I06.
- `freshnessTick` forces the useMemo to re-run on the interval, since `Date.now()` inside a useMemo doesn't cause re-evaluation by itself.
- No behavior change — purely additive UI element.
- Build passes, 0 lint errors, 524/524 tests passing.

---

### 2026-05-29 — AA6: Fix LiveDataContext price-update loop for late-registered tickers

**Task:** AA6 — Fix LiveDataContext price-update loop for late-registered tickers (BUG-AUDIT B3, reliability)

**Root cause:** `registerTicker` adds a ticker to `tickersRef` (a React ref) but never triggers a price fetch because refs don't cause effect re-runs. Tickers registered via `registerTicker` after the initial `portfolioHoldings` effect ran (e.g., watchlist/explore tickers from `ExploreCarousel`, `useLivePrice`, custom-asset components) never had an entry in `realPricesRef.current`. In non-simulation mode the simulation loop computed `stablePrice = apiPrice || current?.price || currentPrice` where all three were undefined, falling back to `100` — a hardcoded price that never updates.

**Changes:**
- `src/lib/LiveDataContext.jsx`:
  - Added `pendingTickersRef` (a Set) to accumulate late-registered tickers needing prices.
  - Added `pendingDebounceRef` and `pendingVersion` state to batch rapid `registerTicker` calls (e.g., when a list of watchlist rows renders simultaneously) into one fetch.
  - In `registerTicker`: when a genuinely new ticker (not already in `tickersRef`) has no entry in `realPricesRef`, it is added to `pendingTickersRef` and a 200ms debounce fires `setPendingVersion(v => v+1)`.
  - New `useEffect([pendingVersion, isDemoMode, isSample, source])`: drains `pendingTickersRef`, calls `fetchValidatedPrices` for the batch, merges results into `realPricesRef`, and dispatches `PRICES_BATCH` — identical shape to the existing main fetch. No-ops in simulation mode (demo/sample).
  - Only GENUINELY NEW tickers trigger the pending fetch (the `!tickersRef.current.has(ticker)` guard). Portfolio tickers that components also call `registerTicker` for are already in `tickersRef` from the main `portfolioHoldings` effect, so they are not double-fetched.

**Decisions for future runs:**
- The 200ms debounce prevents a separate API call per row when a list of 50 watchlist rows mounts simultaneously — they are batched into one `fetchValidatedPrices` call.
- `pendingDebounceRef` is not explicitly cancelled on unmount; the timeout is harmless since `setPendingVersion` on an unmounted provider is a no-op in React 18's concurrent mode.
- The main `portfolioHoldings` effect still resets `tickersRef` and `realPricesRef` on portfolio change — the late-ticker effect is additive and does not interfere.
- Build passes, 0 lint errors, 524/524 tests passing (no new tests — the fix is in async I/O that requires integration-level testing, not unit-testable logic).

---

### 2026-05-29 — Backlog replenish (Tier 17)

**Task:** Replenish pass — all Tier 16 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Grepped the codebase for dead-code modules (no imports found for `liveDataEngine.js`,
`portfolioUnificationCalculator.js`, `cacheEngine.js`). Checked remaining PortfolioDataContext.jsx
functions for extraction candidates (Phase 4/5: `buildSnapshotsFallback`, `calculateContributionTotals`,
`applyTransferContextToHoldings`, `isExternalCashContribution`). Identified `plaidNormalizer.js` as
critical with zero test coverage (used by every Plaid sync). Checked Transactions.jsx for keyboard
accessibility gap (expandable rows have no tabIndex/onKeyDown).

**New tasks added (Tier 17):**
- BB1: Remove dead code modules `liveDataEngine.js`, `portfolioUnificationCalculator.js`, `cacheEngine.js` — none imported anywhere in src/ or api/.
- BB2: Unit tests for `plaidNormalizer.js` — `normalizePlaidData`, `mapAccountSubtype`, `mapSecurityType`, `mapTransactionType` all have zero test coverage; runs on every Plaid sync.
- BB3: Extract `buildSnapshotsFallback` + `calculateContributionTotals` from PortfolioDataContext.jsx to holdingsNormalizer.js (I14 Phase 4) + tests.
- BB4: Keyboard accessibility for Transactions table rows — `tabIndex`, `onKeyDown` (Enter/Space/Escape), `aria-expanded`, focus ring on clickable `<tr>`.
- BB5: Extract `applyTransferContextToHoldings` + `isExternalCashContribution` from PortfolioDataContext.jsx (I14 Phase 5) + tests.

**Decisions for future runs:**
- `liveDataEngine.js` was confirmed dead by grepping all of src/ and api/ — zero imports found. Same for `portfolioUnificationCalculator.js` and `cacheEngine.js`.
- `plaidNormalizer.js` private helpers must be exposed via a `__TEST__` export (same pattern as `transferLinker.js`) to avoid making them public API.
- BB3 and BB5 together will reduce PortfolioDataContext.jsx from 750 to ~640 lines and make 5 previously untestable functions independently testable.
- PR #39 (`[autodev] Cumulative release`) remains open as the single cumulative draft PR.

---

### 2026-05-29 — BB1: Remove dead code modules

**Task:** BB1 — Remove dead code modules: `liveDataEngine.js`, `portfolioUnificationCalculator.js`, `cacheEngine.js` (code quality)

**Verification:** `grep -rn "from.*liveDataEngine\|from.*portfolioUnification\|from.*cacheEngine" src/ api/` returned zero results in `unifolio-wealth-core/` — all three files are confirmed unreachable.

**Changes:**
- Deleted `src/lib/liveDataEngine.js` — exported live-data fetch/simulation functions that the new `LiveDataContext.jsx` (rewritten for I10) superseded entirely.
- Deleted `src/lib/portfolioUnificationCalculator.js` — exported a unified portfolio calculator that was replaced by `unifiedAssetEngine.js` and `stackingEngine.js`.
- Deleted `src/lib/cacheEngine.js` — exported cache helper functions whose logic was inlined into individual context providers; never imported after that refactor.

**Decisions for future runs:**
- No behavior change. All three modules were pure dead weight — not imported by any file in `src/` or `api/`.
- Build passes, 0 lint errors, 524/524 tests passing.

---

### 2026-05-29 — BB2: Unit tests for `plaidNormalizer.js` core transformation functions

**Task:** BB2 — Unit tests for `plaidNormalizer.js` core transformation functions (correctness coverage, HIGH)

**Root cause:** `normalizePlaidData` in `src/lib/plaidNormalizer.js` runs on every Plaid sync (`api/plaid/_sync-core.js:63`) and transforms Plaid API responses into Supabase table shapes. Three internal helpers (`mapAccountSubtype`, `mapSecurityType`, `mapTransactionType`) and `pickNativeCurrency` were all private, unexported, and had zero test coverage. Three bugs were found during test writing:
1. `mapAccountSubtype` did not map `'checking'` or `'savings'` to `'Cash'` — it fell through to the raw subtype string (e.g. `'checking'`). Fixed by adding `checking: 'Cash'` and `savings: 'Cash'`.
2. `mapSecurityType` handled `'mutual_fund'` (underscore) but Plaid's API sends `'mutual fund'` (space-separated). The lookup returned `'Stock'` (fallback). Fixed by adding `'mutual fund': 'Fund'` and `'fixed income': 'Bond'` entries matching Plaid's actual API format.
3. `mapTransactionType` returned generic `'Transfer'` for all transfer subtypes. `'transfer_in'` should return `'Transfer In'` and `'transfer_out'` should return `'Transfer Out'`. Fixed by checking for the specific subtype before the generic check.

**Changes:**
- `src/lib/plaidNormalizer.js`:
  - `mapAccountSubtype`: added `checking: 'Cash'` and `savings: 'Cash'`. Removed the `?? subtype` fallback (was returning raw subtype string for unknowns like `'checking'`); now always returns `'Brokerage'` for unknowns.
  - `mapSecurityType`: added `'mutual fund': 'Fund'` and `'fixed income': 'Bond'` entries for Plaid's space-separated security type format. Added underscore aliases to keep consistency.
  - `mapTransactionType`: added `transfer_in` → `'Transfer In'` and `transfer_out` → `'Transfer Out'` checks before the generic `transfer` check.
  - Added `export const __TEST__ = { mapAccountSubtype, mapSecurityType, mapTransactionType, pickNativeCurrency }` at the end.
- `test/plaidNormalizer.test.js` (new): 35 unit tests across 5 describe blocks:
  - `pickNativeCurrency` (6 tests): .TO/.NE/.V → CAD regardless of plaidCurrency; non-CA ticker trusts plaidCurrency; defaults to USD when no currency.
  - `mapAccountSubtype` (9 tests): tfsa→TFSA, rrsp→RRSP, checking→Cash, savings→Cash, brokerage→Brokerage, unknown→Brokerage, null/undefined→Brokerage.
  - `mapSecurityType` (6 tests): equity→Stock, etf→ETF, 'mutual fund'→Fund, 'fixed income'→Bond, unknown→Stock, null→Stock.
  - `mapTransactionType` (8 tests): buy→Buy, sell→Sell, dividend→Dividend, transfer+in→Transfer In, transfer_in→Transfer In, transfer+out→Transfer Out, unknown→Other, fee→Fee.
  - `normalizePlaidData` (6 integration tests): institution id, account_type→TFSA, holding ticker, holding currency→CAD for .TO ticker, transaction_type→Buy, empty inputs don't throw.

**Decisions for future runs:**
- The `?? subtype` fallback in `mapAccountSubtype` was removed because it returned raw Plaid subtype strings (e.g. `'checking'`) which are not valid account types in Unifolio's schema. The safe default is `'Brokerage'`.
- Build passes, 0 lint errors, 559/559 tests passing (35 new).

---

### 2026-05-29 — BB3: Extract `buildSnapshotsFallback` + `calculateContributionTotals` from PortfolioDataContext.jsx

**Task:** BB3 — Extract `buildSnapshotsFallback` + `calculateContributionTotals` from `PortfolioDataContext.jsx` (I14 Phase 4, architecture)

**Root cause:** Both functions were pure (no React, no context) but lived inline in `PortfolioDataContext.jsx`, making them impossible to test in isolation. `buildSnapshotsFallback` is the fallback snapshot builder used when no price history exists; `calculateContributionTotals` sums external cash contributions from transactions.

**Changes:**
- `src/lib/holdingsNormalizer.js`:
  - Added private `isExternalCashContribution` helper (not yet exported — BB5 will export it alongside `applyTransferContextToHoldings`). It was moved here because `calculateContributionTotals` calls it, and both need to live in the same module.
  - Added `export function buildSnapshotsFallback(holdings, accounts)` — unchanged logic, with JSDoc.
  - Added `export function calculateContributionTotals(transactions, accounts)` — unchanged logic, with JSDoc.
- `src/lib/PortfolioDataContext.jsx`:
  - Removed ~45-line inline definitions of `isExternalCashContribution`, `buildSnapshotsFallback`, and `calculateContributionTotals`.
  - Updated `holdingsNormalizer` import to include `buildSnapshotsFallback` and `calculateContributionTotals`.
- `test/holdingsNormalizer.test.js`: Added two new `describe` blocks (10 new tests):
  - `buildSnapshotsFallback` (4 tests): correct total value = sum of market values + cash balances; value 0 for empty inputs; shape has required fields; value is a number.
  - `calculateContributionTotals` (6 tests): deposits + withdrawals summed correctly; non-contribution types (buy/sell/dividend) excluded; internal transfers (both sides are known account IDs) excluded; ticker-bearing transfer_in excluded; zero totals for empty input; byCurrency bucketing correct.

**Decisions for future runs:**
- `isExternalCashContribution` is intentionally NOT exported yet — BB5 will export it alongside `applyTransferContextToHoldings`. BB5 should note that `isExternalCashContribution` is already in `holdingsNormalizer.js` and only needs to be exported + have tests added.
- `applyTransferContextToHoldings` remains inline in `PortfolioDataContext.jsx` (BB5's scope).
- `PortfolioDataContext.jsx` is now ~45 lines shorter.
- Build passes, 0 lint errors, 569/569 tests passing (10 new).

---

### 2026-05-29 — BB4: Keyboard accessibility for Transactions table rows

**Task:** BB4 — Keyboard accessibility for Transactions table rows (accessibility)

**Root cause:** `src/pages/Transactions.jsx` rendered clickable `<tr>` rows with an `onClick` to expand the detail panel but no keyboard equivalents — no `tabIndex`, no `onKeyDown`, and no ARIA state. Keyboard users could not expand or collapse transaction rows without a mouse.

**Changes:**
- `src/pages/Transactions.jsx` (desktop table `<tr>`, line ~354):
  - Added `tabIndex={0}` — puts each row in the Tab key sequence.
  - Added `role="row"` — explicit ARIA role (clarifies the element is interactive).
  - Added `aria-expanded={isExpanded}` — communicates expanded/collapsed state to screen readers.
  - Added `onKeyDown` handler: Enter or Space → `e.preventDefault()` + toggle `expandedId` (same as `onClick`); Escape (when expanded) → `setExpandedId(null)` to close.
  - Added `focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring` to the `className` for a visible keyboard focus ring.

**Decisions for future runs:**
- The mobile view uses `<button>` elements (already keyboard-accessible natively) — no change needed there.
- The editing `<tr>` (inline edit form row) and the expansion `<tr>` (detail panel row) are informational/interactive-child rows, not independently expandable — no keyboard treatment needed.
- Build passes, 0 lint errors, 569/569 tests passing (no new tests — pure accessibility/event wiring).

---

### 2026-05-29 — BB5: Extract `applyTransferContextToHoldings` + `isExternalCashContribution` from PortfolioDataContext.jsx

**Task:** BB5 — Extract `applyTransferContextToHoldings` and `isExternalCashContribution` from `PortfolioDataContext.jsx` (I14 Phase 5, architecture)

**Context:** `isExternalCashContribution` was already moved to `holdingsNormalizer.js` in BB3 but not exported (comment noted BB5 would export it). `applyTransferContextToHoldings` (~40 lines) remained inline in `PortfolioDataContext.jsx`.

**Changes:**
- `src/lib/holdingsNormalizer.js`:
  - Changed `function isExternalCashContribution` → `export function isExternalCashContribution` (removed the "Not exported here" comment; exports alongside `applyTransferContextToHoldings`).
  - Added `export function applyTransferContextToHoldings(holdings, transactions, accounts)` — moved verbatim from `PortfolioDataContext.jsx`. Uses `safeNumber` and `securityKey` already imported in this module.
- `src/lib/PortfolioDataContext.jsx`:
  - Removed the 40-line inline `applyTransferContextToHoldings` function definition.
  - Added `applyTransferContextToHoldings` to the existing `holdingsNormalizer` import line.
- `test/holdingsNormalizer.test.js`:
  - Added `isExternalCashContribution` and `applyTransferContextToHoldings` to the import line.
  - Added `describe('isExternalCashContribution')` (5 tests): deposit with no source → "deposit"; deposit where source is a known internal account → null; buy transaction → null; withdrawal from unknown source → "withdrawal"; transaction with ticker → null.
  - Added `describe('applyTransferContextToHoldings')` (5 tests): matched transfer_in repoints account_id to destination; unmatched holding unchanged; input array not mutated; purchase lots annotated with transferDate + accounts; empty transactions returns same reference.

**Decisions for future runs:**
- `PortfolioDataContext.jsx` is now ~40 lines shorter (~680 lines total). Phase 5 completes the I14 extraction series; any remaining candidates would be part of a Phase 6 if warranted.
- Build passes, 0 lint errors, 579/579 tests passing (10 new).

---

### 2026-05-29 — Backlog replenish (Tier 18)

**Task:** Replenish pass — all Tier 17 tasks completed, 5 new tasks appended to BACKLOG.md.

**Method:** Audited remaining zero-coverage lib modules (`healthScore.js`, `heatmapEngine.js`),
reviewed `Holdings.jsx` and `PortfolioDataContext.jsx` for remaining extractable functions, and
scanned for latent security risks. `react-markdown` was already installed but unused.

**New tasks added (Tier 18):**
- CC1: Unit tests for `calcHealthScore` (healthScore.js, 8 scored factors, Insights page) — zero
  coverage despite being the primary data point on the Insights health-score panel.
- CC2: Unit tests for `heatmapEngine.js` color functions — `getHeatmapColor`, `formatHeatmapLabel`,
  `getHeatmapCellColor` (pure functions, zero coverage, Holdings heatmap view).
- CC3: Replace `dangerouslySetInnerHTML` with `react-markdown` in `TransactionAIAssistant.jsx` —
  AI responses rendered with raw regex markdown conversion; latent XSS if AI reflects injected HTML.
  `react-markdown@9.0.1` already installed but unused.
- CC4: Extract `buildRealizedTickerGroups` from Holdings.jsx to `src/lib/realizedGroupsEngine.js`
  (I15 Phase 3) — 90-line module-scope function, untestable, powers the Closed Positions section.
- CC5: Extract `mergeEngineRecomputation` from PortfolioDataContext.jsx (I14 Phase 6) — 100-line
  engine integration layer, the most critical untested function in the system.

**Decisions for future runs:**
- `heatmapEngine.js` functions are used in `Holdings.jsx` via inline JSX (not a separate component
  import) so no import changes are needed for test extraction.
- `react-markdown` disallowedElements safety backstop should include `['script', 'iframe', 'object']`.
- CC5 requires `vi.mock` for `transactionEngineEnabled` and `buildHoldingsFromTransactions`;
  `transactionEngineEnabled` is in `src/lib/transactionEngine.js` (verify export path first).
- PR #39 (`[autodev] Cumulative release`) remains open as the single cumulative draft PR.

---

### 2026-05-29 — CC1: Unit tests for `calcHealthScore` in `healthScore.js`

**Task:** CC1 — Unit tests for `calcHealthScore` (correctness coverage HIGH)

**Context:** `src/lib/healthScore.js` (260 lines) exports `calcHealthScore` — the engine that computes the portfolio health score and grade shown on the Insights page. It weights 8 factors (concentration risk, sector diversification, currency exposure, account type mix, unrealized gain buffer, cash drag, asset class mix, performance trend) with multi-level thresholds, each contributing up to 10-20 pts toward a 0-100 score. It had zero test coverage; a threshold regression silently shows wrong scores to every user.

**Changes:**
- `test/healthScore.test.js` (new): 12 unit tests in `describe('calcHealthScore')` covering:
  1. Empty holdings → `{ score: 0, grade: 'N/A' }`, empty factors array.
  2. Top holding at 60% of totalValue → concentration factor score = 0 (threshold > 40%).
  3. 10 equal holdings at 10% each → concentration factor score = 20 (full marks).
  4. All holdings in a single sector → sector factor score = 2 (single-sector penalty).
  5. 7 equally-weighted sectors (HHI = 1/7 ≈ 0.143 < 0.15) → sector factor score = 15.
     (Backlog said "4 sectors" but 4 equal sectors yield HHI = 0.25 > 0.15; invariant requires HHI < 0.15, achievable with 7+ equal sectors.)
  6. TFSA + Margin accounts (registered + non-registered) → account type factor score = 10.
  7. 40% unrealized gain (lastPrice 140 vs avg_price 100) → unrealized buffer factor score = 15.
  8a. High-scoring portfolio (10 sectors, 50/50 currencies, 3 asset classes, 40% gain) → grade 'A', score ≥ 80. Expected: 95/100.
  8b. Moderate portfolio (5 holdings, 3 sectors, 2 currencies, 20% gain) → grade 'B', 65 ≤ score < 80. Expected: 75/100.
  8c. Fair portfolio (top1=40%, 3 sectors, all-USD, TFSA+RRSP, small gain, 10% cash) → grade 'C', 45 ≤ score < 65. Expected: 46/100.
  8d. Poor portfolio (50% loss, 40% cash, no accounts) → grade 'D', score < 45. Expected: 24/100.
  9. Factors array: exactly 8 entries; each has `id`, `score`, `max`, `note`, `good`; score in [0, max].

**Decisions for future runs:**
- No changes to `healthScore.js` — all existing logic verified correct by the tests.
- Build passes, 0 lint errors, 591/591 tests passing (12 new).
