// Unit tests for the Unifolio tax engine.
// Anchored to the actual implementation in src/lib/taxEngine.js:
//   - calcACBByTicker        — Adjusted Cost Base aggregation per ticker
//   - detectSuperficialLosses — 30-day repurchase rule (CRA superficial loss)
//   - calcCapitalGainsByYear  — registered-account sheltering, gain/loss split
//   - calcTaxSummary          — annual rollup + 50% capital-gains inclusion rate
import { describe, it, expect } from 'vitest';
import {
  calcACBByTicker,
  detectSuperficialLosses,
  calcCapitalGainsByYear,
  calcDividendsByYear,
  calcTaxSummary,
  csvField,
  exportT5008CSV,
} from '@/lib/taxEngine.js';
import { escapeCSV } from '@/lib/exportEngine.js';

// ─── calcACBByTicker ──────────────────────────────────────────

describe('calcACBByTicker', () => {
  it('computes ACB per share as totalCost / totalShares from purchase_history', () => {
    const holdings = [
      {
        ticker: 'AAPL',
        purchase_history: [
          { date: '2025-01-10', qty: 10, price: 100 }, // $1000
          { date: '2025-06-15', qty: 10, price: 150 }, // $1500
        ],
      },
    ];
    const acb = calcACBByTicker(holdings, []);
    expect(acb.AAPL.totalShares).toBe(20);
    expect(acb.AAPL.totalCost).toBe(2500);
    // ACB = 2500 / 20 = 125
    expect(acb.AAPL.acb).toBe(125);
    expect(acb.AAPL.lots).toHaveLength(2);
  });

  it('uppercases tickers and is keyed by uppercase symbol', () => {
    const acb = calcACBByTicker([{ ticker: 'shop', purchase_history: [{ qty: 5, price: 80 }] }], []);
    expect(acb.SHOP).toBeDefined();
    expect(acb.shop).toBeUndefined();
  });

  it('accepts the `quantity` alias for lot size', () => {
    const acb = calcACBByTicker(
      [{ ticker: 'VTI', purchase_history: [{ date: '2025-02-02', quantity: 4, price: 250 }] }],
      [],
    );
    expect(acb.VTI.totalShares).toBe(4);
    expect(acb.VTI.acb).toBe(250);
  });

  it('layers in Buy transactions not already in purchase_history', () => {
    const holdings = [{ ticker: 'MSFT', purchase_history: [{ date: '2025-01-01', qty: 10, price: 300 }] }];
    const txns = [
      { transaction_type: 'Buy', ticker: 'MSFT', date: '2025-03-01', quantity: 5, price: 400, total_amount: 2000 },
    ];
    const acb = calcACBByTicker(holdings, txns);
    // 10 @ 300 = 3000, plus 5 @ 400 = 2000 -> 5000 / 15 shares
    expect(acb.MSFT.totalShares).toBe(15);
    expect(acb.MSFT.totalCost).toBe(5000);
    expect(acb.MSFT.acb).toBeCloseTo(5000 / 15, 8);
  });

  it('de-dupes a Buy transaction that matches an existing lot by date+qty', () => {
    const holdings = [{ ticker: 'NVDA', purchase_history: [{ date: '2025-05-05', qty: 8, price: 500 }] }];
    const txns = [
      { transaction_type: 'Buy', ticker: 'NVDA', date: '2025-05-05', quantity: 8, price: 500, total_amount: 4000 },
    ];
    const acb = calcACBByTicker(holdings, txns);
    // The transaction is recognised as already-counted -> single lot only
    expect(acb.NVDA.lots).toHaveLength(1);
    expect(acb.NVDA.totalShares).toBe(8);
    expect(acb.NVDA.totalCost).toBe(4000);
  });

  it('creates a fresh entry from a Buy transaction with no matching holding', () => {
    const txns = [
      { transaction_type: 'Buy', ticker: 'TSLA', date: '2025-04-04', quantity: 3, price: 200, total_amount: 600 },
    ];
    const acb = calcACBByTicker([], txns);
    expect(acb.TSLA.totalShares).toBe(3);
    expect(acb.TSLA.acb).toBe(200);
  });

  it('falls back to qty*price when a Buy transaction has no total_amount', () => {
    const txns = [{ transaction_type: 'Buy', ticker: 'AMD', date: '2025-07-07', quantity: 10, price: 90 }];
    const acb = calcACBByTicker([], txns);
    expect(acb.AMD.totalCost).toBe(900);
    expect(acb.AMD.acb).toBe(90);
  });

  it('sorts lots chronologically', () => {
    const holdings = [
      {
        ticker: 'GOOG',
        purchase_history: [
          { date: '2025-09-09', qty: 1, price: 10 },
          { date: '2025-01-01', qty: 1, price: 20 },
          { date: '2025-05-05', qty: 1, price: 30 },
        ],
      },
    ];
    const acb = calcACBByTicker(holdings, []);
    expect(acb.GOOG.lots.map(l => l.date)).toEqual(['2025-01-01', '2025-05-05', '2025-09-09']);
  });

  it('returns acb 0 for a ticker with zero shares', () => {
    const acb = calcACBByTicker([{ ticker: 'EMPTY', purchase_history: [] }], []);
    expect(acb.EMPTY.totalShares).toBe(0);
    expect(acb.EMPTY.acb).toBe(0);
  });

  it('tolerates null/undefined inputs', () => {
    expect(calcACBByTicker(null, null)).toEqual({});
    expect(calcACBByTicker(undefined, undefined)).toEqual({});
  });

  it('ignores holdings without a ticker', () => {
    const acb = calcACBByTicker([{ purchase_history: [{ qty: 1, price: 1 }] }], []);
    expect(Object.keys(acb)).toHaveLength(0);
  });
});

