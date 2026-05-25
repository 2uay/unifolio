import { describe, it, expect } from 'vitest';
import { calculateUnifiedPortfolioMetrics } from '@/lib/unifiedAssetEngine.js';

// Minimal holding factory
const h = (overrides) => ({
  ticker: 'AAPL',
  name: 'Apple Inc.',
  currency: 'USD',
  quantity: 10,
  market_value: 1000,
  cost_basis: 800,
  daily_pnl_amount: 10,
  unrealized_gain_loss_amount: 200,
  status: 'Open',
  ...overrides,
});

const identity = (v) => v;

describe('calculateUnifiedPortfolioMetrics', () => {
  it('sums all holding market values into portfolioValue', () => {
    const holdings = [
      h({ ticker: 'AAPL', market_value: 1000 }),
      h({ ticker: 'MSFT', market_value: 2000 }),
    ];
    const result = calculateUnifiedPortfolioMetrics(holdings, [], [], [], [], identity);
    expect(result.portfolioValue).toBe(3000);
    expect(result.investmentHoldings).toBe(3000);
  });

  it('applies currency conversion via convertFn', () => {
    // USD holding converted 1.35x to CAD-base
    const usdToCAD = (v, currency) => currency === 'USD' ? v * 1.35 : v;
    const holdings = [
      h({ ticker: 'AAPL', currency: 'USD', market_value: 1000 }),
    ];
    const result = calculateUnifiedPortfolioMetrics(holdings, [], [], [], [], usdToCAD);
    expect(result.portfolioValue).toBeCloseTo(1350);
  });

  it('daily P/L % denominator is yesterday\'s portfolio value (portfolioValue - totalDailyPnl), not today\'s', () => {
    // portfolioValue = 10000, totalDailyPnl = 200
    // yesterday = 10000 - 200 = 9800
    // expected % = 200 / 9800 * 100 ≈ 2.0408...
    const holdings = [
      h({ ticker: 'AAPL', market_value: 6000, daily_pnl_amount: 120 }),
      h({ ticker: 'MSFT', market_value: 4000, daily_pnl_amount: 80 }),
    ];
    const result = calculateUnifiedPortfolioMetrics(holdings, [], [], [], [], identity);
    expect(result.totalDailyPnl).toBe(200);
    expect(result.portfolioValue).toBe(10000);
    // R8 invariant: denominator is yesterday's value
    const expectedPct = (200 / (10000 - 200)) * 100;
    expect(result.totalDailyPnlPercent).toBeCloseTo(expectedPct, 5);
    // Verify it differs from the wrong formula (dividing by today's value)
    const wrongPct = (200 / 10000) * 100;
    expect(result.totalDailyPnlPercent).not.toBeCloseTo(wrongPct, 5);
  });

  it('daily P/L % is 0 when portfolioValue equals totalDailyPnl (prevValue would be 0)', () => {
    // Edge case: all market value came from today's gain — yesterday's value is 0
    const holdings = [
      h({ ticker: 'AAPL', market_value: 500, daily_pnl_amount: 500 }),
    ];
    const result = calculateUnifiedPortfolioMetrics(holdings, [], [], [], [], identity);
    expect(result.totalDailyPnlPercent).toBe(0);
  });

  it('a holding with null daily_pnl_amount contributes 0 to aggregate daily P/L', () => {
    const holdings = [
      h({ ticker: 'AAPL', market_value: 1000, daily_pnl_amount: 50 }),
      h({ ticker: 'MSFT', market_value: 2000, daily_pnl_amount: null }),
    ];
    const result = calculateUnifiedPortfolioMetrics(holdings, [], [], [], [], identity);
    // null daily_pnl_amount → safeNumber returns 0 → contributes 0
    expect(result.totalDailyPnl).toBe(50);
  });

  it('excludes inactive holdings (quantity 0) from all aggregations', () => {
    const holdings = [
      h({ ticker: 'AAPL', market_value: 1000, quantity: 10, daily_pnl_amount: 20 }),
      h({ ticker: 'MSFT', market_value: 999, quantity: 0, daily_pnl_amount: 5 }),
    ];
    const result = calculateUnifiedPortfolioMetrics(holdings, [], [], [], [], identity);
    expect(result.portfolioValue).toBe(1000);
    expect(result.totalDailyPnl).toBe(20);
  });

  it('returns zero totals for empty inputs', () => {
    const result = calculateUnifiedPortfolioMetrics([], [], [], [], [], identity);
    expect(result.portfolioValue).toBe(0);
    expect(result.totalDailyPnl).toBe(0);
    expect(result.totalDailyPnlPercent).toBe(0);
    expect(result.netValue).toBe(0);
  });
});
