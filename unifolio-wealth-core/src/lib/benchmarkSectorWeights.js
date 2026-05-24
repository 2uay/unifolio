// Sector weights for the benchmarks the Insights "Sector Drift" card
// compares user portfolios against. These are static — refresh once a
// quarter from each fund's official factsheet. Approximate values are
// fine: drift is a relative measure, off by a percentage point on the
// benchmark still gives the right qualitative answer ("you're 20pp
// overweight tech").
//
// Sources:
//   SPY  — SSGA factsheet (S&P 500 GICS sectors)
//   XIC  — iShares S&P/TSX Capped Composite factsheet
//
// LAST_REVIEWED is here so future maintainers know when to refresh.

export const BENCHMARK_LAST_REVIEWED = '2026-Q2';

// Canonical sector names. The Holdings table's `sector` field comes
// from Finnhub which uses these same labels (minor casing differences
// handled by the lookup in calcSectorDrift).
export const SECTOR_KEYS = [
  'Technology',
  'Financials',
  'Healthcare',
  'Consumer Discretionary',
  'Communication Services',
  'Industrials',
  'Consumer Staples',
  'Energy',
  'Utilities',
  'Real Estate',
  'Materials',
];

// Approximate S&P 500 sector weights, in percent. Sums to ~100.
export const SPY_WEIGHTS = {
  Technology:             28,
  Financials:             13,
  Healthcare:             13,
  'Consumer Discretionary': 11,
  'Communication Services': 9,
  Industrials:             8,
  'Consumer Staples':      6,
  Energy:                  4,
  Utilities:               3,
  'Real Estate':           3,
  Materials:               2,
};

// Approximate TSX Composite sector weights, in percent. Canadian
// market is heavily tilted toward Financials + Energy.
export const XIC_WEIGHTS = {
  Financials:             31,
  Energy:                  17,
  Industrials:             13,
  Technology:              9,
  Materials:               9,
  'Communication Services': 5,
  'Consumer Staples':       4,
  Utilities:                4,
  'Consumer Discretionary': 4,
  'Real Estate':            3,
  Healthcare:               1,
};

// Normalize sector strings — Finnhub returns "Technology" but other
// importers send "Information Technology" / "Tech" / "INFO TECH" etc.
function normalizeSector(s) {
  if (!s) return 'Unknown';
  const t = String(s).trim();
  if (/^info(rmation)?\s*tech/i.test(t) || /^tech$/i.test(t)) return 'Technology';
  if (/^financ/i.test(t)) return 'Financials';
  if (/^health/i.test(t)) return 'Healthcare';
  if (/^consumer\s+disc/i.test(t)) return 'Consumer Discretionary';
  if (/^consumer\s+stap/i.test(t)) return 'Consumer Staples';
  if (/^comm/i.test(t)) return 'Communication Services';
  if (/^indust/i.test(t)) return 'Industrials';
  if (/^energy/i.test(t)) return 'Energy';
  if (/^util/i.test(t)) return 'Utilities';
  if (/^real\s*estate/i.test(t)) return 'Real Estate';
  if (/^material/i.test(t)) return 'Materials';
  // Unknown / Other / Cash etc.
  return t;
}

/**
 * Compute the user's sector weights (% of total market value, in
 * display currency) and compare to a benchmark. Returns one row per
 * benchmark sector + an "Other / Unclassified" tail for user holdings
 * that don't map.
 *
 * @param {Array} holdings — active holdings with .sector and .market_value
 * @param {Function} convert — useCurrency().convert(amount, fromCurrency)
 * @param {Object} benchmarkWeights — e.g. SPY_WEIGHTS
 * @returns {Array} [{ sector, userPct, benchmarkPct, drift }]
 */
export function calcSectorDrift(holdings, convert, benchmarkWeights) {
  const totals = {};
  let grand = 0;
  holdings.forEach(h => {
    const sector = normalizeSector(h.sector);
    const mv = convert(Number(h.market_value || h.marketValue || 0), h.currency || 'USD');
    if (mv <= 0) return;
    totals[sector] = (totals[sector] || 0) + mv;
    grand += mv;
  });
  if (grand <= 0) return [];
  const userPct = Object.fromEntries(
    Object.entries(totals).map(([s, v]) => [s, (v / grand) * 100])
  );
  // Build the row set off the benchmark's sectors. Add an "Other" row
  // for any user sectors not in the benchmark (Cash, Unknown, etc.).
  const benchmarkSectors = Object.keys(benchmarkWeights);
  const rows = benchmarkSectors.map(sector => ({
    sector,
    userPct: userPct[sector] || 0,
    benchmarkPct: benchmarkWeights[sector] || 0,
    drift: (userPct[sector] || 0) - (benchmarkWeights[sector] || 0),
  }));
  const otherPct = Object.entries(userPct)
    .filter(([s]) => !benchmarkSectors.includes(s))
    .reduce((sum, [, v]) => sum + v, 0);
  if (otherPct > 0.5) {
    rows.push({ sector: 'Other / Unclassified', userPct: otherPct, benchmarkPct: 0, drift: otherPct });
  }
  // Sort by absolute drift descending so the biggest deviations
  // surface first.
  return rows.sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift));
}
