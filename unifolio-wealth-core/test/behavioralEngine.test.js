// Unit tests for src/lib/behavioralEngine.js
// Covers the 4 areas called out in X3:
//   (1) archetype classifier, (2) concentration/drift-alert detector,
//   (3) trade-timing analyzer (buy-the-dip vs buy-the-top), (4) boundary conditions
import { describe, it, expect } from 'vitest';
import {
  detectRevengeTrades,
  detectConcentrationAddiction,
  calcArchetype,
  detectChasePattern,
  buildBehavioralProfile,
} from '../src/lib/behavioralEngine.js';

// ── 1. Revenge trades ────────────────────────────────────────────

describe('detectRevengeTrades', () => {
  it('returns empty array for empty inputs', () => {
    expect(detectRevengeTrades([], [])).toEqual([]);
  });

  it('detects a revenge trade when a buy follows a realized loss within 14 days', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2024-01-05', realized_gain_loss_amount: -500 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', date: '2024-01-10', total_amount: 1000 },
    ];
    const result = detectRevengeTrades(transactions, realized);
    expect(result).toHaveLength(1);
    expect(result[0].ticker).toBe('AAPL');
    expect(result[0].daysBetween).toBe(5);
    expect(result[0].realizedLoss).toBeLessThan(0);
  });

  it('does not flag a rebuy more than 14 days after a loss', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2024-01-01', realized_gain_loss_amount: -500 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', date: '2024-02-01', total_amount: 1000 },
    ];
    expect(detectRevengeTrades(transactions, realized)).toHaveLength(0);
  });

  it('does not flag a buy that happened before the realized loss closed', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2024-01-10', realized_gain_loss_amount: -500 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', date: '2024-01-05', total_amount: 1000 },
    ];
    expect(detectRevengeTrades(transactions, realized)).toHaveLength(0);
  });

  it('does not flag a rebuy after a profitable close', () => {
    const realized = [
      { ticker: 'AAPL', close_date: '2024-01-05', realized_gain_loss_amount: 500 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', date: '2024-01-10', total_amount: 1000 },
    ];
    expect(detectRevengeTrades(transactions, realized)).toHaveLength(0);
  });
});

// ── 2. Concentration / drift-alert detector ──────────────────────

describe('detectConcentrationAddiction', () => {
  it('returns empty array for empty inputs', () => {
    expect(detectConcentrationAddiction([], [])).toEqual([]);
  });

  it('flags a position >15% portfolio weight with 3+ buys', () => {
    const holdings = [
      { ticker: 'AAPL', market_value: 20000 }, // 20% of 100k
      { ticker: 'VOO', market_value: 80000 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 5000 },
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 5000 },
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 5000 },
    ];
    const result = detectConcentrationAddiction(transactions, holdings);
    expect(result).toHaveLength(1);
    expect(result[0].ticker).toBe('AAPL');
    expect(result[0].currentWeightPct).toBeCloseTo(20, 1);
    expect(result[0].totalBuys).toBe(3);
  });

  it('does not flag a position <15% weight even with many buys', () => {
    const holdings = [
      { ticker: 'AAPL', market_value: 10000 }, // 10% of 100k
      { ticker: 'VOO', market_value: 90000 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 3000 },
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 3000 },
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 3000 },
    ];
    expect(detectConcentrationAddiction(transactions, holdings)).toHaveLength(0);
  });

  it('does not flag a large position with fewer than 3 buys', () => {
    const holdings = [
      { ticker: 'AAPL', market_value: 30000 }, // 30% — oversized
      { ticker: 'VOO', market_value: 70000 },
    ];
    const transactions = [
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 15000 },
      { transaction_type: 'buy', ticker: 'AAPL', total_amount: 15000 },
    ];
    expect(detectConcentrationAddiction(transactions, holdings)).toHaveLength(0);
  });

  it('severity is "high" for positions >30% of the portfolio', () => {
    const holdings = [
      { ticker: 'AAPL', market_value: 35000 }, // 35%
      { ticker: 'VOO', market_value: 65000 },
    ];
    const transactions = Array(4).fill({ transaction_type: 'buy', ticker: 'AAPL', total_amount: 8000 });
    const result = detectConcentrationAddiction(transactions, holdings);
    expect(result[0].severity).toBe('high');
  });
});

// ── 3. Archetype classifier ──────────────────────────────────────

