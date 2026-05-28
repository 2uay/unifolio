/**
 * Vercel serverless function — proxies Yahoo Finance chart API.
 * No API key required. Runs server-side so no CORS issues.
 *
 * Query params:
 *   ticker   — stock symbol (e.g. AAPL, VFV.TO)
 *   interval — bar size: 5m, 15m, 60m, 1d, 1wk, 1mo
 *   range    — time window: 1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, max
 */

import { checkRateLimit } from './_rateLimit.js';

// A ticker symbol: letters, digits, dot, dash, caret, equals (FX/index forms).
const TICKER_RE = /^[A-Za-z0-9.\-^=]{1,20}$/;
// Yahoo only accepts a fixed set of interval / range tokens — allowlist them so
// arbitrary strings can never be reflected into the upstream URL.
const ALLOWED_INTERVALS = new Set(['1m', '2m', '5m', '15m', '30m', '60m', '90m', '1h', '1d', '5d', '1wk', '1mo', '3mo']);
const ALLOWED_RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max']);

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

  const rawTicker = req.query?.ticker;
  const ticker = Array.isArray(rawTicker) ? rawTicker[0] : rawTicker;
  const interval = (Array.isArray(req.query?.interval) ? req.query.interval[0] : req.query?.interval) || '1d';
  const range = (Array.isArray(req.query?.range) ? req.query.range[0] : req.query?.range) || '1y';

  if (typeof ticker !== 'string' || !ticker.trim()) {
    return res.status(400).json({ error: 'ticker is required' });
  }
  if (!TICKER_RE.test(ticker.trim())) {
    return res.status(400).json({ error: 'ticker is invalid' });
  }
  if (!ALLOWED_INTERVALS.has(interval)) {
    return res.status(400).json({ error: 'interval is invalid' });
  }
  if (!ALLOWED_RANGES.has(range)) {
    return res.status(400).json({ error: 'range is invalid' });
  }

  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker.trim())}` +
    `?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}&includePrePost=false`;

  try {
    const upstream = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!upstream.ok) {
      res.setHeader('Access-Control-Allow-Origin', allowOrigin);
      return res.status(200).json({ error: `No data: upstream returned ${upstream.status}`, chart: null });
    }

    const data = await upstream.json();

    // Cache on Vercel CDN edge — 5 min for intraday, 1 hr for daily+
    const isIntraday = interval.endsWith('m') || interval.endsWith('h');
    const maxAge = isIntraday ? 300 : 3600;
    res.setHeader('Cache-Control', `s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 2}`);
    res.setHeader('Access-Control-Allow-Origin', allowOrigin);

    return res.json(data);
  } catch (err) {
    // Log server-side only; never return the exception message to the client.
    console.error('[chart] upstream fetch failed:', err?.message || err);
    return res.status(502).json({ error: 'upstream request failed' });
  }
}
