# CLAUDE.md — Unifolio

Source of truth for anyone (human or AI) working in this repo. Claude Code loads
this automatically every session. Keep it lean and current.

## ⚠️ Reminder for the owner's next chat

Before other work: **remind the owner to build the Playwright visual feedback
loop** for UI tasks — screenshot the rendered app → critique the screenshots →
refine, so UI work is verified visually instead of built blind. Open question
to settle with them: local headless Chromium vs. screenshotting the Vercel
preview URL (the run environment had browser-availability limits). Remove this
section once the loop is built.

## What Unifolio is

A premium cross-border wealth platform for Canadians and dual-currency investors
who hold fragmented assets across multiple brokerages, registered account types,
and currencies. It aggregates *and* analyzes — ETF look-through, CDR-aware
holdings, FIFO tax math — not a budgeting app, not a trading app.

Quality bar: institutional-grade. Money math correctness is non-negotiable.

## Repo layout

```
unifolio/
├── unifolio-wealth-core/   React app (Vite + Base44) — the product
├── obsidian-unifolio/      Obsidian plugin — planning/memory workspace
├── .claude/agents/         Specialist sub-agents (see below)
└── CLAUDE.md               This file
```

## Commands

Run inside `unifolio-wealth-core/`:

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint (`lint:fix` to autofix) |
| `npm run typecheck` | `tsc -p ./jsconfig.json` |
| `npm run plaid:smoke` | Plaid sandbox smoke test |

Always run `lint` and `typecheck` before reporting frontend work done.

## Architecture

- **Frontend:** React 18 + Vite, Tailwind, Radix UI (shadcn-style primitives in
  `src/components/ui/`), Framer Motion, Recharts, three.js.
- **Backend/data:** Base44 SDK (`@base44/sdk`) for entities; Supabase
  (`@supabase/supabase-js`).
- **State:** React Context providers — `PortfolioDataContext`, `LiveDataContext`,
  `CurrencyContext`, `PrivacyContext`, `ThemeContext`, `AuthProvider` — plus
  TanStack Query. Provider nesting order is documented in `docs/PAGES.md`.
- **Routing:** `react-router-dom`.
- **Integrations:** Plaid (`api/plaid/*` serverless functions), Finnhub (security
  resolution at import), Yahoo Finance (prices via `src/lib/stockApi.js`), Bank of
  Canada Valet (FX rates). Payments via Stripe. Deployed on Vercel.

### Core engines (`src/lib/`)

- `transactionEngine.js` — deterministic FIFO reconstruction of every holdings
  figure from raw transactions. Opt-in; legacy `enrichHoldingsWithMarketData` is
  still the default load path (`PortfolioDataContext.jsx`).
- `exportEngine.js` — CSV / JSON backup export.
- `stackingEngine.js` — merges the same security held across multiple accounts.
- `etfEquivalenceMap.js` — groups cross-market ETFs (VOO ↔ VFV.TO → "S&P 500").
- `cdrRegistry.js` / `listingResolver.js` — Canadian Depositary Receipt detection.
- `securityIdentity.js` — the security-identity graph that powers Insights.

## Domain concepts

- **Registered accounts:** TFSA, RRSP, RESP, RDSP, FHSA, LIRA, Margin, Cash, Joint.
- **CDR:** a US stock held as a CIBC Canadian Depositary Receipt — different
  ticker, same underlying. Must roll up to the underlying for true exposure.
- **ETF look-through / stacking:** true exposure = direct holdings + holdings via
  ETFs; identical positions stack across accounts.
- **Multi-currency:** every figure has a `*_native` and `*_base` value. NEVER sum
  values across currencies without FX conversion.
- **FIFO lots / ACB:** cost basis is lot-tracked; tax math uses Adjusted Cost Base.

## Conventions

- Pages in `src/pages/`, feature components in `src/components/<area>/`, shared
  primitives in `src/components/ui/`.
- Data fields are `snake_case` (`account_type`, `market_value`); some legacy
  camelCase fallbacks exist — read both (`h.position ?? h.quantity`).
- Describe UI issues with the `docs/PAGES.md` vocabulary: `<route> / <section>`.
- Holdings column math is specified in `docs/HOLDINGS_MATH.md` — match it exactly.
- Comments only when the WHY is non-obvious. No narration.

## Known issues / watch-outs

- Base44 SDK 404 / null-entity errors — guard every entity read (see the
  `listEntity` pattern in `src/pages/DebtsAndBalances.jsx`).
- Stale realtime refresh — lives in `LiveDataContext`.
- Routing and deployment inconsistencies surface intermittently.
- `transactionEngine.js` is verified but not yet the default — see
  `docs/HOLDINGS_MATH.md` §16 for the cutover plan.

## Sub-agents

Specialist agents in `.claude/agents/` — delegate to them for focused work:

- `cto` — architecture, scalability, security, reliability
- `product` — onboarding, retention, flows, prioritization
- `design` — visual hierarchy, motion, polish, responsiveness
- `qa` — edge cases, regressions, state/sync bugs
- `performance` — render cost, bundle size, async bottlenecks
- `review` — brutally honest critique of changes (read-only)