describe('calcArchetype', () => {
  it('returns "Steady Investor" when no patterns are present', () => {
    const result = calcArchetype({
      revengeTrades: [],
      holdingPeriod: null,
      concentration: [],
      emotionalVolatility: null,
      lateNight: null,
    });
    expect(result.label).toBe('Steady Investor');
    expect(result.tags).toHaveLength(0);
  });

  it('classifies as "Revenge Trader" for 3+ revenge trade events', () => {
    const result = calcArchetype({
      revengeTrades: [{}, {}, {}],
      holdingPeriod: null,
      concentration: [],
      emotionalVolatility: null,
      lateNight: null,
    });
    expect(result.label).toBe('Revenge Trader');
    expect(result.tags).toContain('Revenge');
  });

  it('tags "Concentrator" when a concentration position is present', () => {
    const result = calcArchetype({
      revengeTrades: [],
      holdingPeriod: null,
      concentration: [{ ticker: 'AAPL', currentWeightPct: 25 }],
      emotionalVolatility: null,
      lateNight: null,
    });
    expect(result.tags).toContain('Concentrator');
  });

  it('tags "Reactive" when emotional volatility multiplier >= 2', () => {
    const result = calcArchetype({
      revengeTrades: [],
      holdingPeriod: null,
      concentration: [],
      emotionalVolatility: { available: true, multiplier: 2.5 },
      lateNight: null,
    });
    expect(result.tags).toContain('Reactive');
  });
});

// ── 4. Trade-timing analyzer (buy-the-dip vs buy-the-top) ────────

describe('detectChasePattern — trade-timing', () => {
  function makePriceCache(ticker, bars) {
    return new Map([[ticker, { bars }]]);
  }

  it('returns available:false when priceCache is null', () => {
    const result = detectChasePattern(
      [{ transaction_type: 'buy', ticker: 'AAPL', date: '2024-01-08' }],
      null,
    );
    expect(result.available).toBe(false);
  });

  it('does not classify buys as chases when price dropped before the trade (buy-the-dip)', () => {
    // price fell ~9% in the 5 days before the trade date
    const bars = [
      { date: '2024-01-01', close: 110 },
      { date: '2024-01-02', close: 108 },
      { date: '2024-01-03', close: 106 },
      { date: '2024-01-05', close: 103 },
      { date: '2024-01-08', close: 100 }, // trade date — price below 5-day-ago close
    ];
    const priceCache = makePriceCache('AAPL', bars);
    const buys = Array(5).fill(null).map(() => ({
      transaction_type: 'buy',
      ticker: 'AAPL',
      date: '2024-01-08',
    }));
    const result = detectChasePattern(buys, priceCache);
    expect(result.available).toBe(true);
    expect(result.chaseRate).toBe(0); // all buys were on a down-price day
    expect(result.detected).toBe(false);
  });

  it('detects chasing when buys consistently follow a significant price run-up', () => {
    // price climbed +10% in the 5 days before the trade date
    const bars = [
      { date: '2024-01-01', close: 100 },
      { date: '2024-01-02', close: 102 },
      { date: '2024-01-03', close: 104 },
      { date: '2024-01-05', close: 107 },
      { date: '2024-01-08', close: 110 }, // trade date — +10% from 5-day-ago close
    ];
    const priceCache = makePriceCache('AAPL', bars);
    // Need >= 5 analyzed buys for detected:true (analyzed >= 5 threshold in engine)
    const buys = Array(5).fill(null).map(() => ({
      transaction_type: 'buy',
      ticker: 'AAPL',
      date: '2024-01-08',
    }));
    const result = detectChasePattern(buys, priceCache);
    expect(result.available).toBe(true);
    expect(result.chaseRate).toBe(1); // every buy was after a run-up
    expect(result.detected).toBe(true);
  });
});

// ── 5. buildBehavioralProfile — boundary conditions ──────────────

describe('buildBehavioralProfile — boundary conditions', () => {
  it('returns a valid profile shape with no crash on empty inputs', () => {
    const result = buildBehavioralProfile({});
    expect(result).toBeDefined();
    expect(typeof result.score.score).toBe('number');
    expect(result.score.score).toBeGreaterThanOrEqual(0);
    expect(result.score.score).toBeLessThanOrEqual(100);
    expect(result.archetype).toBeDefined();
    expect(result.summary).toBeDefined();
    expect(result.patterns).toBeDefined();
  });

  it('summary has zero trades and null win rate for empty transactions', () => {
    const result = buildBehavioralProfile({ transactions: [], realizedPositions: [] });
    expect(result.summary.totalTrades).toBe(0);
    expect(result.summary.winRatePct).toBeNull();
    expect(result.summary.avgHoldDays).toBeNull();
  });

  it('returns "Steady Investor" archetype for a single uneventful buy', () => {
    const result = buildBehavioralProfile({
      transactions: [
        { transaction_type: 'buy', ticker: 'VOO', date: '2024-01-01', total_amount: 1000 },
      ],
      realizedPositions: [],
      holdings: [{ ticker: 'VOO', market_value: 10000 }],
    });
    expect(result.archetype.label).toBe('Steady Investor');
  });

  it('v2 detectors (chase, capitulation, postTrade) are available:false when no priceCache', () => {
    const result = buildBehavioralProfile({ transactions: [] });
    expect(result.patterns.chase.available).toBe(false);
    expect(result.patterns.capitulation.available).toBe(false);
    expect(result.patterns.postTrade.available).toBe(false);
  });
});
