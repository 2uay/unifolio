// Unit tests for the ETF X-Ray / overlap engine and the portfolio health score.
// Anchored to src/lib/etfOverlapEngine.js + src/lib/healthScore.js, using the
// static ETF_HOLDINGS lookup table in src/lib/etfHoldings.js.
import { describe, it, expect } from 'vitest';
import { buildEtfXRay, calcTrueExposure, getHeldETFs } from '@/lib/etfOverlapEngine.js';
import { calcHealthScore } from '@/lib/healthScore.js';

// Identity converter — engine multiplies value by 1, currency ignored.
const identity = (amount) => amount;

// ─── buildEtfXRay ─────────────────────────────────────────────

describe('buildEtfXRay', () => {
  it('returns one record per held ETF with weighted underlyings', () => {
    const holdings = [
      { ticker: 'VOO', position: 10, lastPrice: 400, currency: 'USD' }, // mv 4000
    ];
    const xray = buildEtfXRay(holdings, 4000, identity);
    expect(xray).toHaveLength(1);
    const voo = xray[0];
    expect(voo.ticker).toBe('VOO');
    expect(voo.name).toBe('Vanguard S&P 500');
    expect(voo.marketValue).toBe(4000);
    expect(voo.portfolioPct).toBeCloseTo(100, 6);
    expect(voo.underlyings).toHaveLength(10); // top-10 lookup
  });

  it('computes each underlying indirect value as marketValue * weight', () => {
    const holdings = [{ ticker: 'VOO', position: 10, lastPrice: 400, currency: 'USD' }]; // mv 4000
    const xray = buildEtfXRay(holdings, 4000, identity);
    const aapl = xray[0].underlyings.find(u => u.ticker === 'AAPL'); // weight 0.070
    expect(aapl.weightPct).toBeCloseTo(7.0, 6);
    expect(aapl.indirectValue).toBeCloseTo(4000 * 0.070, 6);
  });

  it('flags an underlying as overlapping when it is also held directly', () => {
    const holdings = [
      { ticker: 'VOO', position: 10, lastPrice: 400, currency: 'USD' },
      { ticker: 'AAPL', position: 5, lastPrice: 200, currency: 'USD' }, // direct holding
    ];
    const xray = buildEtfXRay(holdings, 5000, identity);
    const voo = xray.find(r => r.ticker === 'VOO');
    const aapl = voo.underlyings.find(u => u.ticker === 'AAPL');
    expect(aapl.overlapDirect).toBe(true);
    expect(voo.overlapTickers).toContain('AAPL');
    // MSFT is in the ETF but not held directly.
    expect(voo.underlyings.find(u => u.ticker === 'MSFT').overlapDirect).toBe(false);
  });

  it('ignores non-ETF holdings (only ETFs produce records)', () => {
    const holdings = [
      { ticker: 'AAPL', position: 5, lastPrice: 200, currency: 'USD' },
      { ticker: 'TSLA', position: 2, lastPrice: 300, currency: 'USD' },
    ];
    expect(buildEtfXRay(holdings, 1600, identity)).toEqual([]);
  });

  it('normalizes a .TO suffix to the base ETF ticker (VFV.TO -> VFV)', () => {
    const holdings = [{ ticker: 'VFV.TO', position: 100, lastPrice: 120, currency: 'CAD' }];
    const xray = buildEtfXRay(holdings, 12000, identity);
    expect(xray).toHaveLength(1);
    expect(xray[0].ticker).toBe('VFV');
  });

  it('sorts records by market value descending', () => {
    const holdings = [
      { ticker: 'VOO', position: 1, lastPrice: 400, currency: 'USD' }, // mv 400
      { ticker: 'QQQ', position: 10, lastPrice: 500, currency: 'USD' }, // mv 5000
    ];
    const xray = buildEtfXRay(holdings, 5400, identity);
    expect(xray.map(r => r.ticker)).toEqual(['QQQ', 'VOO']);
  });

  it('falls back to the market_value field when qty*price is zero', () => {
    const holdings = [{ ticker: 'VOO', position: 0, lastPrice: 0, market_value: 3000, currency: 'USD' }];
    const xray = buildEtfXRay(holdings, 3000, identity);
    expect(xray[0].marketValue).toBe(3000);
  });

  it('reports portfolioPct of 0 when portfolioTotal is 0', () => {
    const holdings = [{ ticker: 'VOO', position: 10, lastPrice: 400, currency: 'USD' }];
    const xray = buildEtfXRay(holdings, 0, identity);
    expect(xray[0].portfolioPct).toBe(0);
  });

  it('returns an empty array for empty / null holdings', () => {
    expect(buildEtfXRay([], 1000, identity)).toEqual([]);
    expect(buildEtfXRay(null, 1000, identity)).toEqual([]);
  });
});

