# Unifolio

Unifolio is a premium cross-border wealth platform for Canadian and
dual-currency investors. It aggregates fragmented assets across multiple
brokerages, registered account types, and currencies — then analyzes them.

Key capabilities:

- **Multi-brokerage portfolio aggregation** — connect or import accounts from
  many institutions into a single, unified view.
- **Holdings** — a searchable, sortable, filterable position table with
  lot-level cost basis and per-account stacking.
- **ETF X-Ray look-through** — see your true exposure once every fund you hold
  is decomposed into its underlying holdings, including overlap detection.
- **Canadian tax reporting** — capital gains, dividends, Adjusted Cost Base
  (ACB), superficial-loss detection, and T5008 CSV export.

Unifolio is an aggregation and analysis tool — not a budgeting app and not a
trading app. Money-math correctness is held to an institutional-grade bar.

## Tech stack

- **Frontend:** React 18 + Vite, Tailwind CSS, Radix UI primitives, Framer
  Motion, Recharts, three.js.
- **Backend / data:** Supabase (`@supabase/supabase-js`) for persistence and
  auth.
- **State:** React Context providers plus TanStack Query.
- **Routing:** `react-router-dom`.
- **Integrations:** Plaid (account linking), Finnhub (security resolution),
  FRED (economic data), Stripe (payments). Deployed on Vercel.

## Prerequisites

- **Node.js 18+** (Node 22 LTS recommended).
- **npm** (ships with Node).

## Local setup

All commands are run from the `unifolio-wealth-core/` directory.

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file
cp .env.example .env.local
#    then fill in the values (see "Environment variables" below)

# 3. Start the dev server
npm run dev
```

The dev server prints a local URL (default `http://localhost:5173`).

## Environment variables

Copy `.env.example` to `.env.local` and provide values for each variable.
`.env.local` is git-ignored and should never be committed.

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Supabase anonymous (public) API key. |
| `VITE_FINNHUB_API_KEY` | Finnhub API key — used for security resolution at import. |
| `VITE_FRED_API_KEY` | FRED (Federal Reserve Economic Data) API key. |

See [`.env.example`](./.env.example) for the canonical, up-to-date list.

## npm scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the Vite development server. |
| `npm run build` | Produce an optimized production build. |
| `npm run lint` | Run ESLint across the project. |
| `npm run typecheck` | Type-check the project (`tsc -p ./jsconfig.json`). |
| `npm run preview` | Serve the production build locally for a final check. |

Run `lint` and `typecheck` before considering frontend work complete.

## Project layout

```
unifolio-wealth-core/
├── api/                 Serverless functions (deployed on Vercel)
│   ├── plaid/           Plaid link tokens, exchange, sync, webhook, disconnect
│   ├── account/         Account data operations (e.g. delete-all)
│   ├── audit/           Audit-log writes
│   ├── chart.js         Chart data endpoint
│   └── yquote.js        Market-quote proxy endpoint
├── docs/                Project documentation (see PAGES.md)
└── src/
    ├── pages/           Top-level route views (Dashboard, Holdings, Tax, ...)
    ├── components/      Feature components, grouped by area; shared UI
    │                    primitives live in components/ui/
    ├── lib/             Core engines, context providers, and utilities
    │                    (tax math, ETF look-through, FX, CDR registry, ...)
    ├── hooks/           Reusable React hooks
    └── utils/           Small shared helpers
```

The `api/` directory holds the serverless functions that back integrations such
as Plaid account linking and market-data proxying.

For a section-by-section map of every page, see
[`docs/PAGES.md`](./docs/PAGES.md).
