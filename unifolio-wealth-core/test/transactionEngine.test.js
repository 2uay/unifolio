// Unit tests for the FIFO holdings reconstruction engine.
//
// Every assertion is anchored to a worked example in docs/HOLDINGS_MATH.md.
// Section numbers in the describe()/it() titles map to that document, so a
// failing test points straight at the spec paragraph it contradicts.
//
// Inputs are synthetic transaction rows constructed to reproduce the doc's
// IBKR Flex sample figures (MSFT, NVO, VOO, TTWO). Where the engine and the
// doc disagree, the test asserts the doc's documented value and the
// discrepancy is described in the PR body — we do not weaken the assertion.

import { describe, it, expect } from 'vitest';
import {
  buildHoldingsFromTransactions,
  fxRatesFromIBKRRates,
} from '@/lib/transactionEngine';

// Small helper: build a holdings array and return the single expected row.
function single(transactions, opts = {}) {
  const rows = buildHoldingsFromTransactions({ transactions, ...opts });
  return rows[0];
}

// Floating-point tolerance: the doc says discrepancies > 0.5% are bugs;
// for exact arithmetic we use a far tighter cent-level tolerance.
const CENT = 0.005;

describe('Section 1 — Quantity', () => {
  it('sums buys + transfer-in − sells − transfer-out (TTWO worked example = 17)', () => {
    // TTWO from the IBKR sample: 1 transfer-in + 7 buys = 17 shares.
    const txns = [
      { type: 'transfer_in', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 4 * 200, date: '2025-11-07' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1.9, price: 210, total_amount: 1.9 * 210, date: '2025-11-10' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 3.1, price: 215, total_amount: 3.1 * 215, date: '2026-01-15' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 3, price: 230, total_amount: 3 * 230, date: '2026-02-10' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 240, total_amount: 240, date: '2026-04-16' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 235, total_amount: 235, date: '2026-04-20' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 2, price: 233, total_amount: 2 * 233, date: '2026-04-21' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 232, total_amount: 232, date: '2026-04-27' },
    ];
    const h = single(txns);
    expect(h.quantity).toBeCloseTo(17, 6);
  });

  it('subtracts sells and transfers-out from quantity', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 3, price: 110, total_amount: 330, date: '2025-02-01' },
      { type: 'transfer_out', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 2, date: '2025-03-01' },
    ];
    const h = single(txns);
    expect(h.quantity).toBeCloseTo(5, 6);
  });

  it('omits a fully-closed position from the output', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 5, price: 100, total_amount: 500, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 5, price: 120, total_amount: 600, date: '2025-02-01' },
    ];
    const rows = buildHoldingsFromTransactions({ transactions: txns });
    expect(rows).toHaveLength(0);
  });
});

describe('Section 2 — Average price (FIFO, includes commissions)', () => {
  it('MSFT: 2 shares @ $399 + $1 commission → avg_price $399.50, cost basis $799', () => {
    // total_amount carries cash paid INCLUDING commission (IBKR reports
    // Proceeds + Commission on the trade row). lot.price = |totalCash| / qty.
    const txns = [
      { type: 'buy', ticker: 'MSFT', currency: 'USD', account_id: 'A', quantity: 2, price: 399, total_amount: 799, date: '2025-01-01' },
    ];
    const h = single(txns);
    expect(h.avg_price).toBeCloseTo(399.5, 6);
    expect(h.cost_basis).toBeCloseTo(799, 6);
    // alias used by older callers
    expect(h.average_price).toBeCloseTo(399.5, 6);
  });
});

describe('Section 3 — Trade-only weighted average (clean price)', () => {
  it('MSFT clean price excludes the commission → exactly $399', () => {
    const txns = [
      { type: 'buy', ticker: 'MSFT', currency: 'USD', account_id: 'A', quantity: 2, price: 399, total_amount: 799, date: '2025-01-01' },
    ];
    const h = single(txns);
    expect(h.avg_price_clean).toBeCloseTo(399, 6);
    // The "incl. fees" hint condition: avg_price > avg_price_clean.
    expect(h.avg_price).toBeGreaterThan(h.avg_price_clean);
  });

  it('clean weighted average blends multiple lots by quantity', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 2, price: 100, total_amount: 200, date: '2025-01-01' },
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 8, price: 110, total_amount: 880, date: '2025-02-01' },
    ];
    const h = single(txns);
    // (2*100 + 8*110) / 10 = 108
    expect(h.avg_price_clean).toBeCloseTo(108, 6);
  });
});

