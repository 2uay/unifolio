/**
 * Vercel serverless function — proxies real OHLCV chart data.
 *
 * Primary source: Yahoo Finance (`/v8/finance/chart`). When Yahoo
 * rate-limits or returns empty, we fall back to Stooq's free CSV daily
 * bars and synthesize a Yahoo-compatible response shape so the client
 * code doesn't have to branch on source.
 *
 * NO synthetic / simulated data — the user must see real prices for
 * real tickers, or nothing. The client (StockChart) renders an explicit
 * "no chart data" state when both sources fail.
 *
 * Query params:
 *   ticker   — stock symbol (e.g. AAPL, VFV.TO)
 *   interval — bar size: 5m, 15m, 60m, 1d, 1wk, 1mo
 *   range    — time window: 1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, max
 */

const RANGE_DAYS_MAP = {
  '1d': 1, '5d': 5, '1mo': 30, '3mo': 90,
  '6mo': 180, '1y': 365, '2y': 730, '5y': 1825, 'max': 3650,
};

function toUnixSeconds(date) { return Math.floor(date.getTime() / 1000); }

async function fetchYahoo(ticker, interval, range) {
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}` +
    `?interval=${interval}&range=${range}&includePrePost=false`;
  const upstream = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!upstream.ok) return { ok: false, status: upstream.status };
  const data = await upstream.json();
  // Yahoo returns 200 with an error envelope when the symbol is unknown;
  // treat that as a soft-fail so the Stooq fallback can try.
  if (data?.chart?.error) return { ok: false, status: 200, reason: data.chart.error.code };
  const result = data?.chart?.result?.[0];
  if (!result?.timestamp?.length) return { ok: false, status: 200, reason: 'empty' };
  return { ok: true, body: data };
}

// Stooq symbol convention — bare US tickers → .us, Canadian listings → .ca
function stooqSymbol(rawSymbol) {
  const s = String(rawSymbol).trim().toUpperCase();
  const caMatch = s.match(/^(.+?)\.(TO|NEO|NE|V|CN|TSX|CSE|AQ)$/);
  if (caMatch) return `${caMatch[1].toLowerCase()}.ca`;
  return `${s.toLowerCase()}.us`;
}

async function fetchStooqDaily(ticker, days) {
  const sym = stooqSymbol(ticker);
  const today = new Date();
  const start = new Date(today.getTime() - days * 86400000);
  const d1 = `${start.getFullYear()}${String(start.getMonth() + 1).padStart(2, '0')}${String(start.getDate()).padStart(2, '0')}`;
  const d2 = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  const url = `https://stooq.com/q/d/l/?s=${sym}&d1=${d1}&d2=${d2}&i=d`;
  const upstream = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Unifolio/1.0)' },
  });
  if (!upstream.ok) return { ok: false, status: upstream.status };
  const text = await upstream.text();
  if (!text || text.startsWith('No data') || !text.includes(',')) {
    return { ok: false, status: 200, reason: 'empty' };
  }
  const lines = text.trim().split('\n');
  const ts = [], opens = [], highs = [], lows = [], closes = [], volumes = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 5) continue;
    const close = Number(cols[4]);
    if (!Number.isFinite(close)) continue;
    // Stooq date is YYYY-MM-DD. Anchor each bar to 16:00 UTC so the
    // client renders it as a calendar day in any TZ.
    const dt = new Date(`${cols[0]}T16:00:00Z`);
    ts.push(toUnixSeconds(dt));
    opens.push(Number(cols[1]) || close);
    highs.push(Number(cols[2]) || close);
    lows.push(Number(cols[3]) || close);
    closes.push(close);
    volumes.push(Number(cols[5]) || 0);
  }
  if (ts.length === 0) return { ok: false, status: 200, reason: 'empty' };
  // Synthesize a Yahoo-shaped response so the existing client parser
  // works without changes. The `meta` block is minimal but sufficient.
  return {
    ok: true,
    body: {
      chart: {
        result: [{
          meta: { symbol: ticker, currency: null, regularMarketPrice: closes[closes.length - 1], dataGranularity: '1d' },
          timestamp: ts,
          indicators: {
            quote: [{ open: opens, high: highs, low: lows, close: closes, volume: volumes }],
            adjclose: [{ adjclose: closes }],
          },
        }],
        error: null,
      },
      source: 'stooq',
    },
  };
}

export default async function handler(req, res) {
  const { ticker, interval = '1d', range = '1y' } = req.query;
  if (!ticker) return res.status(400).json({ error: 'ticker is required' });

  const isIntraday = interval.endsWith('m') || interval === '60m';
  const maxAge = isIntraday ? 300 : 3600;
  res.setHeader('Cache-Control', `s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 2}`);
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const yahoo = await fetchYahoo(ticker, interval, range);
    if (yahoo.ok) return res.json(yahoo.body);

    // Stooq only supports daily bars, so we only fall back for daily/weekly
    // requests. Intraday requests just propagate the Yahoo failure — the
    // client renders an explicit empty state rather than mixing daily
    // bars into an intraday view.
    if (!isIntraday) {
      const days = RANGE_DAYS_MAP[range] || 365;
      const stooq = await fetchStooqDaily(ticker, days);
      if (stooq.ok) return res.json(stooq.body);
    }

    return res.status(404).json({
      error: 'No chart data from any source',
      attempted: { yahoo: yahoo.reason || `status ${yahoo.status}`, stooq: isIntraday ? 'skipped (intraday)' : 'failed' },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
