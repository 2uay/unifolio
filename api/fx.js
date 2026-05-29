/**
 * Live FX proxy. Returns spot rates for a small allow-list of
 * currency pairs the app actually uses. Cached aggressively at the
 * Vercel edge so the underlying providers see ~one request per pair
 * per hour regardless of how many users are online.
 *
 * Why server-side instead of letting the client call Frankfurter
 * directly:
 *  - Edge cache amortizes provider rate limits across every user.
 *  - Failover between providers happens here; the client only sees
 *    one source of truth and never has to deal with "Frankfurter is
 *    301-redirecting today" surprises.
 *  - One place to add new pairs / new providers as the app expands.
 *
 * Query params:
 *   from — ISO currency code (e.g. USD)
 *   to   — ISO currency code (e.g. CAD)
 *
 * Returns: { from, to, rate, source, asOf }
 */

const ALLOWED = new Set(['USD', 'CAD', 'EUR', 'GBP', 'JPY', 'AUD']);

const SAFE_ORIGINS = ['https://unifolio.app', 'http://localhost:5173', 'http://localhost:5174'];

function allowedOrigin(req) {
  const appOrigin = process.env.APP_ORIGIN;
  if (appOrigin) return appOrigin;
  const reqOrigin = req?.headers?.origin;
  return SAFE_ORIGINS.includes(reqOrigin) ? reqOrigin : SAFE_ORIGINS[1];
}

async function fromFrankfurter(from, to) {
  // The legacy .app host 301-redirects to .dev; the redirect breaks
  // CORS preflight in browsers but not server-side. We still call .dev
  // directly because it's the canonical host going forward.
  const url = `https://api.frankfurter.dev/v1/latest?from=${from}&to=${to}`;
  const res = await fetch(url);
  if (!res.ok) return { ok: false, reason: `frankfurter ${res.status}` };
  const data = await res.json();
  const rate = Number(data?.rates?.[to]);
  if (!Number.isFinite(rate) || rate <= 0) return { ok: false, reason: 'frankfurter empty' };
  return { ok: true, rate, asOf: data?.date || null, source: 'frankfurter.dev' };
}

async function fromOpenErApi(from, to) {
  // open.er-api.com is free, no key, separate provider chain.
  // Updates every 24h (Frankfurter is hourly); fine for a fallback.
  const url = `https://open.er-api.com/v6/latest/${from}`;
  const res = await fetch(url);
  if (!res.ok) return { ok: false, reason: `open.er-api ${res.status}` };
  const data = await res.json();
  if (data?.result !== 'success') return { ok: false, reason: 'open.er-api error' };
  const rate = Number(data?.rates?.[to]);
  if (!Number.isFinite(rate) || rate <= 0) return { ok: false, reason: 'open.er-api empty' };
  return { ok: true, rate, asOf: data?.time_last_update_utc || null, source: 'open.er-api.com' };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin(req));

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(200).end();
  }

  const from = String(req.query.from || '').toUpperCase();
  const to = String(req.query.to || '').toUpperCase();
  if (!from || !to) return res.status(400).json({ error: 'from and to are required' });
  if (!ALLOWED.has(from) || !ALLOWED.has(to)) {
    return res.status(400).json({ error: 'Unsupported currency', allowed: [...ALLOWED] });
  }

  // 1h edge cache, 24h SWR — FX moves slowly, and we want any
  // momentary upstream blip to keep serving the last good rate.
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');

  if (from === to) {
    return res.json({ from, to, rate: 1, source: 'identity', asOf: new Date().toISOString().slice(0, 10) });
  }

  try {
    const frank = await fromFrankfurter(from, to);
    if (frank.ok) return res.json({ from, to, rate: frank.rate, source: frank.source, asOf: frank.asOf });
    const open = await fromOpenErApi(from, to);
    if (open.ok) return res.json({ from, to, rate: open.rate, source: open.source, asOf: open.asOf });
    return res.status(502).json({
      error: 'No live rate from any provider',
      attempted: [frank.reason, open.reason],
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