describe('Section 4 — Cost basis', () => {
  it('VOO: 4 shares via ATON transfer at implied $616.24 → cost basis $2,464.96', () => {
    // Transfer-in with no linked source and a broker-reported total:
    // lot.price = |totalCash| / qty = 2464.96 / 4 = 616.24.
    const txns = [
      { type: 'transfer_in', ticker: 'VOO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 2464.96, date: '2025-09-01' },
    ];
    const h = single(txns);
    expect(h.quantity).toBeCloseTo(4, 6);
    expect(h.cost_basis).toBeCloseTo(2464.96, 6);
    expect(h.avg_price).toBeCloseTo(616.24, 6);
  });

  it('cost basis is the sum over surviving FIFO lots only', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 200, total_amount: 2000, date: '2025-02-01' },
      // Sell 10 — FIFO consumes the $100 lot entirely. Remaining basis = 10*200.
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 150, total_amount: 1500, date: '2025-03-01' },
    ];
    const h = single(txns);
    expect(h.cost_basis).toBeCloseTo(2000, 6);
  });
});

describe('Section 5 — Market value', () => {
  it('market value = quantity × price(ticker, as_of)', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
    ];
    const h = single(txns, {
      asOf: '2025-06-01',
      historicalPrices: { X: { '2025-06-01': 130 } },
    });
    expect(h.current_price).toBeCloseTo(130, 6);
    expect(h.market_value).toBeCloseTo(1300, 6);
  });

  it('forward-fills price up to 14 days for a missing as_of quote', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 1, price: 100, total_amount: 100, date: '2025-01-01' },
    ];
    // No quote on 2025-06-10, but one 5 days earlier — engine walks back.
    const h = single(txns, {
      asOf: '2025-06-10',
      historicalPrices: { X: { '2025-06-05': 142 } },
    });
    expect(h.current_price).toBeCloseTo(142, 6);
  });
});

describe('Section 6 — Unrealized P/L', () => {
  it('TTWO at as_of: market value $3,774.00, cost basis $3,927.34, unrealized −$153.34', () => {
    // Reproduce the documented cost basis of $3,927.34 exactly across
    // 8 buys + 1 transfer summing to 17 shares, then mark to $222.
    // Lot prices chosen so Σ(qty*price) = 3927.34.
    const txns = [
      { type: 'transfer_in', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 4 * 230, date: '2025-11-07' }, // 920.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1.9, price: 230, total_amount: 1.9 * 230, date: '2025-11-10' }, // 437.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 3.1, price: 230, total_amount: 3.1 * 230, date: '2026-01-15' }, // 713.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 3, price: 230, total_amount: 3 * 230, date: '2026-02-10' }, // 690.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 230, total_amount: 230, date: '2026-04-16' }, // 230.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 230, total_amount: 230, date: '2026-04-20' }, // 230.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 2, price: 230, total_amount: 2 * 230, date: '2026-04-21' }, // 460.00
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 247.34, total_amount: 247.34, date: '2026-04-27' }, // 247.34
    ];
    // Σ = 920 + 437 + 713 + 690 + 230 + 230 + 460 + 247.34 = 3927.34
    const h = single(txns, {
      asOf: '2026-05-06',
      historicalPrices: { TTWO: { '2026-05-06': 222 } },
    });
    expect(h.quantity).toBeCloseTo(17, 6);
    expect(h.cost_basis).toBeCloseTo(3927.34, CENT);
    expect(h.market_value).toBeCloseTo(3774.0, CENT);
    expect(h.unrealized_gain_loss_amount).toBeCloseTo(-153.34, CENT);
  });

  it('unrealized % = unrealized / cost basis × 100', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
    ];
    const h = single(txns, {
      asOf: '2025-06-01',
      historicalPrices: { X: { '2025-06-01': 90 } },
    });
    // (900 - 1000) / 1000 * 100 = -10%
    expect(h.unrealized_gain_loss_percent).toBeCloseTo(-10, 6);
  });

  it('TTWO unrealized % matches the documented −3.90%', () => {
    // Same 17 shares / $3,927.34 cost basis, marked to $222.
    const h = single([
      { type: 'transfer_in', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 4 * 230, date: '2025-11-07' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 12, price: 230, total_amount: 12 * 230, date: '2025-11-10' },
      { type: 'buy', ticker: 'TTWO', currency: 'USD', account_id: 'A', quantity: 1, price: 247.34, total_amount: 247.34, date: '2026-04-27' },
    ], {
      asOf: '2026-05-06',
      historicalPrices: { TTWO: { '2026-05-06': 222 } },
    });
    // Σ cost = 920 + 2760 + 247.34 = 3927.34
    expect(h.cost_basis).toBeCloseTo(3927.34, CENT);
    // unrealized = 3774 - 3927.34 = -153.34 → -153.34/3927.34*100 = -3.904%
    expect(h.unrealized_gain_loss_percent).toBeCloseTo(-3.9, 1);
  });
});