// ─── detectSuperficialLosses ──────────────────────────────────

describe('detectSuperficialLosses', () => {
  it('flags a loss sale repurchased within 30 days', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2025-03-15', realized_gain_loss_amount: -500 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'AAPL', date: '2025-03-25', quantity: 10, price: 100 }, // 10 days after
    ];
    const warnings = detectSuperficialLosses(realized, txns);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].ticker).toBe('AAPL');
    expect(warnings[0].lossAmount).toBe(-500);
    expect(warnings[0].nearbyBuys[0].date).toBe('2025-03-25');
  });

  it('flags a repurchase within 30 days BEFORE the loss sale', () => {
    const realized = [
      { ticker: 'SHOP', close_date: '2025-06-20', realized_gain_loss_amount: -100 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'SHOP', date: '2025-06-01', quantity: 5, price: 80 }, // 19 days before
    ];
    const warnings = detectSuperficialLosses(realized, txns);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].ticker).toBe('SHOP');
  });

  it('does NOT flag when the repurchase is more than 30 days away', () => {
    const realized = [
      { ticker: 'MSFT', close_date: '2025-01-01', realized_gain_loss_amount: -200 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'MSFT', date: '2025-02-15', quantity: 3, price: 300 }, // 45 days after
    ];
    expect(detectSuperficialLosses(realized, txns)).toHaveLength(0);
  });

  it('does NOT flag a GAIN sale even with a nearby repurchase', () => {
    const realized = [
      { ticker: 'NVDA', close_date: '2025-05-10', realized_gain_loss_amount: 800 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'NVDA', date: '2025-05-12', quantity: 2, price: 500 },
    ];
    expect(detectSuperficialLosses(realized, txns)).toHaveLength(0);
  });

  it('matches tickers case-insensitively between sell and buy', () => {
    const realized = [
      { ticker: 'voo', close_date: '2025-08-08', realized_gain_loss_amount: -50 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'VOO', date: '2025-08-20', quantity: 1, price: 400 },
    ];
    expect(detectSuperficialLosses(realized, txns)).toHaveLength(1);
  });

  it('does not flag different tickers', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2025-03-15', realized_gain_loss_amount: -500 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'MSFT', date: '2025-03-20', quantity: 1, price: 300 },
    ];
    expect(detectSuperficialLosses(realized, txns)).toHaveLength(0);
  });

  it('treats the 30-day window as inclusive at exactly 30 days', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2025-04-01', realized_gain_loss_amount: -100 },
    ];
    const txns = [
      { transaction_type: 'Buy', ticker: 'AAPL', date: '2025-05-01', quantity: 1, price: 100 }, // exactly 30 days
    ];
    expect(detectSuperficialLosses(realized, txns)).toHaveLength(1);
  });

  it('returns no warnings for empty / null inputs', () => {
    expect(detectSuperficialLosses([], [])).toEqual([]);
    expect(detectSuperficialLosses(null, null)).toEqual([]);
  });
});

