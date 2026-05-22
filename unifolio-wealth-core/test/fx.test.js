// Unit tests for FX conversion.
// Covers:
//   - exchangeRates.js: convertCurrency / fx / hasRate (CAD-based conversion)
//   - transactionEngine.js: fxRatesFromIBKRRates + resolveFx behaviour exercised
//     through buildHoldingsFromTransactions
//   - HOLDINGS_MATH.md §13: the engine never sums values across currencies
//     without converting — every per-position figure carries *_native and
//     *_base, and base totals are FX-translated.
import { describe, it, expect } from 'vitest';
import { convertCurrency, fx, hasRate } from '@/lib/exchangeRates.js';
import { fxRatesFromIBKRRates, buildHoldingsFromTransactions } from '@/lib/transactionEngine.js';

// ─── exchangeRates.js: convertCurrency / fx ───────────────────

describe('convertCurrency', () => {
  it('returns the amount unchanged when from === to', () => {
    expect(convertCurrency(100, 'USD', 'USD')).toBe(100);
    expect(convertCurrency(100, 'CAD', 'CAD')).toBe(100);
  });

  it('converts CAD -> USD using the seeded rate (1 CAD = 0.74 USD)', () => {
    expect(convertCurrency(100, 'CAD', 'USD')).toBeCloseTo(74, 6);
  });

  it('converts USD -> CAD as the inverse of the seeded rate', () => {
    // 100 USD / 0.74 = 135.135... CAD
    expect(convertCurrency(100, 'USD', 'CAD')).toBeCloseTo(100 / 0.74, 6);
  });

  it('round-trips USD -> CAD -> USD back to the original amount', () => {
    const inCad = convertCurrency(100, 'USD', 'CAD');
    expect(convertCurrency(inCad, 'CAD', 'USD')).toBeCloseTo(100, 6);
  });

  it('falls back to the original amount when a rate is unavailable (EUR has no rate)', () => {
    // EUR rate is null in the seeded RATES table — conversion must not invent a number.
    expect(convertCurrency(100, 'EUR', 'USD')).toBe(100);
    expect(convertCurrency(100, 'USD', 'EUR')).toBe(100);
  });

  it('fx() is an alias for convertCurrency', () => {
    expect(fx(50, 'CAD', 'USD')).toBe(convertCurrency(50, 'CAD', 'USD'));
  });
});

describe('hasRate', () => {
  it('reports rates that exist', () => {
    expect(hasRate('CAD')).toBe(true);
    expect(hasRate('USD')).toBe(true);
  });

  it('reports missing / null rates as unavailable', () => {
    expect(hasRate('EUR')).toBe(false);
    expect(hasRate('GBP')).toBe(false);
    expect(hasRate('ZZZ')).toBe(false);
  });
});

// ─── fxRatesFromIBKRRates ─────────────────────────────────────