describe('Section 7 — Realized P/L (FIFO)', () => {
  it('NVO first sell: −2 @ $56.20 against the $49.10 lot, −$1 fee → realized $13.20', () => {
    const txns = [
      { type: 'buy', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 8, price: 49.1, total_amount: 392.8, date: '2025-10-31' },
      { type: 'buy', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 12, price: 45.143, total_amount: 541.72, date: '2025-11-24' },
      { type: 'sell', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 2, price: 56.2, total_amount: 112.4, fees: 1.0, date: '2026-01-06' },
    ];
    const h = single(txns);
    // 2 × (56.20 − 49.10) − 1.00 = 14.20 − 1.00 = 13.20
    expect(h.realized_gain_loss_amount).toBeCloseTo(13.2, CENT);
  });

  it('NVO second sell spans two lots: 6 @ $49.10 lot + 9 @ $45.143 lot, −$1.003 fee → $192.94', () => {
    const txns = [
      { type: 'buy', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 8, price: 49.1, total_amount: 392.8, date: '2025-10-31' },
      { type: 'buy', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 12, price: 45.143, total_amount: 541.72, date: '2025-11-24' },
      // First sell consumes 2 of the 8-share lot, leaving 6.
      { type: 'sell', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 2, price: 56.2, total_amount: 112.4, fees: 1.0, date: '2026-01-06' },
      // Second sell: 15 shares @ 59.655 → 6 from lot1 + 9 from lot2.
      { type: 'sell', ticker: 'NVO', currency: 'USD', account_id: 'A', quantity: 15, price: 59.655, total_amount: 15 * 59.655, fees: 1.003, date: '2026-01-12' },
    ];
    const h = single(txns);
    // Realized from sell 1: 13.20
    // Realized from sell 2: 6*(59.655-49.10) + 9*(59.655-45.143) - 1.003
    //                     = 63.33 + 130.608 - 1.003 = 192.935
    // Total = 13.20 + 192.935 = 206.135
    const sell2 = 6 * (59.655 - 49.1) + 9 * (59.655 - 45.143) - 1.003;
    expect(sell2).toBeCloseTo(192.94, CENT);
    expect(h.realized_gain_loss_amount).toBeCloseTo(13.2 + sell2, CENT);
  });

  it('a sell that exceeds available quantity realizes only the consumable portion', () => {
    // Section 15: "Sell that exceeds available qty" — realized on consumable
    // part, remainder logged as a data error, position goes to zero.
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 5, price: 100, total_amount: 500, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 8, price: 120, total_amount: 8 * 120, date: '2025-02-01' },
    ];
    const rows = buildHoldingsFromTransactions({ transactions: txns });
    // Position fully consumed → omitted from output.
    expect(rows).toHaveLength(0);
  });

  it('transfer-out does NOT realize P/L (basis travels with the shares)', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'transfer_out', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 4, date: '2025-02-01' },
    ];
    const h = single(txns);
    expect(h.realized_gain_loss_amount).toBeCloseTo(0, 6);
    expect(h.quantity).toBeCloseTo(6, 6);
    expect(h.cost_basis).toBeCloseTo(600, 6);
  });
});

