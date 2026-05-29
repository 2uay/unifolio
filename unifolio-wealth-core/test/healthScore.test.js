import { describe, it, expect } from 'vitest';
import { calcHealthScore } from '@/lib/healthScore.js';

describe('calcHealthScore', () => {
  // ── (1) empty holdings ─────────────────────────────────────
  it('empty holdings → score 0, grade N/A', () => {
    const result = calcHealthScore({ holdings: [], accounts: [], totalValue: 0, cashTotal: 0 });
    expect(result.score).toBe(0);
    expect(result.grade).toBe('N/A');
    expect(result.factors).toHaveLength(0);
  });

  // ── (2) concentration > 40% → factor score 0 ───────────────
  it('top holding at 60% of portfolio → concentration factor score 0', () => {
    const holdings = [
      { ticker: 'AAPL', lastPrice: 60, quantity: 1 },
      { ticker: 'MSFT', lastPrice: 40, quantity: 1 },
    ];
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 100, cashTotal: 0 });
    const f = result.factors.find(f => f.id === 'concentration');
    expect(f.score).toBe(0);
    expect(f.max).toBe(20);
  });

  // ── (3) concentration ≤ 10% → factor score 20 ──────────────
  it('top holding at 10% of portfolio → concentration factor score 20', () => {
    const holdings = Array.from({ length: 10 }, (_, i) => ({
      ticker: `T${i}`,
      lastPrice: 10,
      quantity: 1,
    }));
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 100, cashTotal: 0 });
    const f = result.factors.find(f => f.id === 'concentration');
    expect(f.score).toBe(20);
  });

  // ── (4) single sector → factor score 2 ─────────────────────
  it('all holdings in a single sector → sector factor score 2', () => {
    const holdings = [
      { ticker: 'AAPL', lastPrice: 50, quantity: 1, sector: 'Technology' },
      { ticker: 'MSFT', lastPrice: 50, quantity: 1, sector: 'Technology' },
    ];
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 100, cashTotal: 0 });
    const f = result.factors.find(f => f.id === 'sector');
    expect(f.score).toBe(2);
  });

  // ── (5) 7 sectors equally weighted → HHI ≈ 0.143 < 0.15 → factor score 15
  it('7 equally-weighted sectors (HHI < 0.15) → sector factor score 15', () => {
    const sectors = ['Technology', 'Healthcare', 'Finance', 'Energy', 'Materials', 'Utilities', 'Consumer'];
    const holdings = sectors.map((sector, i) => ({
      ticker: `T${i}`,
      lastPrice: 1,
      quantity: 1,
      sector,
    }));
    // totalValue = 7; each sector weight = 1/7 ≈ 0.143; HHI = 7*(1/49) ≈ 0.143 < 0.15
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 7, cashTotal: 0 });
    const f = result.factors.find(f => f.id === 'sector');
    expect(f.score).toBe(15);
  });

  // ── (6) TFSA + Margin accounts → factor score 10 ───────────
  it('TFSA + Margin accounts (registered + non-registered mix) → account type factor score 10', () => {
    const accounts = [
      { account_type: 'TFSA' },
      { account_type: 'Margin' },
    ];
    const holdings = [{ ticker: 'AAPL', lastPrice: 100, quantity: 1 }];
    const result = calcHealthScore({ holdings, accounts, totalValue: 100, cashTotal: 0 });
    const f = result.factors.find(f => f.id === 'accountTypes');
    expect(f.score).toBe(10);
    expect(f.max).toBe(10);
  });

  // ── (7) 40% unrealized gain → factor score 15 ──────────────
  it('40% unrealized gain → unrealized buffer factor score 15', () => {
    const holdings = [
      { ticker: 'AAPL', lastPrice: 140, average_price: 100, quantity: 1 },
    ];
    // unrealPct = (140-100)*1 / (100*1) = 0.40 > 0.3 → score 15
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 140, cashTotal: 0 });
    const f = result.factors.find(f => f.id === 'unrealizedGain');
    expect(f.score).toBe(15);
    expect(f.max).toBe(15);
  });

  // ── (8a) grade A: score ≥ 80 ───────────────────────────────
  it('high-scoring portfolio → grade A (score ≥ 80)', () => {
    // 10 holdings × 10 sectors, 50/50 USD/CAD, 3 asset classes, 40% gain, no cash
    // concentrationScore=20, sectorScore=15, currencyScore=10, acctScore=10,
    // gainScore=15, cashScore=10, assetScore=10, trendScore=5 → total 95
    const sectorNames = [
      'Technology', 'Healthcare', 'Finance', 'Energy', 'Materials',
      'Utilities', 'Consumer', 'Real Estate', 'Industrials', 'Communications',
    ];
    const holdings = sectorNames.map((sector, i) => ({
      ticker: `T${i}`,
      lastPrice: 14,
      average_price: 10,
      quantity: 1,
      sector,
      currency: i % 2 === 0 ? 'USD' : 'CAD',
      asset_class: ['Stock', 'ETF', 'Bond'][i % 3],
    }));
    const accounts = [{ account_type: 'TFSA' }, { account_type: 'Margin' }];
    const result = calcHealthScore({ holdings, accounts, totalValue: 140, cashTotal: 0 });
    expect(result.grade).toBe('A');
    expect(result.score).toBeGreaterThanOrEqual(80);
  });

  // ── (8b) grade B: 65 ≤ score < 80 ─────────────────────────
  it('moderately-scoring portfolio → grade B (65 ≤ score < 80)', () => {
    // 5 holdings @ 20% each, 3 sectors (40/40/20 split), 2 currencies (50% USD / 50% CAD... actually 60% USD / 40% CAD), 20% gain, 2 asset classes
    // concentrationScore=12, sectorScore=9, currencyScore=10, acctScore=10,
    // gainScore=12, cashScore=10, assetScore=7, trendScore=5 → total 75
    const holdings = [
      { ticker: 'A', lastPrice: 24, average_price: 20, quantity: 1, sector: 'Technology', currency: 'USD', asset_class: 'Stock' },
      { ticker: 'B', lastPrice: 24, average_price: 20, quantity: 1, sector: 'Technology', currency: 'CAD', asset_class: 'ETF' },
      { ticker: 'C', lastPrice: 24, average_price: 20, quantity: 1, sector: 'Healthcare', currency: 'USD', asset_class: 'Stock' },
      { ticker: 'D', lastPrice: 24, average_price: 20, quantity: 1, sector: 'Healthcare', currency: 'CAD', asset_class: 'ETF' },
      { ticker: 'E', lastPrice: 24, average_price: 20, quantity: 1, sector: 'Finance',    currency: 'USD', asset_class: 'Stock' },
    ];
    const accounts = [{ account_type: 'TFSA' }, { account_type: 'Margin' }];
    const result = calcHealthScore({ holdings, accounts, totalValue: 120, cashTotal: 0 });
    expect(result.grade).toBe('B');
    expect(result.score).toBeGreaterThanOrEqual(65);
    expect(result.score).toBeLessThan(80);
  });

  // ── (8c) grade C: 45 ≤ score < 65 ─────────────────────────
  it('fair portfolio → grade C (45 ≤ score < 65)', () => {
    // top1=0.40 (not > 0.40 so not score-0) → concentrationScore=5;
    // 3 sectors → sectorScore=9; all USD → currencyScore=3;
    // TFSA+RRSP (both registered) → acctScore=6; small gain → gainScore=8;
    // 10% cash → cashScore=7; single asset class → assetScore=3; trendScore=5 → total 46
    const holdings = [
      { ticker: 'A', lastPrice: 40, average_price: 38, quantity: 1, sector: 'Technology', currency: 'USD', asset_class: 'Stock' },
      { ticker: 'B', lastPrice: 35, average_price: 33, quantity: 1, sector: 'Healthcare', currency: 'USD', asset_class: 'Stock' },
      { ticker: 'C', lastPrice: 25, average_price: 24, quantity: 1, sector: 'Finance',    currency: 'USD', asset_class: 'Stock' },
    ];
    const accounts = [{ account_type: 'TFSA' }, { account_type: 'RRSP' }];
    const result = calcHealthScore({ holdings, accounts, totalValue: 100, cashTotal: 10 });
    expect(result.grade).toBe('C');
    expect(result.score).toBeGreaterThanOrEqual(45);
    expect(result.score).toBeLessThan(65);
  });

  // ── (8d) grade D: score < 45 ───────────────────────────────
  it('poor portfolio → grade D (score < 45)', () => {
    // 1 holding at 50% of totalValue, 50% loss, 40% cash, 1 sector, no registered accounts
    // concentrationScore=0, sectorScore=2, currencyScore=10 (50% USD out of totalValue),
    // acctScore=3 (no accounts), gainScore=0, cashScore=1, assetScore=3, trendScore=5 → total 24
    const holdings = [
      { ticker: 'AAPL', lastPrice: 50, average_price: 100, quantity: 1, sector: 'Technology', currency: 'USD', asset_class: 'Stock' },
    ];
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 100, cashTotal: 40 });
    expect(result.grade).toBe('D');
    expect(result.score).toBeLessThan(45);
  });

  // ── (9) factors array structure ─────────────────────────────
  it('factors array has exactly 8 entries, each with id, score, max, note, good', () => {
    const holdings = [{ ticker: 'AAPL', lastPrice: 100, quantity: 1 }];
    const result = calcHealthScore({ holdings, accounts: [], totalValue: 100, cashTotal: 0 });
    expect(result.factors).toHaveLength(8);
    const requiredFields = ['id', 'score', 'max', 'note', 'good'];
    result.factors.forEach(f => {
      requiredFields.forEach(field => expect(f).toHaveProperty(field));
      expect(typeof f.score).toBe('number');
      expect(typeof f.max).toBe('number');
      expect(f.score).toBeGreaterThanOrEqual(0);
      expect(f.score).toBeLessThanOrEqual(f.max);
    });
  });
});
