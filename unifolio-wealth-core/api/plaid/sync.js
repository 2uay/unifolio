// Manual user-triggered Plaid item sync. Auth via Bearer JWT.
// Webhook-driven async syncs use the same core (api/plaid/webhook.js).

import { makePlaidClient, makeServiceSupabase, getAuthUser, cors, rejectBadMethod, isPlainObject, readStringField, sendError } from './_client.js';
import { syncItem } from './_sync-core.js';

export default async function handler(req, res) {
  cors(res);
  if (rejectBadMethod(req, res, ['POST', 'OPTIONS'])) return;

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
    const { data: item, error: fetchError } = await supabase
      .from('plaid_items')
      .select('access_token, institution_id, institution_name, institution_logo')
      .eq('item_id', itemId)
      .eq('user_id', user.id)
      .single();
    if (fetchError || !item) return res.status(404).json({ error: 'Plaid item not found' });

    const result = await syncItem({
      userId: user.id,
      itemId,
      accessToken: item.access_token,
      institutionId: item.institution_id,
      institutionName: item.institution_name,
      institutionLogo: item.institution_logo,
      plaid,
      supabase,
    });

    res.json({ synced: true, ...result });
  } catch (err) {
    return sendError(res, 500, 'Sync failed', '[Plaid sync]', err);
  }
}
