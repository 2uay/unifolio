import { makePlaidClient, makeServiceSupabase, getAuthUser, cors } from './_client.js';
import { syncItem } from './_sync-core.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const user = await getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const { publicToken, institutionId, institutionName } = req.body || {};
  if (!publicToken) return res.status(400).json({ error: 'publicToken required' });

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
      institution_id: institutionId || null,
      institution_name: institutionName || null,
      status: 'active',
    });
    if (upsertError) throw new Error(`DB upsert failed: ${upsertError.message}`);

    // Fetch institution logo if possible (optional metadata).
    let institutionLogo = null;
    if (institutionId) {
      try {
        const instRes = await plaid.institutionsGetById({
          institution_id: institutionId,
          country_codes: ['US', 'CA'],
          options: { include_optional_metadata: true },
        });
        institutionLogo = instRes.data.institution?.logo || null;
        if (institutionLogo) {
          await supabase.from('plaid_items')
            .update({ institution_logo: institutionLogo })
            .eq('item_id', item_id);
        }
      } catch {
        // logo is optional
      }
    }

    // Initial sync via the shared core so transactions are imported on first
    // connect (the previous inline path skipped investmentsTransactionsGet).
    await syncItem({
      userId: user.id,
      itemId: item_id,
      accessToken: access_token,
      institutionId: institutionId || null,
      institutionName,
      institutionLogo,
      plaid,
      supabase,
    });

    res.json({ itemId: item_id, success: true });
  } catch (err) {
    console.error('[Plaid exchange]', err?.response?.data || err.message);
    res.status(500).json({ error: err?.response?.data?.error_message || err.message || 'Exchange failed' });
  }
}
