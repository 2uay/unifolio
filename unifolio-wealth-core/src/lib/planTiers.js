// ============================================================
// Unifolio Plan Tiers — canonical source of truth
// Used by: Plans.jsx (pricing page), Checkout.jsx (checkout
// flow), Accounts.jsx (cap utilization warning),
// AuthContext.jsx (plan-aware gating).
//
// Three tiers only: Free, Pro, Lifetime.
//   Free     — $0, 2 brokerage accounts, tracking only.
//   Pro      — $6/mo flat, 3 accounts (4 when billed annually),
//              +$2/mo per extra account beyond that.
//   Lifetime — $250 USD one-time, everything, 20 accounts.
//
// Annual-billing bonus: Pro users who commit to annual billing get
// one extra brokerage account included at no cost. This makes the
// effective annual price the same as monthly while giving 1 more
// account, framed as "save $2/mo" in the upgrade flow.
// ============================================================

// One extra account included for annual-billed plans where addOnAllowed.
// Lifetime has no billing cycle (one-time payment), so this only affects
// Pro annual.
export const ANNUAL_BONUS_ACCOUNTS = 1;

// Per-extra-brokerage-account add-on. Users on a tier with
// addOnAllowed: true can pay this to exceed accountCap.
export const ACCOUNT_ADD_ON = {
  USD: 2, // $2/mo per extra account
  CAD: 3, // ≈ $2 USD
};

// Tier ordering matters — pages render in this order.
export const PLAN_TIERS = [
  {
    id: 'free',
    title: 'Free',
    badge: null,
    tagline: 'Start tracking your portfolio with zero friction.',
    accountCap: 2,
    apiAccess: false,
    addOnAllowed: false,
    founderAccess: false,
    behavioralInsights: false,
    lossHarvest: false,
    prices: {
      USD: { monthly: 0, annual: 0 },
      CAD: { monthly: 0, annual: 0 },
    },
    features: [
      { label: 'Up to 2 brokerage accounts',  included: true  },
      { label: 'Holdings & P&L tracking',     included: true  },
      { label: 'Watchlist (10 tickers)',      included: true  },
      { label: 'Sample data mode',            included: true  },
      { label: 'API linkage (Plaid)',         included: false },
      { label: 'IBKR / CSV import',           included: false },
      { label: 'Tax report + Tax Optimizer',  included: false },
      { label: 'Insights & ETF X-Ray',        included: false },
      { label: 'Behavioral insights',         included: false },
      { label: 'Loss Harvest Center',         included: false },
      { label: 'Premium themes',              included: false },
    ],
  },
  {
    id: 'pro',
    title: 'Pro',
    badge: 'Most Popular',
    tagline: 'For active investors with multiple accounts.',
    accountCap: 3,
    apiAccess: true,
    addOnAllowed: true,
    founderAccess: false,
    behavioralInsights: true,
    lossHarvest: true,
    // $6/mo flat — no annual discount (monthly === annual rate).
    prices: {
      USD: { monthly: 6, annual: 6 },
      CAD: { monthly: 8, annual: 8 },
    },
    features: [
      { label: 'Up to 3 brokerage accounts',           included: true },
      { label: 'Add more accounts — $2/mo each',       included: true },
      { label: 'API linkage (Plaid)',                  included: true },
      { label: 'IBKR / CSV import',                    included: true },
      { label: 'Tax report + T5008 export',            included: true },
      { label: 'Tax Optimizer',                        included: true },
      { label: 'Loss Harvest Center',                  included: true },
      { label: 'Behavioral insights',                  included: true },
      { label: 'Insights & ETF X-Ray',                 included: true },
      { label: 'AI investment analyst',                included: true },
      { label: 'Unlimited watchlist + real-time feed', included: true },
      { label: 'All premium themes',                   included: true },
    ],
  },
  {
    id: 'lifetime',
    title: 'Lifetime',
    badge: 'Best Value',
    tagline: 'Pay once. Own Pro forever.',
    accountCap: 20,
    apiAccess: true,
    addOnAllowed: true,
    founderAccess: true,
    behavioralInsights: true,
    lossHarvest: true,
    // One-time charge — $250 USD (CAD ≈ $340 at ~0.73 FX).
    prices: {
      USD: { monthly: 0, annual: 0, lifetime: 250 },
      CAD: { monthly: 0, annual: 0, lifetime: 340 },
    },
    features: [
      { label: 'Everything in Pro',             included: true },
      { label: 'Up to 20 brokerage accounts',   included: true },
      { label: 'All future features, forever',  included: true },
      { label: 'No recurring charges',          included: true },
      { label: 'Founding-member badge',         included: true },
      { label: 'Private Discord channel',       included: true },
      { label: 'Direct line to founder',        included: true },
      { label: 'Vote on the roadmap',           included: true },
    ],
  },
];