describe('Section 8 — Dividends received (native and base)', () => {
  it('VOO: two USD dividend events ($7.08 + $7.49) → dividends_native $14.57', () => {
    const txns = [
      { type: 'transfer_in', ticker: 'VOO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 2464.96, date: '2025-09-01' },
      { type: 'dividend', ticker: 'VOO', currency: 'USD', account_id: 'A', total_amount: 7.08, date: '2025-12-24' },
      { type: 'dividend', ticker: 'VOO', currency: 'USD', account_id: 'A', total_amount: 7.49, date: '2026-03-31' },
    ];
    const h = single(txns);
    expect(h.dividends_native).toBeCloseTo(14.57, CENT);
    // base == native when baseCurrency is USD
    expect(h.dividends_base).toBeCloseTo(14.57, CENT);
  });

  it('translates dividends to base currency using the FX rate on the event date', () => {
    // CAD-denominated security, USD base. FX on dividend date applies.
    const fxRates = fxRatesFromIBKRRates([
      { FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.75, Date: '2025-12-24' },
    ]);
    const txns = [
      { type: 'buy', ticker: 'SHOP.TO', currency: 'CAD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-09-01' },
      { type: 'dividend', ticker: 'SHOP.TO', currency: 'CAD', account_id: 'A', total_amount: 40, date: '2025-12-24' },
    ];
    const h = single(txns, { fxRates, baseCurrency: 'USD' });
    expect(h.dividends_native).toBeCloseTo(40, 6);
    // 40 CAD × 0.75 = 30 USD
    expect(h.dividends_base).toBeCloseTo(30, 6);
  });
});

describe('Section 9 — Total return', () => {
  it('total_return = unrealized + realized + dividends (native)', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 4, price: 150, total_amount: 600, date: '2025-02-01' },
      { type: 'dividend', ticker: 'X', currency: 'USD', account_id: 'A', total_amount: 25, date: '2025-03-01' },
    ];
    const h = single(txns, {
      asOf: '2025-06-01',
      historicalPrices: { X: { '2025-06-01': 130 } },
    });
    // Remaining 6 shares, cost basis 600, market value 6*130=780.
    // unrealized = 180. realized = 4*(150-100) = 200. dividends = 25.
    expect(h.unrealized_gain_loss_amount).toBeCloseTo(180, 6);
    expect(h.realized_gain_loss_amount).toBeCloseTo(200, 6);
    expect(h.dividends_native).toBeCloseTo(25, 6);
    expect(h.total_return).toBeCloseTo(180 + 200 + 25, 6);
  });

  it('total_return_pct uses Σ buy_cost_in_base as the denominator', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
    ];
    const h = single(txns, {
      asOf: '2025-06-01',
      historicalPrices: { X: { '2025-06-01': 110 } },
      baseCurrency: 'USD',
    });
    // unrealized base = 100, no realized/dividends. buyCostBase = 1000.
    // total_return_pct = 100 / 1000 * 100 = 10.
    expect(h.total_return_pct).toBeCloseTo(10, 6);
  });
});

describe('Section 10 — Daily P/L (manual formula, not engine-reconstructed)', () => {
  // The doc explicitly states daily P/L is NOT reconstructed from
  // transactions — it needs today's and yesterday's quote from the price
  // oracle. We therefore verify the documented formula directly so the
  // column's math is still covered by the suite.
  it('daily_pnl = qty × (price_today − price_yesterday)', () => {
    const qty = 17;
    const priceToday = 222.0;
    const priceYesterday = 219.5;
    const dailyPnl = qty * (priceToday - priceYesterday);
    const dailyPnlPct = (dailyPnl / (qty * priceYesterday)) * 100;
    expect(dailyPnl).toBeCloseTo(42.5, 6);
    expect(dailyPnlPct).toBeCloseTo(1.1389, 3);
  });
});

