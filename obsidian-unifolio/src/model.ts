// The Unifolio "map" — every arm of the product, its status, and seed ideas.
// This is the single source of truth the scaffold and canvas builders read from.

export type BranchStatus = "live" | "building" | "planned";
export type BranchCategory = "product" | "platform" | "growth";

export interface Branch {
  id: string;
  name: string;
  icon: string;
  category: BranchCategory;
  tagline: string;
  status: BranchStatus;
  surface: string;
  features: string[];
  ideas: string[];
  dependsOn: string[];
}

export interface CategoryMeta {
  label: string;
  /** Obsidian canvas preset colour: "1".."6". */
  color: string;
}

export const CATEGORIES: Record<BranchCategory, CategoryMeta> = {
  product: { label: "Product Surfaces", color: "5" },
  platform: { label: "Platform & Data", color: "4" },
  growth: { label: "Business & Growth", color: "6" },
};

export const STATUS_META: Record<BranchStatus, { icon: string; label: string }> = {
  live: { icon: "🟢", label: "Live" },
  building: { icon: "🟡", label: "Building" },
  planned: { icon: "⚪", label: "Planned" },
};

export const BRANCHES: Branch[] = [
  {
    id: "core",
    name: "Core Wealth App",
    icon: "🧭",
    category: "product",
    tagline: "One live view of every account, holding and dollar.",
    status: "live",
    surface: "unifolio.ca",
    features: [
      "Dashboard — KPIs, portfolio chart, allocation donuts, top movers",
      "Holdings — lots, heatmaps, draggable columns, custom assets",
      "Accounts — registered account types (TFSA/RRSP/FHSA/RESP/LIRA…)",
      "Performance — returns vs benchmarks and CPI, monthly breakdown",
      "Transactions — buys/sells/transfers/dividends with tax export",
    ],
    ideas: [
      "Net-worth widget for the mobile home screen",
      "User-customisable dashboard layouts",
    ],
    dependsOn: ["import"],
  },
  {
    id: "insights",
    name: "Insights (ETF X-Ray)",
    icon: "🔬",
    category: "product",
    tagline: "See your true exposure once we look through every fund you hold.",
    status: "live",
    surface: "unifolio.ca/insights",
    features: [
      "ETF look-through to underlying constituents",
      "True exposure — direct holdings + holdings via ETFs",
      "Fund overlap detection between funds you own",
      "Concentration warnings above 8%",
      "Portfolio health score 0–100 with factor breakdown",
    ],
    ideas: [
      "Factor exposure view (value / growth / momentum)",
      "Geographic look-through world map",
    ],
    dependsOn: ["core"],
  },
  {
    id: "tax",
    name: "Tax Engine",
    icon: "🧾",
    category: "product",
    tagline: "Canadian tax intelligence — not just a number on a page.",
    status: "live",
    surface: "unifolio.ca/tax",
    features: [
      "Adjusted Cost Base (ACB) per security across all accounts",
      "Automatic superficial-loss detection",
      "Capital gains with the 50% inclusion rate",
      "Dividend income tracking",
      "TFSA / RRSP sheltered-amount tracking",
      "One-click T5008 CSV export",
    ],
    ideas: [
      "Tax-loss harvesting suggestions",
      "Multi-year capital-loss carryforward tracker",
    ],
    dependsOn: ["core"],
  },
  {
    id: "predictions",
    name: "Prediction Markets",
    icon: "🎲",
    category: "product",
    tagline: "Track conviction bets alongside the rest of the portfolio.",
    status: "building",
    surface: "unifolio.ca/prediction-markets",
    features: [
      "Prediction-market positions tracked as holdings",
      "P&L on event contracts",
    ],
    ideas: [
      "Kalshi / Polymarket position import",
      "Resolve-date reminders",
    ],
    dependsOn: ["core"],
  },
  {
    id: "research",
    name: "Watchlist & Research",
    icon: "🔭",
    category: "product",
    tagline: "Ideas before they become positions.",
    status: "live",
    surface: "unifolio.ca/watchlist",
    features: [
      "Multiple named watchlists",
      "Treemap and explore carousel",
      "Pop-out floating research windows",
      "Starred stocks across the app",
    ],
    ideas: [
      "Price alerts delivered by email",
      "Earnings-calendar overlay",
    ],
    dependsOn: [],
  },
  {
    id: "learn",
    name: "Learn & Education",
    icon: "🎓",
    category: "product",
    tagline: "Teach the concepts behind every metric we show.",
    status: "live",
    surface: "unifolio.ca/learn",
    features: [
      "General / US / Canadian investing tracks",
      "TFSA · RRSP · CDR · Norbert's Gambit explainers",
      "Concept → in-app page deep links",
    ],
    ideas: [
      "Interactive ACB walkthrough",
      "Short video explainers",
    ],
    dependsOn: [],
  },
  {
    id: "import",
    name: "Import & Connections",
    icon: "📥",
    category: "platform",
    tagline: "Get data in cleanly from any broker.",
    status: "live",
    surface: "unifolio.ca/import",
    features: [
      "CSV / IBKR Flex multi-step import wizard",
      "50+ bank-specific export guides",
      "Security ambiguity resolution via Finnhub",
      "Dual-listing / CDR classification panel",
      "Re-import and full import history",
    ],
    ideas: [
      "Auto-detect broker from CSV header",
      "Email-forward import inbox",
    ],
    dependsOn: [],
  },
  {
    id: "plaid",
    name: "Plaid Integration",
    icon: "🔗",
    category: "platform",
    tagline: "Live brokerage aggregation, hands-off.",
    status: "building",
    surface: "api/plaid/*",
    features: [
      "Link-token creation and public-token exchange",
      "Webhook-driven incremental sync",
      "Item reconnect / disconnect flows",
      "Securities normalization layer",
      "Investments · Auth · Identity products",
    ],
    ideas: [
      "Liabilities product to complete net-worth",
      "Transfer / Signal for in-app funding",
      "Production access — follow up on the Plaid email thread",
    ],
    dependsOn: ["import"],
  },
  {
    id: "compliance",
    name: "Privacy & Compliance",
    icon: "🛡️",
    category: "platform",
    tagline: "Read-only, auditable, and deletable on demand.",
    status: "live",
    surface: "unifolio.ca/privacy",
    features: [
      "Read-only broker connections",
      "Full JSON / CSV data export",
      "Two-step account and data deletion",
      "Infosec · data-retention · access-control · MFA policies",
    ],
    ideas: [
      "SOC 2 readiness checklist",
      "Per-connection data scopes",
    ],
    dependsOn: [],
  },
  {
    id: "pro",
    name: "Pro & Pricing",
    icon: "💎",
    category: "growth",
    tagline: "Turn the dashboard into a business.",
    status: "live",
    surface: "unifolio.pro",
    features: [
      "Starter / Pro / Lifetime plans",
      "Monthly · annual · one-time billing",
      "Checkout flow",
      "Pro-only living themes + Lifetime Glass theme",
    ],
    ideas: [
      "Annual-plan win-back email sequence",
      "Student discount tier",
    ],
    dependsOn: ["core"],
  },
  {
    id: "community",
    name: "Community",
    icon: "💬",
    category: "growth",
    tagline: "Where users help each other.",
    status: "live",
    surface: "unifolio.ca/community",
    features: [
      "Discord hub",
      "Channel previews",
      "Why-join cards",
    ],
    ideas: [
      "Monthly portfolio-review AMA",
      "Public feature-request board",
    ],
    dependsOn: [],
  },
  {
    id: "growth",
    name: "Growth & Partnerships",
    icon: "🚀",
    category: "growth",
    tagline: "Distribution, partners, and the pipeline.",
    status: "building",
    surface: "—",
    features: [
      "Plaid partnership (API-key thread)",
      "Outreach and product demos",
      "Closed-beta onboarding pipeline",
    ],
    ideas: [
      "Referral loop",
      "SEO content: CDRs + Norbert's Gambit",
      "Cross-border investor communities",
    ],
    dependsOn: ["plaid", "pro"],
  },
];