// Legacy plan ids from the old 5-tier model. Any user still carrying one of
// these (in app_metadata.plan or user_profiles.plan) resolves to the closest
// current tier so they are never silently downgraded to Free.
const TIER_ALIASES = {
  pro_plus: 'pro',
  pro_max: 'pro',
};

// ─── HELPERS ─────────────────────────────────────────────────

export function getTier(planId) {
  const id = TIER_ALIASES[planId] || planId;
  return PLAN_TIERS.find(t => t.id === id) || PLAN_TIERS[0];
}

/** Normalizes a possibly-legacy plan id to a current tier id. */
export function normalizePlanId(planId) {
  return getTier(planId).id;
}

function priceForBilling(tier, billing, currency) {
  if (billing === 'lifetime') return tier.prices[currency].lifetime ?? 0;
  return billing === 'annual' ? tier.prices[currency].annual : tier.prices[currency].monthly;
}

/**
 * Returns the price breakdown for a given plan + billing + currency + extras.
 * - `base`     = the tier's per-month price (or one-time lifetime price)
 * - `addOn`    = extra-accounts surcharge per month
 * - `total`    = base + addOn (per month, or one-time lifetime)
 * - `isLifetime` = true when billing is the lifetime one-time charge
 *
 * @param {{ planId?: string, billing?: string, currency?: string, extraAccounts?: number }} [opts]
 */
export function calcMonthlyPricing({ planId, billing = 'annual', currency = 'USD', extraAccounts = 0 } = {}) {
  const tier = getTier(planId);
  const cur = tier.prices[currency] ? currency : 'USD';
  if (tier.id === 'lifetime') {
    const oneTime = tier.prices[cur].lifetime ?? 0;
    return { base: oneTime, addOn: 0, total: oneTime, isLifetime: true, currency: cur };
  }
  const base = priceForBilling(tier, billing, cur);
  const addOnUnit = tier.addOnAllowed ? (ACCOUNT_ADD_ON[cur] ?? 0) : 0;
  const addOn = Math.max(0, extraAccounts) * addOnUnit;
  return { base, addOn, total: base + addOn, isLifetime: false, currency: cur };
}

/**
 * Returns the annual total a user pays at a given setup.
 * For monthly billing: 12 × monthly. For annual billing: 12 × per-month-when-annual.
 * For lifetime: the one-time charge.
 *
 * @param {{ planId?: string, billing?: string, currency?: string, extraAccounts?: number }} [opts]
 */
export function calcAnnualPricing({ planId, billing = 'annual', currency = 'USD', extraAccounts = 0 } = {}) {
  const monthly = calcMonthlyPricing({ planId, billing, currency, extraAccounts });
  if (monthly.isLifetime) return monthly;
  return {
    base: monthly.base * 12,
    addOn: monthly.addOn * 12,
    total: monthly.total * 12,
    isLifetime: false,
    currency: monthly.currency,
  };
}

/**
 * Returns the EFFECTIVE account cap for a user, including the annual-billing
 * bonus. Use this anywhere the user-facing cap is reasoned about.
 */
export function effectiveAccountCap({ planId, billing = 'monthly' }) {
  const tier = getTier(planId);
  const bonus = (billing === 'annual' && tier.addOnAllowed) ? ANNUAL_BONUS_ACCOUNTS : 0;
  return tier.accountCap + bonus;
}

/**
 * How many extra brokerage accounts the user holds above their plan cap.
 * Returns 0 for plans that don't allow add-ons (Free) — over-cap users on Free
 * are blocked at the UI level rather than charged. Honors the annual-bonus.
 */
export function extraAccountCount({ planId, totalAccounts = 0, billing = 'monthly' }) {
  const tier = getTier(planId);
  if (!tier.addOnAllowed) return 0;
  return Math.max(0, totalAccounts - effectiveAccountCap({ planId, billing }));
}

/**
 * Returns true when the user is over their plan's accountCap on a plan that
 * does NOT allow add-ons (i.e. Free). The Accounts page surfaces a CTA to
 * upgrade in this state.
 */
export function isOverCapHardBlock({ planId, totalAccounts = 0, billing = 'monthly' }) {
  const tier = getTier(planId);
  if (tier.addOnAllowed) return false;
  return totalAccounts > effectiveAccountCap({ planId, billing });
}

/**
 * Annual savings percent vs. monthly billing. Used in the billing toggle.
 * Returns 0 for free/lifetime tiers and for flat-priced tiers (Pro is flat).
 */
export function annualSavingsPct({ planId, currency = 'USD' }) {
  const tier = getTier(planId);
  const cur = tier.prices[currency] ? currency : 'USD';
  const monthly = tier.prices[cur].monthly;
  const annual = tier.prices[cur].annual;
  if (!monthly || !annual) return 0;
  return Math.round((1 - annual / monthly) * 100);
}

/**
 * Returns the tier ids in display order. Convenience for pages that iterate.
 */
export const TIER_IDS = PLAN_TIERS.map(t => t.id);