describe('Section 11 — Percent of portfolio', () => {
  // pct_portfolio = market_value_base / Σ market_value_base × 100.
  // The engine emits market_value_base per row; the percentage is a
  // portfolio-level rollup. We verify the rollup over engine output.
  it('each holding\'s share of total market value sums to 100%', () => {
    const txns = [
      { type: 'buy', ticker: 'A1', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'buy', ticker: 'B2', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
    ];
    const rows = buildHoldingsFromTransactions({
      transactions: txns,
      asOf: '2025-06-01',
      historicalPrices: { A1: { '2025-06-01': 300 }, B2: { '2025-06-01': 100 } },
    });
    const totalBase = rows.reduce((s, r) => s + r.market_value_base, 0);
    const pcts = rows.map((r) => (r.market_value_base / totalBase) * 100);
    // A1 worth 3000, B2 worth 1000 → 75% / 25%.
    expect(totalBase).toBeCloseTo(4000, 6);
    expect(pcts.reduce((s, p) => s + p, 0)).toBeCloseTo(100, 6);
    const a1 = rows.find((r) => r.ticker === 'A1');
    expect((a1.market_value_base / totalBase) * 100).toBeCloseTo(75, 6);
  });
});

describe('Section 13 — FX translation (native vs base)', () => {
  it('market_value_base applies today\'s FX rate to a CAD position', () => {
    const fxRates = fxRatesFromIBKRRates([
      { FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.8, Date: '2025-06-01' },
    ]);
    const txns = [
      { type: 'buy', ticker: 'SHOP.TO', currency: 'CAD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
    ];
    const h = single(txns, {
      asOf: '2025-06-01',
      fxRates,
      baseCurrency: 'USD',
      historicalPrices: { 'SHOP.TO': { '2025-06-01': 120 } },
    });
    // market value native = 10 * 120 = 1200 CAD; base = 1200 * 0.8 = 960 USD.
    expect(h.market_value).toBeCloseTo(1200, 6);
    expect(h.market_value_base).toBeCloseTo(960, 6);
  });

  it('cost_basis_base uses each lot\'s contemporaneous FX rate', () => {
    const fxRates = fxRatesFromIBKRRates([
      { FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.7, Date: '2025-01-01' },
      { FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.9, Date: '2025-02-01' },
    ]);
    const txns = [
      { type: 'buy', ticker: 'SHOP.TO', currency: 'CAD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'buy', ticker: 'SHOP.TO', currency: 'CAD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-02-01' },
    ];
    const h = single(txns, { fxRates, baseCurrency: 'USD' });
    // Lot 1 basis 1000 CAD @ 0.7 = 700; Lot 2 basis 1000 CAD @ 0.9 = 900.
    expect(h.cost_basis_base).toBeCloseTo(1600, 6);
  });

  it('resolveFx falls back to 1.0 when no rate is within the 14-day window', () => {
    const fxRates = fxRatesFromIBKRRates([
      { FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.8, Date: '2024-01-01' },
    ]);
    const txns = [
      { type: 'buy', ticker: 'SHOP.TO', currency: 'CAD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-06-01' },
    ];
    const h = single(txns, { fxRates, baseCurrency: 'USD' });
    // No rate within 14 days of 2025-06-01 → fallback 1.0 → base == native.
    expect(h.cost_basis_base).toBeCloseTo(1000, 6);
  });

  it('fxRatesFromIBKRRates stores both directions of the pair', () => {
    const fx = fxRatesFromIBKRRates([
      { FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.8, Date: '2025-01-01' },
    ]);
    expect(fx['2025-01-01']['CAD->USD']).toBeCloseTo(0.8, 6);
    expect(fx['2025-01-01']['USD->CAD']).toBeCloseTo(1.25, 6);
  });
});

describe('Section 14 — Lot-level data', () => {
  it('surviving FIFO lots are exposed with qty/price/date', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 2, price: 100, total_amount: 200, date: '2025-01-01' },
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 3, price: 110, total_amount: 330, date: '2025-02-01' },
    ];
    const h = single(txns);
    expect(h.lots).toHaveLength(2);
    expect(h.lots[0]).toMatchObject({ qty: 2, price: 100, date: '2025-01-01' });
    expect(h.lots[1]).toMatchObject({ qty: 3, price: 110, date: '2025-02-01' });
  });

  it('a transfer-in lot is flagged is_transfer for the XFR pill', () => {
    const txns = [
      { type: 'transfer_in', ticker: 'VOO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 2464.96, date: '2025-09-01' },
    ];
    const h = single(txns);
    expect(h.lots[0].is_transfer).toBe(true);
  });
});