describe('fxRatesFromIBKRRates', () => {
  it('indexes rate rows by date and stores both directions', () => {
    const out = fxRatesFromIBKRRates([
      { Date: '2026-01-05', FromCurrency: 'USD', ToCurrency: 'CAD', Rate: 1.35 },
    ]);
    expect(out['2026-01-05']['USD->CAD']).toBe(1.35);
    expect(out['2026-01-05']['CAD->USD']).toBeCloseTo(1 / 1.35, 10);
  });

  it('lower-case `from`/`to`/`date` field aliases are accepted and upper-cased', () => {
    const out = fxRatesFromIBKRRates([{ date: '2026-02-02', from: 'usd', to: 'cad', rate: 1.4 }]);
    expect(out['2026-02-02']['USD->CAD']).toBe(1.4);
  });

  it('skips malformed rows (missing currency or non-numeric rate)', () => {
    const out = fxRatesFromIBKRRates([
      { Date: '2026-01-01', FromCurrency: 'USD', Rate: 1.3 }, // no ToCurrency
      { Date: '2026-01-01', FromCurrency: 'USD', ToCurrency: 'CAD', Rate: 'abc' }, // bad rate
    ]);
    expect(out).toEqual({});
  });

  it('drops a row whose Rate is exactly 0 (documents a falsy-coalescing quirk)', () => {
    // BUG NOTE: the engine reads the rate as `Number(row.Rate || row.rate)`.
    // A literal `Rate: 0` is falsy, so `0 || undefined` -> undefined -> NaN,
    // and the row is skipped by the `!Number.isFinite(rate)` guard. A zero
    // FX rate is nonsensical anyway, so dropping it is safe — but it also
    // means a row with `Rate: 0` produces no entry at all (not an entry
    // with rate 0). This test pins the current behaviour.
    const out = fxRatesFromIBKRRates([
      { Date: '2026-01-01', FromCurrency: 'USD', ToCurrency: 'CAD', Rate: 0 },
    ]);
    expect(out['2026-01-01']).toBeUndefined();
  });

  it('never produces a non-finite (Infinity/NaN) inverse rate', () => {
    const out = fxRatesFromIBKRRates([
      { Date: '2026-01-01', FromCurrency: 'USD', ToCurrency: 'CAD', Rate: 1.35 },
    ]);
    Object.values(out['2026-01-01']).forEach(rate => {
      expect(Number.isFinite(rate)).toBe(true);
    });
  });
});

// ─── resolveFx behaviour via buildHoldingsFromTransactions ────
// resolveFx is module-private; exercise it through the public engine entry.

describe('resolveFx (exercised through buildHoldingsFromTransactions)', () => {
  const asOf = '2026-01-31';

  it('translates a CAD position into a USD base via the dated FX quote', () => {
    const fxRates = fxRatesFromIBKRRates([
      { Date: '2026-01-10', FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.74 },
      { Date: '2026-01-31', FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.75 },
    ]);
    const txns = [
      {
        id: 't1', account_id: 'a1', ticker: 'SHOP.TO', currency: 'CAD',
        transaction_type: 'buy', date: '2026-01-10', quantity: 10, price: 100, total_amount: 1000,
      },
    ];
    const [h] = buildHoldingsFromTransactions({
      transactions: txns, fxRates, asOf, baseCurrency: 'USD',
    });
    // Native currency stays CAD; market value (native) = 10 * 100 = 1000 CAD.
    expect(h.currency).toBe('CAD');
    expect(h.market_value).toBe(1000);
    // Base figure is FX-translated at the as-of rate (0.75): 1000 CAD -> 750 USD.
    expect(h.market_value_base).toBeCloseTo(750, 6);
    // Cost basis base uses the per-lot historical rate (0.74).
    expect(h.cost_basis_base).toBeCloseTo(740, 6);
  });

  it('uses a rate of 1.0 when native currency equals base currency', () => {
    const txns = [
      {
        id: 't1', account_id: 'a1', ticker: 'AAPL', currency: 'USD',
        transaction_type: 'buy', date: '2026-01-10', quantity: 5, price: 200, total_amount: 1000,
      },
    ];
    const [h] = buildHoldingsFromTransactions({
      transactions: txns, fxRates: {}, asOf, baseCurrency: 'USD',
    });
    expect(h.market_value).toBe(h.market_value_base);
    expect(h.cost_basis).toBe(h.cost_basis_base);
  });

  it('walks back up to 14 days to find a quote when the exact date is missing', () => {
    const fxRates = fxRatesFromIBKRRates([
      { Date: '2026-01-20', FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.70 },
    ]);
    // No quote on 2026-01-31; resolveFx walks back to 2026-01-20 (11 days).
    const txns = [
      {
        id: 't1', account_id: 'a1', ticker: 'ENB.TO', currency: 'CAD',
        transaction_type: 'buy', date: '2026-01-20', quantity: 10, price: 50, total_amount: 500,
      },
    ];
    const [h] = buildHoldingsFromTransactions({
      transactions: txns, fxRates, asOf, baseCurrency: 'USD',
    });
    // market_value (native) 500 CAD -> base at 0.70 = 350 USD.
    expect(h.market_value_base).toBeCloseTo(350, 6);
  });

  it('falls back to 1.0 when no quote exists within the 14-day window', () => {
    const fxRates = fxRatesFromIBKRRates([
      { Date: '2025-01-01', FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.74 },
    ]);
    const txns = [
      {
        id: 't1', account_id: 'a1', ticker: 'BNS.TO', currency: 'CAD',
        transaction_type: 'buy', date: '2026-01-20', quantity: 10, price: 60, total_amount: 600,
      },
    ];
    const [h] = buildHoldingsFromTransactions({
      transactions: txns, fxRates, asOf, baseCurrency: 'USD',
    });
    // No quote within 14 days -> fallback rate 1.0, base == native.
    expect(h.market_value_base).toBe(h.market_value);
  });
});

