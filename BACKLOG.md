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
- `npm run lint` and `npm run typecheck` must pass before a PR is opened.
- Draft PRs only. Never merge. Never push broken code.
- If a task is ambiguous, risky, or needs a human — mark it `[~]` and stop.

---

## Tier 1 — Safe hardening (low risk, merge fast)

- [ ] **T01 — Replace the Base44 boilerplate README.**
  `unifolio-wealth-core/README.md` still says "Welcome to your Base44 project."
  Write a real README: what Unifolio is, prerequisites, env vars, the
  dev/build/lint/typecheck commands, and the `src/` layout. No Base44 boilerplate.

- [ ] **T02 — Add `unifolio-wealth-core/.env.example`.**
  Grep `import.meta.env.VITE_` across `src/` for every env var the app reads.
  List each in `.env.example` with a one-line comment. No real secret values.

- [ ] **T03 — ESLint cleanup.**
  Run `npm run lint`. Fix only mechanical issues (unused imports/vars, etc.).
  Zero behavior change. Goal: a materially cleaner lint run.

- [ ] **T04 — Dead-code sweep.**
  Remove the dead `base44.functions.invoke` comment in `src/lib/aiReports.js`
  and any unused imports/exports lint flags. Tightly scoped.

- [ ] **T05 — Console-noise cleanup.**
  Remove stray debug `console.log` calls in `src/`. Keep intentional
  `console.warn` / `console.error`.

- [ ] **T06 — Loading & empty states for `src/pages/Performance.jsx`.**
  Ensure a proper loading state and a graceful empty state (no blank flash
  before data resolves). One file only.

## Tier 2 — Known-issue hardening (medium risk, review carefully)

- [ ] **T07 — Entity-read guards.**
  Audit Supabase/entity reads in `src/lib/*Context.jsx` and pages for access
  that can throw on a null/404 response. Apply a consistent try/catch →
  safe-default pattern (model it on `DebtsAndBalances.jsx`'s `listEntity`).

- [ ] **T08 — Memoize `PortfolioDataContext.jsx`.**
  Ensure the context `value` is wrapped in `useMemo` and expensive derived
  data is memoized, to cut re-renders. No behavior change.

- [ ] **T09 — Currency-formatting consistency.**
  Find places rendering money without the shared `formatCurrency` helper
  (`src/components/shared/ValueDisplay`). Route them through it.

- [ ] **T10 — Error boundary coverage.**
  Confirm `ErrorBoundary` wraps route content so one page crash can't
  white-screen the app. Add coverage if missing.

- [ ] **T11 — Stale realtime refresh — investigate `LiveDataContext`.**
  Investigate the stale-refresh issue. If the fix is clear and contained,
  make it. If it isn't obvious, write up findings in the PR body and mark
  this `[~]` — do not guess at realtime logic.

## Tier 3 — Base44 removal (staged)

- [ ] **T12 — Confine the Base44 client.**
  Confirm only `DebtsAndBalances.jsx` and `PredictionMarkets.jsx` import
  `@/api/base44Client`. Ensure the client isn't loaded app-wide for users
  who never open those pages (lazy-load if it is).

- 🚧 **BLOCKED — T13 — Debts + Prediction Markets data backend.**
  Both pages read from dead Base44 entities. Waiting on the owner's decision:
  migrate to Supabase, or remove the pages. Do not start until this line is
  edited to remove BLOCKED.

- 🚧 **BLOCKED — T14 — Final Base44 teardown (depends on T13).**
  Delete `base44Client.js`, `app-params.js`, the `base44/` directory; remove
  `@base44/sdk` + `@base44/vite-plugin` from `package.json` and `vite.config.js`;
  drop `VITE_BASE44_*` env usage. Done when `grep -ri base44 src api` is empty
  and the app still builds.

## Tier 4 — Performance & polish (higher review burden)

- [ ] **T15 — Lazy-load heavy routes.**
  `three`, `recharts`, `react-quill`, `react-leaflet` are heavy. Code-split the
  routes/widgets that use them with `React.lazy` + `Suspense`. Verify each
  route still works.

- [ ] **T16 — Accessibility pass on sidebar + topbar.**
  Keyboard navigation, visible focus rings, and `aria-label`s on icon-only
  controls in `src/components/layout/`. No visual regressions.