// ─── calcCapitalGainsByYear ───────────────────────────────────

describe('calcCapitalGainsByYear', () => {
  it('buckets realized positions by close-date year and splits gains vs losses', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-03-01', account_id: 'cash1', realized_gain_loss_amount: 1000 },
      { id: '2', ticker: 'B', close_date: '2024-07-01', account_id: 'cash1', realized_gain_loss_amount: -300 },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const byYear = calcCapitalGainsByYear(realized, accounts);
    expect(byYear[2024].gains).toHaveLength(1);
    expect(byYear[2024].losses).toHaveLength(1);
    expect(byYear[2024].taxableGain).toBe(700); // 1000 - 300
  });

  it('shelters gains in registered accounts (TFSA/RRSP/FHSA/LIRA)', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-03-01', account_id: 'tfsa1', realized_gain_loss_amount: 5000 },
    ];
    const accounts = [{ id: 'tfsa1', account_type: 'TFSA' }];
    const byYear = calcCapitalGainsByYear(realized, accounts);
    expect(byYear[2024].sheltered).toBe(5000);
    expect(byYear[2024].taxableGain).toBe(0);
    expect(byYear[2024].gains).toHaveLength(0);
  });

  it('derives realized gain from proceeds - cost when amount is absent', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-01-01', account_id: 'cash1', total_sale_value: 1200, total_cost_basis: 1000 },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const byYear = calcCapitalGainsByYear(realized, accounts);
    expect(byYear[2024].gains[0].realizedGL).toBe(200);
    expect(byYear[2024].taxableGain).toBe(200);
  });

  it('marks an unregistered account as not sheltered', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-01-01', account_id: 'm1', realized_gain_loss_amount: 100 },
    ];
    const byYear = calcCapitalGainsByYear(realized, [{ id: 'm1', account_type: 'Margin' }]);
    expect(byYear[2024].gains[0].isRegistered).toBe(false);
  });

  it('skips positions with no close_date', () => {
    const byYear = calcCapitalGainsByYear(
      [{ id: '1', ticker: 'A', realized_gain_loss_amount: 100, account_id: 'c' }],
      [{ id: 'c', account_type: 'Cash' }],
    );
    expect(Object.keys(byYear)).toHaveLength(0);
  });
});

// ─── calcDividendsByYear ──────────────────────────────────────

describe('calcDividendsByYear', () => {
  it('sums Dividend and Interest transactions, splitting taxable vs sheltered', () => {
    const txns = [
      { transaction_type: 'Dividend', date: '2025-02-01', total_amount: 100, account_id: 'cash1' },
      { transaction_type: 'Interest', date: '2025-03-01', total_amount: 25, account_id: 'cash1' },
      { transaction_type: 'Dividend', date: '2025-04-01', total_amount: 50, account_id: 'rrsp1' },
    ];
    const accounts = [
      { id: 'cash1', account_type: 'Cash' },
      { id: 'rrsp1', account_type: 'RRSP' },
    ];
    const byYear = calcDividendsByYear(txns, accounts);
    expect(byYear[2025].total).toBe(175);
    expect(byYear[2025].taxable).toBe(125); // 100 + 25 in Cash
    expect(byYear[2025].sheltered).toBe(50); // RRSP
  });

  it('ignores non-income transaction types', () => {
    const txns = [{ transaction_type: 'Buy', date: '2025-01-01', total_amount: 1000, account_id: 'c' }];
    const byYear = calcDividendsByYear(txns, [{ id: 'c', account_type: 'Cash' }]);
    expect(Object.keys(byYear)).toHaveLength(0);
  });
});