// ─── HOLDINGS_MATH.md §13: no cross-currency summing without FX ─

describe('cross-currency aggregation safety (HOLDINGS_MATH.md §13)', () => {
  const asOf = '2026-01-31';
  // 1 CAD = 0.75 USD on the snapshot date.
  const fxRates = fxRatesFromIBKRRates([
    { Date: '2026-01-10', FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.75 },
    { Date: '2026-01-31', FromCurrency: 'CAD', ToCurrency: 'USD', Rate: 0.75 },
  ]);

  const mixedTxns = [
    {
      id: 'u1', account_id: 'a1', ticker: 'AAPL', currency: 'USD',
      transaction_type: 'buy', date: '2026-01-10', quantity: 10, price: 100, total_amount: 1000,
    },
    {
      id: 'c1', account_id: 'a1', ticker: 'SHOP.TO', currency: 'CAD',
      transaction_type: 'buy', date: '2026-01-10', quantity: 10, price: 100, total_amount: 1000,
    },
  ];

  it('each holding exposes both a native and a base market value', () => {
    const holdings = buildHoldingsFromTransactions({
      transactions: mixedTxns, fxRates, asOf, baseCurrency: 'USD',
    });
    holdings.forEach(h => {
      expect(typeof h.market_value).toBe('number');       // native
      expect(typeof h.market_value_base).toBe('number');  // base
      expect(typeof h.cost_basis).toBe('number');
      expect(typeof h.cost_basis_base).toBe('number');
    });
  });

  it('the base value of a CAD position differs from its native value (it is converted)', () => {
    const holdings = buildHoldingsFromTransactions({
      transactions: mixedTxns, fxRates, asOf, baseCurrency: 'USD',
    });
    const cad = holdings.find(h => h.currency === 'CAD');
    // 1000 CAD market value -> 750 USD base. If the engine summed without
    // converting, these would be equal — they must not be.
    expect(cad.market_value).toBe(1000);
    expect(cad.market_value_base).toBeCloseTo(750, 6);
    expect(cad.market_value_base).not.toBe(cad.market_value);
  });

  it('summing *_base across mixed-currency holdings is a true converted total', () => {
    const holdings = buildHoldingsFromTransactions({
      transactions: mixedTxns, fxRates, asOf, baseCurrency: 'USD',
    });
    // Correct portfolio total in USD: 1000 USD + (1000 CAD * 0.75) = 1750 USD.
    const totalBase = holdings.reduce((s, h) => s + h.market_value_base, 0);
    expect(totalBase).toBeCloseTo(1750, 6);

    // Naive native sum (the WRONG way) would give 2000 — proving the
    // *_base column is what callers must aggregate.
    const naiveNativeSum = holdings.reduce((s, h) => s + h.market_value, 0);
    expect(naiveNativeSum).toBe(2000);
    expect(totalBase).not.toBeCloseTo(naiveNativeSum, 6);
  });

  it('a USD position is unchanged when the base currency is USD', () => {
    const holdings = buildHoldingsFromTransactions({
      transactions: mixedTxns, fxRates, asOf, baseCurrency: 'USD',
    });
    const usd = holdings.find(h => h.currency === 'USD');
    expect(usd.market_value_base).toBe(usd.market_value);
  });
});
