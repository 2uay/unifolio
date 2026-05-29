/**
 * Vercel serverless function — proxies Yahoo Finance historical chart API.
 * Returns daily OHLC + adjusted close for a given symbol over a date range.
 *
 * Used by the Behavioral v2 detectors (chase pattern, capitulation,
 * holding-period performance) to look up the price context around each
 * Buy/Sell transaction.
 *
 * Query params:
 *   symbol — single ticker (e.g. VFV.TO, SHOP, AAPL)
 *   from   — ISO date (YYYY-MM-DD) or unix-seconds — start of the window (inclusive)
 *   to     — ISO date (YYYY-MM-DD) or unix-seconds — end of the window (inclusive)
 *
 * Returns: {
 *   symbol, currency,
 *   bars: [{ date: 'YYYY-MM-DD', open, high, low, close, adjClose, volume }, ...]
 * }
 *
 * The Yahoo chart endpoint returns a sparse array (some indexes are null for
 * non-trading days), so we filter to bars where at least `close` is present.
 */

const SAFE_ORIGINS = ['https://unifolio.app', 'http://localhost:5173', 'http://localhost:5174'];

function allowedOrigin(req) {
  const appOrigin = process.env.APP_ORIGIN;
  if (appOrigin) return appOrigin;
  const reqOrigin = req?.headers?.origin;
  return SAFE_ORIGINS.includes(reqOrigin) ? reqOrigin : SAFE_ORIGINS[1];
}

function toUnixSeconds(value) {
  if (value === undefined || value === null || value === '') return null;
  // Already unix seconds?
  if (typeof value === 'number') return Math.floor(value);
  const n = Number(value);
  if (Number.isFinite(n) && /^\d+$/.test(String(value))) return Math.floor(n);
  // Treat as ISO date — anchor to noon UTC to avoid timezone-edge surprises.
  const ms = Date.parse(`${value}T12:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

function toIsoDate(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return d.toISOString().slice(0, 10);
}

async function fetchYahooBars(symbol, from, to) {
  // Yahoo's `/v8/finance/chart` is the modern endpoint Yahoo's own web UI uses.
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=${from}&period2=${to}&interval=1d&events=div%2Csplit&includePrePost=false`;
  const upstream = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!upstream.ok) {
    return { bars: [], error: `yahoo ${upstream.status}`, currency: null, source: 'yahoo' };
  }
  const json = await upstream.json();
  const result = json?.chart?.result?.[0];
  if (!result) return { bars: [], error: 'yahoo no result', currency: null, source: 'yahoo' };
  const timestamps = result.timestamp || [];
  const ind = result.indicators?.quote?.[0] || {};
  const adj = result.indicators?.adjclose?.[0]?.adjclose || [];
  const bars = [];
  for (let i = 0; i < timestamps.length; i++) {
    const close = ind.close?.[i];
    if (close === null || close === undefined) continue;
    bars.push({
      date: toIsoDate(timestamps[i]),
      open: ind.open?.[i] ?? null,
      high: ind.high?.[i] ?? null,
      low: ind.low?.[i] ?? null,
      close,
      adjClose: adj[i] ?? null,
      volume: ind.volume?.[i] ?? null,
    });
  }
  return { bars, currency: result.meta?.currency || null, source: 'yahoo' };
}

// Stooq fallback — free, no API key, completely separate rate-limit pool
// from Yahoo. CSV format. Symbol convention: .US suffix for US stocks
// (AAPL → aapl.us), Canadian stocks use .CA (SHOP.TO → shop.ca). The
// caller passes the raw user ticker; we normalize here.
function stooqSymbol(rawSymbol) {
  const s = String(rawSymbol).trim().toUpperCase();
  // CA-suffixed listings → .ca on Stooq
  const caMatch = s.match(/^(.+?)\.(TO|NEO|NE|V|CN|TSX|CSE|AQ)$/);
  if (caMatch) return `${caMatch[1].toLowerCase()}.ca`;
  // Bare ticker → assume US listing
  return `${s.toLowerCase()}.us`;
}

async function fetchStooqBars(symbol, fromIso, toIso) {
  const sym = stooqSymbol(symbol);
  // Stooq expects YYYYMMDD with no dashes, inclusive bounds.
  const d1 = fromIso.replace(/-/g, '');
  const d2 = toIso.replace(/-/g, '');
  const url = `https://stooq.com/q/d/l/?s=${sym}&d1=${d1}&d2=${d2}&i=d`;
  const upstream = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Unifolio/1.0)' },
  });
  if (!upstream.ok) return { bars: [], error: `stooq ${upstream.status}`, currency: null, source: 'stooq' };
  const text = await upstream.text();
  // Stooq returns "No data" as a plain string when nothing matches.
  if (!text || text.startsWith('No data') || !text.includes(',')) {
    return { bars: [], error: 'stooq empty', currency: null, source: 'stooq' };
  }
  // CSV: Date,Open,High,Low,Close,Volume
  const lines = text.trim().split('\n');
  const bars = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 5) continue;
    const close = Number(cols[4]);
    if (!Number.isFinite(close)) continue;
    bars.push({
      date: cols[0],
      open: Number(cols[1]) || null,
      high: Number(cols[2]) || null,
      low: Number(cols[3]) || null,
      close,
      adjClose: close, // Stooq doesn't expose adjusted-close as a separate field on free CSV
      volume: Number(cols[5]) || null,
    });
  }
  return { bars, currency: null, source: 'stooq' };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin(req));

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(200).end();
  }

  const { symbol } = req.query;
  if (!symbol) return res.status(400).json({ error: 'symbol is required' });

  const from = toUnixSeconds(req.query.from);
  const to = toUnixSeconds(req.query.to) ?? Math.floor(Date.now() / 1000);
  if (!from || from >= to) {
    return res.status(400).json({ error: 'from is required and must precede to' });
  }

  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=43200');

  try {
    // Primary: Yahoo. Fast, rich, but rate-limits aggressively. Failure
    // modes worth handling: HTTP 429 (Too Many Requests), 503 (Service
    // Unavailable), or 200-but-empty (no data for the symbol/window).
    const yahoo = await fetchYahooBars(symbol, from, to);
    if (yahoo.bars.length > 0) {
      return res.json({ symbol, currency: yahoo.currency, source: yahoo.source, bars: yahoo.bars });
    }

    // Fallback: Stooq. Separate provider, separate rate-limit pool, free.
    // Covers most US + CA listings. Behavioral-pattern detectors only need
    // closing prices around trade dates, so OHLCV from Stooq is sufficient.
    const fromIso = toIsoDate(from);
    const toIso = toIsoDate(to);
    const stooq = await fetchStooqBars(symbol, fromIso, toIso);
    if (stooq.bars.length > 0) {
      return res.json({ symbol, currency: stooq.currency, source: stooq.source, bars: stooq.bars });
    }

    return res.status(404).json({
      error: 'No bars from any source',
      attempted: [yahoo.error || 'yahoo empty', stooq.error || 'stooq empty'],
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