// ─── getHeldETFs ──────────────────────────────────────────────

describe('getHeldETFs', () => {
  it('returns only the ETF tickers present in holdings', () => {
    const holdings = [
      { ticker: 'VOO' },
      { ticker: 'AAPL' },
      { ticker: 'XEQT' },
    ];
    const etfs = getHeldETFs(holdings);
    expect(etfs.map(e => e.ticker).sort()).toEqual(['VOO', 'XEQT']);
  });
});

// ─── calcTrueExposure ─────────────────────────────────────────

describe('calcTrueExposure', () => {
  it('returns an empty array when no ETFs are held', () => {
    const holdings = [{ ticker: 'AAPL', position: 10, lastPrice: 100, currency: 'USD' }];
    expect(calcTrueExposure(holdings, 1000, identity)).toEqual([]);
  });

  it('combines direct + indirect exposure for a stock also held inside an ETF', () => {
    // AAPL held directly AND inside VOO -> overlap should be reported.
    const holdings = [
      { ticker: 'AAPL', position: 1, lastPrice: 100, currency: 'USD' }, // mv 100 = 10% of 1000
      { ticker: 'VOO', position: 1, lastPrice: 900, currency: 'USD' },  // mv 900 = 90% of 1000
    ];
    const exposure = calcTrueExposure(holdings, 1000, identity);
    const aapl = exposure.find(e => e.ticker === 'AAPL');
    expect(aapl).toBeDefined();
    // direct 10%, indirect = 90% * 0.070 = 6.3%
    expect(aapl.directPct).toBeCloseTo(10, 6);
    expect(aapl.etfPct).toBeCloseTo(6.3, 6);
    expect(aapl.totalPct).toBeCloseTo(16.3, 6);
  });

  it('reports a stock shared by two ETFs even with no direct holding', () => {
    // AAPL appears in both VOO and QQQ -> sources.length >= 2 => overlap.
    const holdings = [
      { ticker: 'VOO', position: 1, lastPrice: 500, currency: 'USD' }, // 50%
      { ticker: 'QQQ', position: 1, lastPrice: 500, currency: 'USD' }, // 50%
    ];
    const exposure = calcTrueExposure(holdings, 1000, identity);
    const aapl = exposure.find(e => e.ticker === 'AAPL');
    expect(aapl).toBeDefined();
    expect(aapl.directPct).toBe(0);
    // 50%*0.070 (VOO) + 50%*0.090 (QQQ) = 3.5% + 4.5% = 8%
    expect(aapl.etfPct).toBeCloseTo(8, 6);
  });

  it('does NOT report a stock that appears only inside a single ETF with no direct holding', () => {
    // COST is only in QQQ; with one source and no direct holding -> not overlap.
    const holdings = [{ ticker: 'QQQ', position: 1, lastPrice: 1000, currency: 'USD' }];
    const exposure = calcTrueExposure(holdings, 1000, identity);
    expect(exposure.find(e => e.ticker === 'COST')).toBeUndefined();
  });

  it('flags high-concentration positions (>8% true exposure)', () => {
    // AAPL direct 10% + VOO indirect -> total > 8%.
    const holdings = [
      { ticker: 'AAPL', position: 1, lastPrice: 100, currency: 'USD' },
      { ticker: 'VOO', position: 1, lastPrice: 900, currency: 'USD' },
    ];
    const exposure = calcTrueExposure(holdings, 1000, identity);
    expect(exposure.find(e => e.ticker === 'AAPL').isHighConcentration).toBe(true);
  });

  it('sorts results by total exposure descending', () => {
    const holdings = [
      { ticker: 'VOO', position: 1, lastPrice: 500, currency: 'USD' },
      { ticker: 'QQQ', position: 1, lastPrice: 500, currency: 'USD' },
    ];
    const exposure = calcTrueExposure(holdings, 1000, identity);
    for (let i = 1; i < exposure.length; i += 1) {
      expect(exposure[i - 1].totalPct).toBeGreaterThanOrEqual(exposure[i].totalPct);
    }
  });

  it('returns an empty array for empty holdings or non-positive portfolio total', () => {
    expect(calcTrueExposure([], 1000, identity)).toEqual([]);
    expect(calcTrueExposure([{ ticker: 'VOO', position: 1, lastPrice: 1 }], 0, identity)).toEqual([]);
  });
});

// ─── calcHealthScore ──────────────────────────────────────────