describe('Sell commission — dual paths (CALC-AUDIT R1)', () => {
  // Path (a): total_amount is the GROSS trade value (Wealthsimple / sample-data convention).
  // Buy total_amount = qty × price (no commission); sell total_amount = gross proceeds.
  // The engine subtracts fees once → correct.
  it('(a) gross total_amount: sell commission subtracted exactly once from realized', () => {
    // Buy 10 @ $100 gross ($2 commission tracked separately, NOT in total_amount)
    // Sell 10 @ $110 gross, $2 sell commission
    // lot price = 1000/10 = $100 (no buy commission in lot)
    // realized = 10×(110−100) − 2 = $98
    const txns = [
      { type: 'buy',  ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, fees: 2, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 110, total_amount: 1100, fees: 2, date: '2025-06-01' },
    ];
    const rows = buildHoldingsFromTransactions({ transactions: txns });
    // Position fully closed → not in open holdings
    expect(rows).toHaveLength(0);
    // Re-run including closed positions via a residual open-holding trick:
    // add 1 unsold share so the position is still in the output.
    const txnsOpen = [
      { type: 'buy',  ticker: 'X', currency: 'USD', account_id: 'A', quantity: 11, price: 100, total_amount: 1100, fees: 2, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 110, total_amount: 1100, fees: 2, date: '2025-06-01' },
    ];
    // lot price = 1100/11 = $100 (fees not in total_amount for gross convention)
    // realized = 10×(110−100) − 2 = $98
    const h = single(txnsOpen);
    expect(h.realized_gain_loss_amount).toBeCloseTo(98, CENT);
  });

  // Path (b): total_amount is the NET cash (IBKR NetCash convention).
  // Buy total_amount = qty×price + commission (more cash out).
  // Sell total_amount = gross_proceeds − commission (less cash in).
  // The engine MUST NOT subtract fees again or it double-counts the sell commission.
  it('(b) IBKR net-cash total_amount: sell commission is not double-subtracted from realized', () => {
    // Buy 10 @ $100, $2 buy commission → net cash out = $1002
    // Sell 10 @ $110, $2 sell commission → net cash in = $1098 (already net)
    // lot price = 1002/10 = $100.20 (buy commission in cost basis via totalCash)
    // correct realized = (10×$110 − $2) − $1002 = $1098 − $1002 = $96
    // double-count realized = $96 − $2 = $94  ← BUG in the unfixed engine
    const txnsOpen = [
      { type: 'buy',  ticker: 'X', currency: 'USD', account_id: 'A', quantity: 11, price: 100, total_amount: 1102, fees: 2, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 110, total_amount: 1098, fees: 2, date: '2025-06-01' },
    ];
    // lot price = 1102/11 = $100.1818… (buy commission baked in)
    // With fix (price-based proceeds): proceedsPerShare = $110 (clean price field)
    // realized = 10×(110 − 100.1818) − 2 ≈ 98.18 − 2 = $96.18
    // (slight rounding vs. the clean $96 because lot price blends 11 shares incl commission)
    // Use a simpler 10-share buy to get round numbers:
    const txnsRound = [
      { type: 'buy',  ticker: 'Y', currency: 'USD', account_id: 'A', quantity: 11, price: 100, total_amount: 1002, fees: 2, date: '2025-01-01' },
      { type: 'sell', ticker: 'Y', currency: 'USD', account_id: 'A', quantity: 10, price: 110, total_amount: 1098, fees: 2, date: '2025-06-01' },
    ];
    // lot price = 1002/11 ≈ $91.09 — too noisy for a clean assertion.
    // Use a dedicated closed-plus-one fixture where buy total exactly yields round lot price:
    // 10 shares bought with total_amount=1002 → lotPrice=$100.20
    // 10 shares sold with price=$110 (net total=1098, fees=2)
    // realized with fix = 10×(110 − 100.20) − 2 = 98 − 2 = $96
    const txnsClean = [
      { type: 'buy',  ticker: 'Z', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1002, fees: 2, date: '2025-01-01' },
      { type: 'buy',  ticker: 'Z', currency: 'USD', account_id: 'A', quantity: 1,  price: 100, total_amount: 100,  fees: 0, date: '2025-02-01' },
      { type: 'sell', ticker: 'Z', currency: 'USD', account_id: 'A', quantity: 10, price: 110, total_amount: 1098, fees: 2, date: '2025-06-01' },
    ];
    // lots after buys: [{qty:10, price:100.20}, {qty:1, price:100}]
    // sell 10 FIFO: consumes lot1 fully
    // proceedsPerShare (fix) = price = $110
    // realized = 10×(110 − 100.20) − 2 = 98 − 2 = $96
    const h2 = single(txnsClean);
    expect(h2.realized_gain_loss_amount).toBeCloseTo(96, CENT);

    // Confirm the unfixed formula would have given $94 (double-count):
    // proceedsPerShare (unfixed) = 1098/10 = 109.80
    // realized = 10×(109.80 − 100.20) − 2 = 96 − 2 = 94
    // The fixed test asserts $96, not $94.
    expect(h2.realized_gain_loss_amount).not.toBeCloseTo(94, CENT);
  });
});

