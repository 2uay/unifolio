/**
 * Vercel serverless function — proxies Yahoo Finance quote API.
 * Returns regularMarketPrice, regularMarketPreviousClose, regularMarketChangePercent.
 *
 * Query params:
 *   symbols — comma-separated list of ticker symbols (e.g. VFV.TO,SHOP.TO,AAPL)
 *   kind=news&symbol=AAPL — fetch news headlines for a ticker
 */

import { checkRateLimit } from './_rateLimit.js';

// A ticker symbol: letters, digits, dot, dash, caret, equals (FX/index forms).
// Symbols are comma-separated; cap the count and overall length to keep the
// upstream URL bounded and reject obviously malformed input.
const SYMBOL_RE = /^[A-Za-z0-9.\-^=]{1,20}$/;
const MAX_SYMBOLS = 60;
const MAX_SYMBOLS_LEN = 1500;

// Fetch news headlines for a ticker via Yahoo's public search endpoint.
// Co-located with yquote (rather than a dedicated /api/ynews function)
// because Vercel's Hobby plan caps total Serverless Functions at 12 —
// keeping every Yahoo-derived lookup behind one entrypoint preserves
// headroom.
async function fetchNewsFor(symbol, count = 8) {
  const url =
    `https://query1.finance.yahoo.com/v1/finance/search` +
    `?q=${encodeURIComponent(symbol)}` +
    `&newsCount=${Math.min(count, 20)}` +
    `&quotesCount=0&enableFuzzyQuery=false&enableEnhancedTrivialQuery=true`;
  const upstream = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!upstream.ok) return [];
  const data = await upstream.json();
  const raw = Array.isArray(data?.news) ? data.news : [];
  return raw.map(n => ({
    id: n.uuid || n.link,
    headline: n.title,
    source: n.publisher || 'Yahoo Finance',
    url: n.link,
    published_at: n.providerPublishTime
      ? new Date(n.providerPublishTime * 1000).toISOString()
      : new Date().toISOString(),
    summary: n.summary || '',
  })).filter(n => n.headline);
}

export default async function handler(req, res) {
  const allowOrigin = process.env.APP_ORIGIN || '*';

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', allowOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (checkRateLimit(req, res)) return;

  res.setHeader('Access-Control-Allow-Origin', allowOrigin);

  const { symbols: rawSymbols, kind, symbol, count } = req.query;

  // News mode — caller passes ?kind=news&symbol=AAPL
  if (kind === 'news') {
    const s = String(symbol || rawSymbols || '').trim();
    if (!s) return res.status(400).json({ error: 'symbol required for kind=news' });
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');
    try {
      const items = await fetchNewsFor(s, parseInt(count, 10) || 8);
      return res.status(200).json({ items });
    } catch (err) {
      return res.status(500).json({ error: err?.message || 'news fetch failed', items: [] });
    }
  }

  // Default: quote mode
  // `symbols` may arrive as an array if repeated in the query string.
  const symbolsParam = Array.isArray(rawSymbols) ? rawSymbols.join(',') : rawSymbols;

  if (typeof symbolsParam !== 'string' || !symbolsParam.trim()) {
    return res.status(400).json({ error: 'symbols is required' });
  }
  if (symbolsParam.length > MAX_SYMBOLS_LEN) {
    return res.status(400).json({ error: 'symbols is too long' });
  }

  const symbols = symbolsParam
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (symbols.length === 0) {
    return res.status(400).json({ error: 'symbols is required' });
  }
  if (symbols.length > MAX_SYMBOLS) {
    return res.status(400).json({ error: `too many symbols (max ${MAX_SYMBOLS})` });
  }
  if (!symbols.every((s) => SYMBOL_RE.test(s))) {
    return res.status(400).json({ error: 'symbols contains an invalid ticker' });
  }

  const fields = 'regularMarketPrice,regularMarketPreviousClose,regularMarketChangePercent,currency';
  const url =
    `https://query1.finance.yahoo.com/v7/finance/quote` +
    `?symbols=${encodeURIComponent(symbols.join(','))}&fields=${fields}`;

  try {
    const upstream = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!upstream.ok) {
      return res.status(200).json({ error: `No data: upstream returned ${upstream.status}`, quotes: {} });
    }

    const data = await upstream.json();

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

    return res.json(data);
  } catch (err) {
    // Log server-side only; never return the exception message to the client.
    console.error('[yquote] upstream fetch failed:', err?.message || err);
    return res.status(502).json({ error: 'upstream request failed' });
  }
}