describe('calcHealthScore', () => {
  it('returns an N/A result for an empty portfolio', () => {
    const res = calcHealthScore({ holdings: [], accounts: [], totalValue: 0, cashTotal: 0 });
    expect(res.grade).toBe('N/A');
    expect(res.score).toBe(0);
    expect(res.factors).toEqual([]);
  });

  it('produces a score in [0,100] with 8 scored factors', () => {
    const holdings = [
      { ticker: 'AAPL', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 80, asset_class: 'Stock' },
      { ticker: 'XEQT', lastPrice: 30, position: 100, sector: 'Diversified', currency: 'CAD', average_price: 25, asset_class: 'ETF' },
    ];
    const res = calcHealthScore({
      holdings,
      accounts: [{ id: 'a', account_type: 'TFSA' }, { id: 'b', account_type: 'Margin' }],
      totalValue: 4000,
      cashTotal: 200,
      portfolioSnapshots: [],
    });
    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(res.factors).toHaveLength(8);
    expect(['A', 'B', 'C', 'D']).toContain(res.grade);
  });

  it('penalises a single dominant holding (>40%) with a 0 concentration score', () => {
    const holdings = [
      { ticker: 'AAPL', lastPrice: 100, position: 90, sector: 'Tech', currency: 'USD', average_price: 100 },
      { ticker: 'MSFT', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 100 },
    ];
    const res = calcHealthScore({ holdings, accounts: [], totalValue: 10000, cashTotal: 0 });
    const conc = res.factors.find(f => f.id === 'concentration');
    expect(conc.score).toBe(0);
    expect(conc.good).toBe(false);
  });

  it('rewards a well-spread portfolio with a full concentration score', () => {
    const holdings = Array.from({ length: 10 }, (_, i) => ({
      ticker: `T${i}`, lastPrice: 100, position: 10, sector: `S${i}`, currency: 'USD', average_price: 90,
    }));
    const res = calcHealthScore({ holdings, accounts: [], totalValue: 10000, cashTotal: 0 });
    const conc = res.factors.find(f => f.id === 'concentration');
    expect(conc.score).toBe(20); // each ticker is 10% -> top1 < 0.15
  });

  it('gives the top score for a registered + non-registered account mix', () => {
    const holdings = [{ ticker: 'AAPL', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 90 }];
    const res = calcHealthScore({
      holdings,
      accounts: [{ id: 'a', account_type: 'TFSA' }, { id: 'b', account_type: 'Margin' }],
      totalValue: 1000,
      cashTotal: 0,
    });
    const acct = res.factors.find(f => f.id === 'accountTypes');
    expect(acct.score).toBe(10);
  });

  it('penalises a 100%-single-currency portfolio on the currency factor', () => {
    const holdings = [{ ticker: 'AAPL', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 90 }];
    const res = calcHealthScore({ holdings, accounts: [], totalValue: 1000, cashTotal: 0 });
    const cur = res.factors.find(f => f.id === 'currency');
    expect(cur.score).toBe(3); // >95% in one currency
  });

  it('penalises heavy cash drag (>30% cash)', () => {
    const holdings = [{ ticker: 'AAPL', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 90 }];
    const res = calcHealthScore({ holdings, accounts: [], totalValue: 1000, cashTotal: 500 });
    const cash = res.factors.find(f => f.id === 'cash');
    expect(cash.score).toBe(1); // 50% cash
  });

  it('rewards a strong unrealized gain buffer', () => {
    // bought at 50, now at 100 -> +100% unrealized gain.
    const holdings = [{ ticker: 'AAPL', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 50 }];
    const res = calcHealthScore({ holdings, accounts: [], totalValue: 1000, cashTotal: 0 });
    const gain = res.factors.find(f => f.id === 'unrealizedGain');
    expect(gain.score).toBe(15);
  });

  it('every factor score stays within its declared maximum', () => {
    const holdings = [
      { ticker: 'AAPL', lastPrice: 100, position: 10, sector: 'Tech', currency: 'USD', average_price: 80, asset_class: 'Stock' },
      { ticker: 'XEQT', lastPrice: 30, position: 50, sector: 'Diversified', currency: 'CAD', average_price: 25, asset_class: 'ETF' },
    ];
    const res = calcHealthScore({
      holdings, accounts: [{ id: 'a', account_type: 'TFSA' }], totalValue: 2500, cashTotal: 100,
    });
    res.factors.forEach(f => {
      expect(f.score).toBeGreaterThanOrEqual(0);
      expect(f.score).toBeLessThanOrEqual(f.max);
    });
    // Sum of factor scores equals the (pre-clamp, pre-round) total reflected in score.
    const factorSum = res.factors.reduce((s, f) => s + f.score, 0);
    expect(res.score).toBe(Math.round(Math.max(0, Math.min(100, factorSum))));
  });
});
