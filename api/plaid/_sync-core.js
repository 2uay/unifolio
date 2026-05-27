// Shared Plaid item sync logic.
//
// Used by:
//   - api/plaid/action.js?action=sync     (manual user-triggered re-sync)
//   - api/plaid/action.js?action=exchange (initial sync after public_token exchange)
//   - api/plaid/webhook.js                (async re-sync triggered by Plaid notifications)
//
// Pulls holdings + accounts + investment transactions, normalizes via
// plaidNormalizer, upserts into Supabase, and updates plaid_items.status.

// How far back to pull investment transactions on every sync. Plaid will
// happily go further but every extra year is more bytes, more rows, more
// quota. Five years is enough for tax-loss harvesting (T+30d) and FIFO
// realized history for most users.
const TX_LOOKBACK_START = '2020-01-01';

export async function syncItem({
  userId,
  itemId,
  accessToken,
  institutionId,
  institutionName,
  institutionLogo,
  plaid,
  supabase,
}) {
  const { normalizePlaidData } = await import('../../src/lib/plaidNormalizer.js');

  let holdingsRes, accountsRes;
  try {
    [holdingsRes, accountsRes] = await Promise.all([
      plaid.investmentsHoldingsGet({ access_token: accessToken }),
      plaid.accountsGet({ access_token: accessToken }),
    ]);
  } catch (err) {
    const errorCode = err?.response?.data?.error_code || null;
    console.warn('[plaid sync-core] holdings/accounts fetch failed:', errorCode || err?.message);
    await supabase.from('plaid_items')
      .update({ status: errorCode ? 'login_required' : 'error', error_code: errorCode })
      .eq('item_id', itemId);
    throw err;
  }

  // Investment transactions are optional — some institutions don't support
  // them. Continue silently on failure rather than aborting the whole sync.
  let plaidTransactions = [];
  try {
    const today = new Date().toISOString().slice(0, 10);
    const txRes = await plaid.investmentsTransactionsGet({
      access_token: accessToken,
      start_date: TX_LOOKBACK_START,
      end_date: today,
    });
    plaidTransactions = txRes.data.investment_transactions || [];
  } catch {
    /* optional — continue without */
  }

  // Resolve institution_id from the item payload if the caller didn't supply
  // one (initial exchange path). Falls back to whatever was passed in.
  const resolvedInstitutionId = institutionId || holdingsRes.data.item?.institution_id || null;

  const { institutions, accounts, holdings, transactions } = normalizePlaidData({
    userId,
    itemId,
    institutionId: resolvedInstitutionId,
    institutionName,
    institutionLogo,
    plaidAccounts: accountsRes.data.accounts,
    plaidHoldings: holdingsRes.data.holdings,
    plaidSecurities: holdingsRes.data.securities,
    plaidTransactions,
  });

  if (institutions.length) await supabase.from('institutions').upsert(institutions, { onConflict: 'id' });
  if (accounts.length) await supabase.from('accounts').upsert(accounts, { onConflict: 'id' });
  if (holdings.length) await supabase.from('holdings').upsert(holdings, { onConflict: 'id' });
  if (transactions.length) {
    await supabase.from('transactions').upsert(transactions, { onConflict: 'id', ignoreDuplicates: true });
  }

  // Include institution_logo in the update only when the caller supplied one
  // (initial exchange path), so a re-sync doesn't clobber a previously
  // resolved logo with null.
  const itemUpdate = {
    last_synced_at: new Date().toISOString(),
    status: 'active',
    error_code: null,
  };
  if (institutionLogo) itemUpdate.institution_logo = institutionLogo;

  await supabase.from('plaid_items')
    .update(itemUpdate)
    .eq('item_id', itemId);

  return {
    holdingCount: holdings.length,
    transactionCount: transactions.length,
    createdAccountIds: accounts.map((a) => a.id).filter(Boolean),
    createdInstitutionIds: [...new Set(institutions.map((i) => i.id).filter(Boolean))],
  };
}

// Mark a plaid_item with an error state (used by webhook ITEM events).
export async function markItemError({ supabase, itemId, errorCode, status = 'error' }) {
  return supabase.from('plaid_items')
    .update({ status, error_code: errorCode || null })
    .eq('item_id', itemId);
}

// Best-effort institution logo fetch — used by the initial exchange path so
// the connected-institutions UI has something to render. Returns null on any
// failure (logo is decorative, not load-bearing).
export async function fetchInstitutionLogo({ plaid, institutionId }) {
  if (!institutionId) return null;
  try {
    const res = await plaid.institutionsGetById({
      institution_id: institutionId,
      country_codes: ['US', 'CA'],
      options: { include_optional_metadata: true },
    });
    return res.data.institution?.logo || null;
  } catch {
    return null;
  }
}