// ─── FX conversion paths (C1 fix) ────────────────────────────

describe('FX conversion — C1 path (calcCapitalGainsByYear + calcDividendsByYear)', () => {
  const USD_TO_CAD = 1.35;
  const fxFn = (amount, from) => from === 'USD' ? amount * USD_TO_CAD : amount;
  const fxOptions = { fx: fxFn, baseCurrency: 'CAD' };

  it('converts a USD realized gain to CAD before adding to taxableGain', () => {
    const realized = [
      { id: '1', ticker: 'AAPL', close_date: '2024-06-01', account_id: 'cash1',
        realized_gain_loss_amount: 1000, currency: 'USD' },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const byYear = calcCapitalGainsByYear(realized, accounts, fxOptions);
    // 1000 USD × 1.35 = 1350 CAD
    expect(byYear[2024].taxableGain).toBeCloseTo(1350, 6);
    expect(byYear[2024].gains[0].realizedGLBase).toBeCloseTo(1350, 6);
    expect(byYear[2024].baseCurrency).toBe('CAD');
  });

  it('converts USD and CAD positions independently and sums in CAD', () => {
    const realized = [
      { id: '1', ticker: 'AAPL', close_date: '2024-06-01', account_id: 'cash1',
        realized_gain_loss_amount: 200, currency: 'USD' },  // 200 × 1.35 = 270 CAD
      { id: '2', ticker: 'SHOP.TO', close_date: '2024-07-01', account_id: 'cash1',
        realized_gain_loss_amount: 150, currency: 'CAD' },  // 150 CAD as-is
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const byYear = calcCapitalGainsByYear(realized, accounts, fxOptions);
    // 270 + 150 = 420 CAD net taxable gain
    expect(byYear[2024].taxableGain).toBeCloseTo(420, 6);
  });

  it('accepts a bare converter function (alternate calling convention)', () => {
    const realized = [
      { id: '1', ticker: 'MSFT', close_date: '2024-01-01', account_id: 'cash1',
        realized_gain_loss_amount: 400, currency: 'USD' },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    // Pass fxFn directly as a bare function — normalizeFxOptions defaults baseCurrency to 'CAD'
    const byYear = calcCapitalGainsByYear(realized, accounts, fxFn);
    // 400 × 1.35 = 540 CAD
    expect(byYear[2024].taxableGain).toBeCloseTo(540, 6);
    expect(byYear[2024].baseCurrency).toBe('CAD');
  });

  it('converts a USD dividend to CAD in calcDividendsByYear', () => {
    const txns = [
      { transaction_type: 'Dividend', date: '2025-03-01', total_amount: 80,
        currency: 'USD', account_id: 'cash1' },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const byYear = calcDividendsByYear(txns, accounts, fxOptions);
    // 80 USD × 1.35 = 108 CAD
    expect(byYear[2025].taxable).toBeCloseTo(108, 6);
    expect(byYear[2025].total).toBeCloseTo(108, 6);
    expect(byYear[2025].entries[0].amountBase).toBeCloseTo(108, 6);
  });

  it('falls back to the native amount when the converter returns NaN for an unknown currency', () => {
    // Simulates a missing FX rate: converter returns NaN for GBP.
    // toBase() has a guard: Number.isFinite(converted) ? converted : n — so no NaN leaks.
    const strictFx = (amount, from) => {
      if (from === 'USD') return amount * 1.35;
      if (from === 'CAD') return amount;
      return NaN; // unknown currency — no rate available
    };
    const realized = [
      { id: '1', ticker: 'LSE_STOCK', close_date: '2024-08-01', account_id: 'cash1',
        realized_gain_loss_amount: 500, currency: 'GBP' },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const byYear = calcCapitalGainsByYear(realized, accounts, { fx: strictFx, baseCurrency: 'CAD' });
    // Falls back to native amount (500) — no NaN propagates
    expect(Number.isFinite(byYear[2024].taxableGain)).toBe(true);
    expect(byYear[2024].taxableGain).toBeCloseTo(500, 6);
  });
});

// ─── calcTaxSummary ───────────────────────────────────────────

describe('calcTaxSummary', () => {
  it('applies the Canadian 50% capital-gains inclusion rate on net gains', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-06-01', account_id: 'cash1', realized_gain_loss_amount: 10000 },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const summary = calcTaxSummary(realized, [], accounts);
    const y2024 = summary.find(s => s.year === 2024);
    expect(y2024.netTaxableGain).toBe(10000);
    expect(y2024.taxableInclusion).toBe(5000); // 50% inclusion
  });

  it('does NOT apply inclusion when the net result is a loss', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-06-01', account_id: 'cash1', realized_gain_loss_amount: -4000 },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const summary = calcTaxSummary(realized, [], accounts);
    const y2024 = summary.find(s => s.year === 2024);
    expect(y2024.netTaxableGain).toBe(-4000);
    expect(y2024.taxableInclusion).toBe(0); // losses are not "included" — net gain only
  });

  it('nets gains against losses before applying the inclusion rate', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2024-01-01', account_id: 'cash1', realized_gain_loss_amount: 3000 },
      { id: '2', ticker: 'B', close_date: '2024-02-01', account_id: 'cash1', realized_gain_loss_amount: -1000 },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const summary = calcTaxSummary(realized, [], accounts);
    const y2024 = summary.find(s => s.year === 2024);
    expect(y2024.netTaxableGain).toBe(2000); // 3000 - 1000
    expect(y2024.taxableInclusion).toBe(1000); // 50% of net 2000
  });

  it('returns one entry per year, newest first', () => {
    const realized = [
      { id: '1', ticker: 'A', close_date: '2023-01-01', account_id: 'c', realized_gain_loss_amount: 100 },
      { id: '2', ticker: 'B', close_date: '2025-01-01', account_id: 'c', realized_gain_loss_amount: 200 },
    ];
    const summary = calcTaxSummary(realized, [], [{ id: 'c', account_type: 'Cash' }]);
    expect(summary.map(s => s.year)).toEqual([2025, 2023]);
  });

  it('includes dividend income and superficial-loss warnings in the yearly summary', () => {
    const realized = [
      { id: '1', ticker: 'AAPL', close_date: '2025-03-15', account_id: 'cash1', realized_gain_loss_amount: -500 },
    ];
    const txns = [
      { transaction_type: 'Dividend', date: '2025-04-01', total_amount: 80, account_id: 'cash1' },
      { transaction_type: 'Buy', ticker: 'AAPL', date: '2025-03-25', quantity: 10, price: 100 },
    ];
    const accounts = [{ id: 'cash1', account_type: 'Cash' }];
    const summary = calcTaxSummary(realized, txns, accounts);
    const y2025 = summary.find(s => s.year === 2025);
    expect(y2025.dividendIncome).toBe(80);
    expect(y2025.superficialWarnings).toHaveLength(1);
    expect(y2025.superficialWarnings[0].ticker).toBe('AAPL');
  });

  it('returns an empty array for no data', () => {
    expect(calcTaxSummary([], [], [])).toEqual([]);
  });
});

// ─── csvField (T5008 CSV escaping) ───────────────────────────

describe('csvField', () => {
  it('returns a plain value unchanged', () => {
    expect(csvField('AAPL')).toBe('AAPL');
  });

  it('wraps a value containing a comma in double quotes', () => {
    expect(csvField('Berkshire, Inc.')).toBe('"Berkshire, Inc."');
  });

  it('wraps a value containing a double-quote and doubles the embedded quote', () => {
    expect(csvField('say "hello"')).toBe('"say ""hello"""');
  });

  it('wraps a value containing a newline in double quotes', () => {
    expect(csvField('line1\nline2')).toBe('"line1\nline2"');
  });

  it('wraps a value containing a carriage return in double quotes', () => {
    expect(csvField('line1\rline2')).toBe('"line1\rline2"');
  });

  it('converts a numeric value to its string representation unchanged', () => {
    expect(csvField(12345.67)).toBe('12345.67');
  });

  it('returns an empty string for null', () => {
    expect(csvField(null)).toBe('');
  });

  it('returns an empty string for undefined', () => {
    expect(csvField(undefined)).toBe('');
  });
});

// ─── escapeCSV (exportEngine CSV escaping) ───────────────────

describe('escapeCSV', () => {
  it('returns a plain value unchanged', () => {
    expect(escapeCSV('VOO')).toBe('VOO');
  });

  it('wraps a value containing a comma in double quotes', () => {
    expect(escapeCSV('Apple, Inc.')).toBe('"Apple, Inc."');
  });

  it('wraps a value containing a double-quote and doubles the embedded quote', () => {
    expect(escapeCSV('the "best" fund')).toBe('"the ""best"" fund"');
  });

  it('wraps a value containing a newline in double quotes', () => {
    expect(escapeCSV('a\nb')).toBe('"a\nb"');
  });

  it('wraps a value containing a carriage return in double quotes', () => {
    expect(escapeCSV('a\rb')).toBe('"a\rb"');
  });

  it('converts a numeric value to its string representation unchanged', () => {
    expect(escapeCSV(9876.54)).toBe('9876.54');
  });

  it('returns an empty string for null', () => {
    expect(escapeCSV(null)).toBe('');
  });

  it('returns an empty string for undefined', () => {
    expect(escapeCSV(undefined)).toBe('');
  });
});

// ─── exportT5008CSV integration (field escaping applied) ──────

describe('exportT5008CSV CSV escaping integration', () => {
  it('produces a header row with 8 comma-separated columns', () => {
    const lines = captureT5008CSV([], []);
    expect(lines[0].split(',')).toHaveLength(8);
  });

  it('escapes a ticker that contains a comma', () => {
    const pos = { ticker: 'BRK,B', total_sale_value: 1000, total_cost_basis: 800, realized_gain_loss_amount: 200, quantity: 1, currency: 'USD', close_date: '2024-01-01' };
    const lines = captureT5008CSV([pos], []);
    expect(lines[1]).toContain('"BRK,B"');
  });

  it('does not shift columns when a security name has a comma', () => {
    const pos = { ticker: 'A,B', total_sale_value: 500, total_cost_basis: 400, realized_gain_loss_amount: 100, quantity: 2, currency: 'CAD', close_date: '2025-06-01', account_id: 'acc1' };
    const lines = captureT5008CSV([pos], [{ id: 'acc1', account_type: 'Cash' }]);
    // The row must still have exactly 8 fields when properly parsed
    expect(parseCSVRow(lines[1])).toHaveLength(8);
  });
});

// ─── test helpers ─────────────────────────────────────────────

// Intercept the Blob → anchor click sequence used by exportT5008CSV and
// return the raw CSV text as an array of lines.
function captureT5008CSV(positions, accounts) {
  let captured = '';
  const origBlob = global.Blob;
  const origURL = global.URL;
  const origDocument = global.document;

  // Minimal stubs — only what exportT5008CSV actually touches.
  global.Blob = class {
    constructor([text]) { captured = text; }
  };
  global.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} };
  global.document = {
    createElement: () => ({ href: '', download: '', click() {} }),
  };

  exportT5008CSV(positions, accounts);

  global.Blob = origBlob;
  global.URL = origURL;
  global.document = origDocument;

  return captured.split('\n');
}

// Minimal RFC-4180 CSV row parser for test assertions.
function parseCSVRow(row) {
  const fields = [];
  let inQuotes = false;
  let field = '';
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (inQuotes) {
      if (ch === '"' && row[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { field += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { fields.push(field); field = ''; }
      else { field += ch; }
    }
  }
  fields.push(field);
  return fields;
}
