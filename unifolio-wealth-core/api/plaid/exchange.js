import { makePlaidClient, makeServiceSupabase, getAuthUser, cors, rejectBadMethod, isPlainObject, readStringField, sendError } from './_client.js';

export default async function handler(req, res) {
  cors(res);
  if (rejectBadMethod(req, res, ['POST', 'OPTIONS'])) return;

  const user = await getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  if (req.body !== undefined && req.body !== null && !isPlainObject(req.body)) {
    return res.status(400).json({ error: 'Request body must be a JSON object' });
  }

  const { publicToken, institutionId, institutionName } = req.body || {};
  if (!readStringField(publicToken, 512)) {
    return res.status(400).json({ error: 'publicToken required' });
  }
  // institutionId / institutionName are optional metadata — accept only sane
  // strings, otherwise drop them rather than store junk.
  const safeInstitutionId = readStringField(institutionId, 128);
  const safeInstitutionName = readStringField(institutionName, 256);

  const plaid = makePlaidClient();
  const supabase = makeServiceSupabase();

  try {
    // Exchange public_token for access_token
    const { data: exchangeData } = await plaid.itemPublicTokenExchange({ public_token: publicToken });
    const { access_token, item_id } = exchangeData;

    // Store in plaid_items (service key bypasses RLS; access_token never sent to client)
    const id = `plaid_${user.id}_${item_id}`;
    const { error: upsertError } = await supabase.from('plaid_items').upsert({
      id,
      user_id: user.id,
      item_id,
      access_token,
      institution_id: safeInstitutionId || null,
      institution_name: safeInstitutionName || null,
      status: 'active',
    });
    if (upsertError) throw new Error(`DB upsert failed: ${upsertError.message}`);

    // Trigger initial sync inline
    await syncItem({ userId: user.id, itemId: item_id, accessToken: access_token, institutionName: safeInstitutionName, supabase, plaid });

    res.json({ itemId: item_id, success: true });
  } catch (err) {
    // Never echo exception/stack details to the client.
    return sendError(res, 500, 'Exchange failed', '[Plaid exchange]', err);
  }
}

async function syncItem({ userId, itemId, accessToken, institutionName, supabase, plaid }) {
  const { normalizePlaidData } = await import('../../src/lib/plaidNormalizer.js');

  const [holdingsRes, accountsRes] = await Promise.all([
    plaid.investmentsHoldingsGet({ access_token: accessToken }),
    plaid.accountsGet({ access_token: accessToken }),
  ]);

  // Fetch institution logo if possible
  let institutionLogo = null;
  try {
    const instRes = await plaid.institutionsGetById({
      institution_id: holdingsRes.data.item?.institution_id || '',
      country_codes: ['US', 'CA'],
      options: { include_optional_metadata: true },
    });
    institutionLogo = instRes.data.institution?.logo || null;
  } catch {
    // logo is optional
  }

  const { institutions, accounts, holdings } = normalizePlaidData({
    userId,
    itemId,
    institutionId: holdingsRes.data.item?.institution_id || null,
    institutionName,
    institutionLogo,
    plaidAccounts: accountsRes.data.accounts,
    plaidHoldings: holdingsRes.data.holdings,
    plaidSecurities: holdingsRes.data.securities,
  });

  if (institutions.length) await supabase.from('institutions').upsert(institutions, { onConflict: 'id' });
  if (accounts.length) await supabase.from('accounts').upsert(accounts, { onConflict: 'id' });
  if (holdings.length) await supabase.from('holdings').upsert(holdings, { onConflict: 'id' });

  // Update last_synced_at + institution logo
  await supabase.from('plaid_items')
    .update({ last_synced_at: new Date().toISOString(), status: 'active', institution_logo: institutionLogo })
    .eq('item_id', itemId);
}