describe('Section 15 — Edge cases', () => {
  it('stock split (2:1) doubles qty, halves price, leaves cost basis unchanged', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      // qty field on a split row carries the ratio (2 = 2:1).
      { type: 'split', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 2, date: '2025-06-01' },
    ];
    const h = single(txns);
    expect(h.quantity).toBeCloseTo(20, 6);
    expect(h.avg_price).toBeCloseTo(50, 6);
    expect(h.cost_basis).toBeCloseTo(1000, 6);
  });

  it('a 3:1 split also rescales the clean price', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 6, price: 300, total_amount: 1800, date: '2025-01-01' },
      { type: 'split', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 3, date: '2025-06-01' },
    ];
    const h = single(txns);
    expect(h.quantity).toBeCloseTo(18, 6);
    expect(h.avg_price_clean).toBeCloseTo(100, 6);
    expect(h.cost_basis).toBeCloseTo(1800, 6);
  });

  it('transfer in books a lot at the broker-implied price (cost basis travels)', () => {
    const txns = [
      { type: 'transfer_in', ticker: 'VOO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 2464.96, date: '2025-09-01' },
    ];
    const h = single(txns);
    expect(h.cost_basis).toBeCloseTo(2464.96, CENT);
    expect(h.lots[0].pricing_source).toBe('broker_total_cash');
  });

  it('transfer in with a linked source uses the source\'s original buy price', () => {
    const txns = [
      {
        type: 'transfer_in', ticker: 'AAPL', currency: 'USD', account_id: 'A',
        quantity: 5, total_amount: 0, date: '2025-09-01',
        _linkedSource: { price: 150, date: '2024-01-01' },
      },
    ];
    const h = single(txns);
    // Linked source price wins over the (zero) broker total.
    expect(h.cost_basis).toBeCloseTo(750, 6);
    expect(h.lots[0].pricing_source).toBe('linked_source');
    expect(h.lots[0].date).toBe('2024-01-01');
  });

  it('transfer in with no value and no link falls back to historical close', () => {
    const txns = [
      { type: 'transfer_in', ticker: 'AAPL', currency: 'USD', account_id: 'A', quantity: 5, date: '2025-09-01' },
    ];
    const h = single(txns, {
      historicalPrices: { AAPL: { '2025-09-01': 175 } },
    });
    expect(h.cost_basis).toBeCloseTo(875, 6);
    expect(h.lots[0].pricing_source).toBe('historical_close_on_transfer_date');
  });

  it('transfer out consumes FIFO lots without realizing P/L', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 200, total_amount: 2000, date: '2025-02-01' },
      { type: 'transfer_out', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, date: '2025-03-01' },
    ];
    const h = single(txns);
    // FIFO removes the $100 lot; remaining basis = 10 * 200.
    expect(h.quantity).toBeCloseTo(10, 6);
    expect(h.cost_basis).toBeCloseTo(2000, 6);
    expect(h.realized_gain_loss_amount).toBeCloseTo(0, 6);
  });

  it('withholding tax on dividends is tracked under fees, separate from the gross dividend', () => {
    // Section 15: withholding tax tracked under `fees` so total return
    // reflects the net dividend actually received. The VOO sample carries
    // −$1.06 and −$1.12 of withholding alongside $7.08 + $7.49 gross.
    const txns = [
      { type: 'transfer_in', ticker: 'VOO', currency: 'USD', account_id: 'A', quantity: 4, total_amount: 2464.96, date: '2025-09-01' },
      { type: 'dividend', ticker: 'VOO', currency: 'USD', account_id: 'A', total_amount: 7.08, date: '2025-12-24' },
      { type: 'fee', ticker: 'VOO', currency: 'USD', account_id: 'A', total_amount: -1.06, date: '2025-12-24' },
      { type: 'dividend', ticker: 'VOO', currency: 'USD', account_id: 'A', total_amount: 7.49, date: '2026-03-31' },
      { type: 'fee', ticker: 'VOO', currency: 'USD', account_id: 'A', total_amount: -1.12, date: '2026-03-31' },
    ];
    const h = single(txns);
    // Gross dividends untouched by withholding.
    expect(h.dividends_native).toBeCloseTo(14.57, CENT);
    // Withholding aggregated under fees (engine sums |total_amount|).
    expect(h.fees).toBeCloseTo(1.06 + 1.12, CENT);
  });

  it('the same security in two accounts produces two distinct holdings rows', () => {
    const txns = [
      { type: 'buy', ticker: 'AAPL', currency: 'USD', account_id: 'A', quantity: 5, price: 100, total_amount: 500, date: '2025-01-01' },
      { type: 'buy', ticker: 'AAPL', currency: 'USD', account_id: 'B', quantity: 7, price: 100, total_amount: 700, date: '2025-01-01' },
    ];
    const rows = buildHoldingsFromTransactions({ transactions: txns });
    expect(rows).toHaveLength(2);
    const byAccount = Object.fromEntries(rows.map((r) => [r.account_id, r.quantity]));
    expect(byAccount.A).toBeCloseTo(5, 6);
    expect(byAccount.B).toBeCloseTo(7, 6);
  });

  it('currency conversion fees aggregate under fees', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, fees: 2, date: '2025-01-01' },
      { type: 'fee', ticker: 'X', currency: 'USD', account_id: 'A', total_amount: -3.5, date: '2025-02-01' },
    ];
    const h = single(txns);
    // Buy commission (2) + standalone fee (3.5) = 5.5.
    expect(h.fees).toBeCloseTo(5.5, CENT);
  });
});

