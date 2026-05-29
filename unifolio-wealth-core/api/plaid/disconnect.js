import { makePlaidClient, makeServiceSupabase, getAuthUser, cors, rejectBadMethod, isPlainObject, readStringField, sendError } from './_client.js';

export default async function handler(req, res) {
  cors(res);
  if (rejectBadMethod(req, res, ['DELETE', 'OPTIONS'])) return;

  const user = await getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  if (req.body !== undefined && req.body !== null && !isPlainObject(req.body)) {
    return res.status(400).json({ error: 'Request body must be a JSON object' });
  }

  const itemId = readStringField(req.body?.itemId, 256);
  if (!itemId) return res.status(400).json({ error: 'itemId required' });

  const plaid = makePlaidClient();
  const supabase = makeServiceSupabase();

  try {
    // Fetch access_token to call Plaid item/remove
    const { data: item } = await supabase
      .from('plaid_items')
      .select('access_token, id')
      .eq('item_id', itemId)
      .eq('user_id', user.id)
      .single();

    if (!item) return res.status(404).json({ error: 'Plaid item not found' });

    // Tell Plaid to revoke the item
    try {
      await plaid.itemRemove({ access_token: item.access_token });
    } catch {
      // If Plaid returns an error (e.g. already removed), continue cleanup anyway
    }

    // Remove from our DB; holdings/accounts remain (user may want historical data)
    await supabase.from('plaid_items').delete().eq('id', item.id);

    res.json({ disconnected: true });
  } catch (err) {
    return sendError(res, 500, 'Disconnect failed', '[Plaid disconnect]', err);
  }
}
