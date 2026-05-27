/**
 * Vercel serverless function — returns the latest news headlines for a
 * ticker from Yahoo Finance's public search endpoint.
 *
 * Query params:
 *   symbol — single ticker symbol (e.g. AAPL, VFV.TO)
 *   count  — optional number of headlines (default 8, capped at 20)
 *
 * Response:
 *   { items: [
 *     { id, headline, source, url, published_at, summary }
 *   ]}
 *
 * Note: this endpoint deliberately keeps the response identical in shape
 * to the legacy mock so StockNews.jsx requires no refactor.
 */

export default async function handler(req, res) {
  const symbol = String(req.query?.symbol || '').trim();
  const count = Math.min(parseInt(req.query?.count || '8', 10) || 8, 20);

  if (!symbol) {
    return res.status(400).json({ error: 'symbol query param required' });
  }

  try {
    const url =
      `https://query1.finance.yahoo.com/v1/finance/search` +
      `?q=${encodeURIComponent(symbol)}` +
      `&newsCount=${count}` +
      `&quotesCount=0` +
      `&enableFuzzyQuery=false` +
      `&enableEnhancedTrivialQuery=true`;

    const upstream = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `upstream ${upstream.status}`, items: [] });
    }

    const data = await upstream.json();
    const raw = Array.isArray(data?.news) ? data.news : [];

    const items = raw.map(n => ({
      id: n.uuid || n.link,
      headline: n.title,
      source: n.publisher || 'Yahoo Finance',
      url: n.link,
      published_at: n.providerPublishTime
        ? new Date(n.providerPublishTime * 1000).toISOString()
        : new Date().toISOString(),
      summary: n.summary || '',
    })).filter(n => n.headline);

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');
    return res.status(200).json({ items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'fetch failed', items: [] });
  }
}
