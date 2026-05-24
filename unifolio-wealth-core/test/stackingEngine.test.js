import { describe, it, expect } from 'vitest';
import { stackHoldings } from '@/lib/stackingEngine.js';

// Minimal holding factory
const h = (overrides) => ({
  ticker: 'AAPL',
  name: 'Apple Inc.',
  currency: 'USD',
  quantity: 10,
  position: 10,
  market_value: 1000,
  cost_basis: 800,
  daily_pnl_amount: 5,
  unrealized_gain_loss_amount: 200,
  realized_gain_loss_amount: 0,
  current_price: 100,
  account_id: 'acct-1',
  ...overrides,
});

describe('stackHoldings — cross-currency grouping', () => {
  it('does NOT merge same ticker held in different currencies', () => {
    const holdings = [
      h({ ticker: 'RY', currency: 'CAD', account_id: 'acct-1', market_value: 5000, quantity: 50, cost_basis: 4000 }),
      h({ ticker: 'RY', currency: 'USD', account_id: 'acct-2', market_value: 3700, quantity: 50, cost_basis: 3000 }),
    ];
    const result = stackHoldings(holdings);
    expect(result).toHaveLength(2);
    // Both rows keep their own currency
    const currencies = result.map(r => r.currency).sort();
    expect(currencies).toEqual(['CAD', 'USD']);
  });

  it('DOES merge same ticker+currency held in multiple accounts', () => {
    const holdings = [
      h({ ticker: 'AAPL', currency: 'USD', account_id: 'acct-1', quantity: 10, market_value: 1000, cost_basis: 800 }),
      h({ ticker: 'AAPL', currency: 'USD', account_id: 'acct-2', quantity: 5,  market_value: 500,  cost_basis: 400 }),
    ];
    const result = stackHoldings(holdings);
    expect(result).toHaveLength(1);
    expect(result[0]._isStacked).toBe(true);
    expect(result[0]._stackedCount).toBe(2);
    expect(result[0].quantity).toBe(15);
    expect(result[0].market_value).toBe(1500);
    expect(result[0].cost_basis).toBe(1200);
  });

  it('uses asset_id grouping when present, ignoring currency difference', () => {
    // asset_id is considered authoritative (already embeds currency context)
    const holdings = [
      h({ asset_id: 'uuid-123', ticker: 'FOO', currency: 'USD', account_id: 'acct-1', quantity: 5, market_value: 500, cost_basis: 400 }),
      h({ asset_id: 'uuid-123', ticker: 'FOO', currency: 'USD', account_id: 'acct-2', quantity: 3, market_value: 300, cost_basis: 240 }),
    ];
    const result = stackHoldings(holdings);
    expect(result).toHaveLength(1);
    expect(result[0].quantity).toBe(8);
  });

  it('falls back to name+currency when ticker is absent', () => {
    const holdings = [
      h({ ticker: undefined, name: 'Some Fund', currency: 'CAD', account_id: 'acct-1', quantity: 10, market_value: 1000, cost_basis: 900 }),
      h({ ticker: undefined, name: 'Some Fund', currency: 'CAD', account_id: 'acct-2', quantity: 5,  market_value: 500,  cost_basis: 450 }),
      h({ ticker: undefined, name: 'Some Fund', currency: 'USD', account_id: 'acct-3', quantity: 8,  market_value: 800,  cost_basis: 750 }),
    ];
    const result = stackHoldings(holdings);
    // CAD pair should stack; USD should stay separate
    expect(result).toHaveLength(2);
    const cadRow = result.find(r => r.currency === 'CAD');
    expect(cadRow._isStacked).toBe(true);
    expect(cadRow.quantity).toBe(15);
    const usdRow = result.find(r => r.currency === 'USD');
    expect(usdRow._isStacked).toBe(false);
    expect(usdRow.quantity).toBe(8);
  });

  it('handles single-holding array correctly', () => {
    const holdings = [h({ ticker: 'MSFT', currency: 'USD', quantity: 7, market_value: 700 })];
    const result = stackHoldings(holdings);
    expect(result).toHaveLength(1);
    expect(result[0]._isStacked).toBe(false);
    expect(result[0]._stackedChildren).toHaveLength(1);
    expect(result[0].quantity).toBe(7);
  });

  it('aggregates daily P/L and unrealized gain correctly', () => {
    const holdings = [
      h({ ticker: 'TD', currency: 'CAD', quantity: 20, daily_pnl_amount: 10, unrealized_gain_loss_amount: 200, market_value: 1200 }),
      h({ ticker: 'TD', currency: 'CAD', quantity: 10, daily_pnl_amount: 5,  unrealized_gain_loss_amount: 100, market_value: 600  }),
    ];
    const result = stackHoldings(holdings);
    expect(result).toHaveLength(1);
    expect(result[0].daily_pnl_amount).toBe(15);
    expect(result[0].unrealized_gain_loss_amount).toBe(300);
  });
});