// ─── Knowledge base ───────────────────────────────────────────────────────
// The engineering-memory layer: durable notes Claude and you both rely on.

export interface KbFolder {
  name: string;
  icon: string;
  purpose: string;
}

export const KB_FOLDERS: KbFolder[] = [
  {
    name: "Vision",
    icon: "✨",
    purpose: "What Unifolio is, who it serves, and what it must never become.",
  },
  {
    name: "Architecture",
    icon: "🏛️",
    purpose: "How the system is built — engines, contexts, data flow, trade-offs.",
  },
  {
    name: "APIs",
    icon: "🔌",
    purpose: "Plaid, Finnhub, Base44, Supabase, FX feeds — contracts and quirks.",
  },
  {
    name: "Infra",
    icon: "⚙️",
    purpose: "Hosting, environments, secrets, build and deploy pipeline.",
  },
  {
    name: "Deployments",
    icon: "🚀",
    purpose: "A log of releases — what shipped, when, and what broke.",
  },
  {
    name: "Bugs",
    icon: "🐞",
    purpose: "Tracked defects — symptom, root cause, fix, status.",
  },
  {
    name: "Decisions",
    icon: "⚖️",
    purpose: "Architecture Decision Records — context, the call, consequences.",
  },
  {
    name: "Sessions",
    icon: "📓",
    purpose: "Per-session work logs so context survives between sessions.",
  },
];

export function branchById(id: string): Branch | undefined {
  return BRANCHES.find((b) => b.id === id);
}

export function branchesByCategory(category: BranchCategory): Branch[] {
  return BRANCHES.filter((b) => b.category === category);
}

/** Branches that list `id` in their dependsOn array. */
export function dependentsOf(id: string): Branch[] {
  return BRANCHES.filter((b) => b.dependsOn.includes(id));
}
