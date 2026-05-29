import { describe, it, expect } from 'vitest';
import { filterHoldingsByDate, sortHoldings } from '../src/hooks/useHoldingsFilter.js';

// Minimal holding factory
function h(ticker, quantity, extra = {}) {
  return { id: ticker, ticker, name: ticker, quantity, position: quantity, lastPrice: 100, market_value: quantity * 100, average_price: 80, cost_basis: quantity * 80, ...extra };
}

const HOLDINGS = [
  h('AAPL', 10, { lastPrice: 180, name: 'Apple Inc', market_value: 1800 }),
  h('MSFT', 5,  { lastPrice: 400, name: 'Microsoft Corp', market_value: 2000 }),
  h('ZZZ',  3,  { lastPrice: 50,  name: 'Zeta Corp', market_value: 150 }),
  h('ZERO', 0,  { lastPrice: 10,  name: 'Zero Pos', market_value: 0 }),
];

describe('filterHoldingsByDate', () => {
  it('(3) showZeroPositions=false: excludes zero-quantity holdings by default', () => {
    const result = filterHoldingsByDate(HOLDINGS, { preset: 'current' });
    const tickers = result.map(h => h.ticker);
    expect(tickers).not.toContain('ZERO');
    expect(tickers).toHaveLength(3);
  });

  it('(4) date filter applies to purchase_history — excludes holdings purchased after snapshot', () => {
    const holdingsWithHistory = [
      h('AAPL', 10, { purchase_history: [{ date: '2022-01-01', quantity: 10, price: 150 }] }),
      h('MSFT', 5,  { purchase_history: [{ date: '2024-06-01', quantity: 5,  price: 300 }] }),
    ];

    const result = filterHoldingsByDate(holdingsWithHistory, {
      preset: 'snapshot',
      start: '2023-01-01',
      end:   '2023-01-01',
      label: 'Jan 2023',
    });

    const tickers = result.map(h => h.ticker);
    expect(tickers).toContain('AAPL');
    expect(tickers).not.toContain('MSFT'); // purchased after the snapshot date
  });

  it('returns all active holdings when preset is current', () => {
    const result = filterHoldingsByDate(HOLDINGS, { preset: 'current', start: null });
    expect(result).toHaveLength(3);
  });

  it('returns no holdings when all are post-snapshot', () => {
    const future = [h('X', 1, { purchase_history: [{ date: '2030-01-01' }] })];
    const result = filterHoldingsByDate(future, { preset: 'snapshot', start: '2020-01-01', end: '2020-01-01' });
    expect(result).toHaveLength(0);
  });
});

describe('sortHoldings', () => {
  it('(2) sort by ticker ascending returns alphabetical order', () => {
    // Use only active holdings (ZERO excluded)
    const active = HOLDINGS.filter(h => h.quantity > 0);
    const sorted = sortHoldings(active, 'ticker', 'asc');
    expect(sorted.map(h => h.ticker)).toEqual(['AAPL', 'MSFT', 'ZZZ']);
  });

  it('sort by ticker descending reverses alphabetical order', () => {
    const active = HOLDINGS.filter(h => h.quantity > 0);
    const sorted = sortHoldings(active, 'ticker', 'desc');
    expect(sorted.map(h => h.ticker)).toEqual(['ZZZ', 'MSFT', 'AAPL']);
  });

  it('sort by nativeMarketValue descending puts highest value first', () => {
    const active = HOLDINGS.filter(h => h.quantity > 0);
    const sorted = sortHoldings(active, 'nativeMarketValue', 'desc');
    // MSFT 2000, AAPL 1800, ZZZ 150
    expect(sorted[0].ticker).toBe('MSFT');
    expect(sorted[2].ticker).toBe('ZZZ');
  });

  it('sort by name ascending sorts correctly', () => {
    const active = HOLDINGS.filter(h => h.quantity > 0);
    const sorted = sortHoldings(active, 'company', 'asc');
    // Apple Inc, Microsoft Corp, Zeta Corp
    expect(sorted[0].ticker).toBe('AAPL');
    expect(sorted[1].ticker).toBe('MSFT');
    expect(sorted[2].ticker).toBe('ZZZ');
  });

  it('unknown sort field falls through to ticker asc', () => {
    const active = HOLDINGS.filter(h => h.quantity > 0);
    const sorted = sortHoldings(active, 'unknownField', 'asc');
    expect(sorted.map(h => h.ticker)).toEqual(['AAPL', 'MSFT', 'ZZZ']);
  });

  it('does not mutate the input array', () => {
    const active = HOLDINGS.filter(h => h.quantity > 0);
    const original = active.map(h => h.ticker);
    sortHoldings(active, 'ticker', 'desc');
    expect(active.map(h => h.ticker)).toEqual(original);
  });
});
