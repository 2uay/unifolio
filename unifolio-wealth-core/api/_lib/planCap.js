// Server-side plan-cap enforcement. Mirrors src/hooks/usePlanCap.js but
// runs in the API runtime so we can hard-reject over-cap account creates
// at the network boundary — defense in depth on top of the UI banner.
//
// Tier table is duplicated here (mirrors planTiers.js + api/billing/_helpers.js)
// to keep the API runtime independent of the React bundle. Keep these
// three in sync when adjusting prices/caps.

const TIER_CAPS = {
  free:     2,
  pro:      3,
  lifetime: 20,
};

const TIER_ALLOWS_ADDON = {
  free:     false,
  pro:      true,
  lifetime: true,
};

// Annual-billing perk: Pro users who pre-pay 12 months get one extra
// brokerage account included free. Lifetime is a one-time charge so it
// doesn't have a billing cycle — the bonus only applies when
// user_profiles.billing_cycle === 'annual' AND the tier allows add-ons.
const ANNUAL_BONUS_ACCOUNTS = 1;

// Legacy 5-tier plan ids → current tier. Keep in sync with src/lib/planTiers.js.
const PLAN_ALIASES = { pro_plus: 'pro', pro_max: 'pro' };
const normalizePlan = (p) => PLAN_ALIASES[p] || p;

/**
 * Returns { plan, baseCap, extraAccountsPaid, totalCap, currentCount,
 * remaining, atCap, overCap, isUnlimited } for a given user.
 *
 * Reads user_profiles for the authoritative plan + extra_accounts_paid.
 * If app_metadata.plan is set on the auth.users row, that wins — Supabase
 * lets admins set entitlements there atomically with billing webhooks.
 */
export async function loadPlanCapState(supabase, userId) {
  let plan = 'free';
  let extraAccountsPaid = 0;
  let billingCycle = 'monthly';

  const { data: authUser } = await supabase.auth.admin.getUserById(userId).catch(() => ({ data: null }));
  const metaPlan = normalizePlan(authUser?.user?.app_metadata?.plan);
  if (metaPlan && TIER_CAPS[metaPlan] !== undefined) plan = metaPlan;

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('plan, extra_accounts_paid, billing_cycle')
    .eq('user_id', userId)
    .maybeSingle();
  const profilePlan = normalizePlan(profile?.plan);
  if (!metaPlan && profilePlan && TIER_CAPS[profilePlan] !== undefined) plan = profilePlan;
  const raw = Number(profile?.extra_accounts_paid ?? 0);
  extraAccountsPaid = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  if (!TIER_ALLOWS_ADDON[plan]) extraAccountsPaid = 0;
  if (profile?.billing_cycle === 'annual') billingCycle = 'annual';

  const { count: currentCount } = await supabase
    .from('accounts')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId);

  const baseCap = TIER_CAPS[plan] ?? 2;
  const isUnlimited = baseCap === Infinity;
  // Annual-billing bonus only applies to add-on-allowed plans (i.e. Pro).
  const annualBonus = (billingCycle === 'annual' && TIER_ALLOWS_ADDON[plan]) ? ANNUAL_BONUS_ACCOUNTS : 0;
  const totalCap = isUnlimited ? Infinity : baseCap + annualBonus + extraAccountsPaid;
  const count = Math.max(0, Number(currentCount) || 0);
  const remaining = isUnlimited ? Infinity : Math.max(0, totalCap - count);

  return {
    plan,
    billingCycle,
    baseCap,
    annualBonus,
    extraAccountsPaid,
    totalCap,
    currentCount: count,
    remaining,
    atCap: !isUnlimited && count >= totalCap,
    overCap: !isUnlimited && count > totalCap,
    isUnlimited,
  };
}

/**
 * Returns the JSON response object an API handler should 402-reject with
 * when a request would push the user over their cap, OR null when the
 * request is within the cap. `newAccountCount` is the number of accounts
 * the request will try to create (default 1).
 */
export function enforcePlanCap(state, newAccountCount = 1) {
  if (state.isUnlimited) return null;
  const projected = state.currentCount + Math.max(1, Number(newAccountCount) || 1);
  if (projected <= state.totalCap) return null;
  return {
    status: 402,
    body: {
      error: 'plan_cap_exceeded',
      message: `Your ${state.plan} plan includes ${state.totalCap} account${state.totalCap === 1 ? '' : 's'}. This connection would bring you to ${projected}.`,
      plan: state.plan,
      currentCount: state.currentCount,
      totalCap: state.totalCap,
      requestedNew: Math.max(1, Number(newAccountCount) || 1),
      upgradeUrl: '/plans',
      addOnUrl: `/checkout?plan=${state.plan}&extra=${projected - state.totalCap}`,
    },
  };
}