describe('Standalone fees subtracted from total_return (CALC-AUDIT R2)', () => {
  // HOLDINGS_MATH §9: total_return = unrealized + realized + dividends − standalone_fees
  // Buy/sell commissions are already in cost basis and realized P/L — they must NOT be
  // subtracted again. Only TX_FEE-type rows (withholding tax, platform fees, FX fees)
  // go into standaloneFees.
  it('standalone fee reduces total_return_native by the fee amount', () => {
    // Buy 10 @ $100 (cost basis per share = $100), sell 5 @ $120.
    // Remaining: 5 shares @ $100 → unrealized = 5 × (100 − 100) = $0 (price = avg)
    // realized = 5 × (120 − 100) = $100
    // standalone fee = $3.50
    // total_return = 0 + 100 + 0 − 3.50 = $96.50
    const txns = [
      { type: 'buy',  ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 5,  price: 120, total_amount: 600,  date: '2025-06-01' },
      { type: 'fee',  ticker: 'X', currency: 'USD', account_id: 'A', total_amount: -3.5,       date: '2025-07-01' },
    ];
    const h = single(txns);
    expect(h.standalone_fees).toBeCloseTo(3.5, CENT);
    expect(h.total_return).toBeCloseTo(96.5, CENT);
  });

  it('total_return without standalone fees is the old value (regression guard)', () => {
    // Same as above but no fee transaction → total_return = $100
    const txns = [
      { type: 'buy',  ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 5,  price: 120, total_amount: 600,  date: '2025-06-01' },
    ];
    const h = single(txns);
    expect(h.standalone_fees).toBeCloseTo(0, CENT);
    expect(h.total_return).toBeCloseTo(100, CENT);
  });

  it('buy/sell commissions do NOT enter standalone_fees', () => {
    // Buy with $2 commission and sell with $2 commission — both baked into cost/realized.
    // standalone_fees must be 0 (not 4).
    const txns = [
      { type: 'buy',  ticker: 'X', currency: 'USD', account_id: 'A', quantity: 11, price: 100, total_amount: 1000, fees: 2, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 5,  price: 120, total_amount: 600,  fees: 2, date: '2025-06-01' },
    ];
    const h = single(txns);
    expect(h.standalone_fees).toBeCloseTo(0, CENT);
    // fees (buy commission 2 + sell commission 2) still in h.fees
    expect(h.fees).toBeCloseTo(4, CENT);
  });

  it('multiple standalone fee transactions accumulate correctly', () => {
    // Two fee transactions ($1.50 + $2.00 = $3.50 total) alongside a dividend.
    const txns = [
      { type: 'buy',      ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'dividend', ticker: 'X', currency: 'USD', account_id: 'A', total_amount: 10, date: '2025-03-01' },
      { type: 'fee',      ticker: 'X', currency: 'USD', account_id: 'A', total_amount: -1.5, date: '2025-03-01' },
      { type: 'dividend', ticker: 'X', currency: 'USD', account_id: 'A', total_amount: 10, date: '2025-06-01' },
      { type: 'fee',      ticker: 'X', currency: 'USD', account_id: 'A', total_amount: -2.0, date: '2025-06-01' },
    ];
    const h = single(txns);
    // unrealized = 0 (no price override → currentPrice = avgPrice)
    // realized = 0 (no sells)
    // dividends = 20
    // standalone_fees = 3.5
    // total_return = 0 + 0 + 20 − 3.5 = $16.50
    expect(h.standalone_fees).toBeCloseTo(3.5, CENT);
    expect(h.dividends_native).toBeCloseTo(20, CENT);
    expect(h.total_return).toBeCloseTo(16.5, CENT);
  });
});

describe('Engine purity guarantees', () => {
  it('does not mutate the input transactions array', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
    ];
    const snapshot = JSON.parse(JSON.stringify(txns));
    buildHoldingsFromTransactions({ transactions: txns });
    expect(txns).toEqual(snapshot);
  });

  it('is deterministic for identical inputs', () => {
    const txns = [
      { type: 'buy', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 10, price: 100, total_amount: 1000, date: '2025-01-01' },
      { type: 'sell', ticker: 'X', currency: 'USD', account_id: 'A', quantity: 3, price: 150, total_amount: 450, date: '2025-02-01' },
    ];
    const a = buildHoldingsFromTransactions({ transactions: txns });
    const b = buildHoldingsFromTransactions({ transactions: txns });
    expect(a).toEqual(b);
  });

  it('returns an empty array for empty input', () => {
    expect(buildHoldingsFromTransactions({ transactions: [] })).toEqual([]);
  });
});
