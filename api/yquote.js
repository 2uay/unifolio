/**
 * Vercel serverless function — returns the latest spot price + previous
 * close for one or more tickers.
 *
 * IMPORTANT: Yahoo's `/v7/finance/quote` endpoint started requiring a
 * `crumb` cookie + matching query param mid-2024. Hitting it without
 * one returns HTTP 401, which silently broke every live-price update in
 * the app (logs confirmed via Vercel: GET /api/yquote → 401, repeatedly).
 *
 * Workaround: derive the same values from `/v8/finance/chart`. That
 * endpoint still allows anonymous access AND returns the meta block we
 * need: `regularMarketPrice`, `previousClose` (or chartPreviousClose),
 * and `currency`. We fetch chart with `interval=1d&range=5d` (smallest
 * window that guarantees at least 2 bars even after a long weekend),
 * then read `meta` for the spot + previous close.
 *
 * Returns the OLD response shape that callers expect:
 *   {
 *     quoteResponse: {
 *       result: [
 *         { symbol, regularMarketPrice, regularMarketPreviousClose,
 *           regularMarketChangePercent, currency },
 *         ...
 *       ]
 *     }
 *   }
 *
 * Query params:
 *   symbols — comma-separated list of ticker symbols (e.g. VFV.TO,SHOP.TO,AAPL)
 */

async function fetchOneViaChart(symbol) {
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?interval=1d&range=5d&includePrePost=false`;
  const upstream = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!upstream.ok) return null;
  const data = await upstream.json();
  const result = data?.chart?.result?.[0];
  if (!result) return null;
  const meta = result.meta || {};
  const current = meta.regularMarketPrice;
  const prev = meta.chartPreviousClose ?? meta.previousClose ?? current;
  if (current == null) return null;
  const changePct = prev ? ((current - prev) / prev) * 100 : 0;
  return {
    symbol,
    regularMarketPrice: Number(current),
    regularMarketPreviousClose: Number(prev),
    regularMarketChangePercent: Number(changePct),
    currency: meta.currency || null,
  };
}

export default async function handler(req, res) {
  const { symbols } = req.query;
  if (!symbols) return res.status(400).json({ error: 'symbols is required' });

  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const list = String(symbols).split(',').map(s => s.trim()).filter(Boolean);

  try {
    // Cap concurrency at 8 to be polite to Yahoo and stay under Vercel's
    // serverless time budget on big portfolios.
    const results = [];
    for (let i = 0; i < list.length; i += 8) {
      const batch = list.slice(i, i + 8);
      const fetched = await Promise.all(batch.map(s => fetchOneViaChart(s).catch(() => null)));
      results.push(...fetched.filter(Boolean));
    }
    return res.json({ quoteResponse: { result: results, error: null } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
