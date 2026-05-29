import { describe, it, expect } from 'vitest';
import { computeTwrSeries } from '../src/lib/portfolioEngine.js';

describe('computeTwrSeries', () => {
  it('returns empty array for empty snapshots', () => {
    expect(computeTwrSeries([])).toEqual([]);
  });

  it('returns empty array for null/undefined input', () => {
    expect(computeTwrSeries(null)).toEqual([]);
    expect(computeTwrSeries(undefined)).toEqual([]);
  });

  it('single snapshot returns twr_pct: 0 (day 0 is always 0%)', () => {
    const result = computeTwrSeries([{ value: 100, deposits: 0, withdrawals: 0 }]);
    expect(result).toHaveLength(1);
    expect(result[0].twr_pct).toBe(0);
  });

  it('two snapshots with 10% return → twr_pct ≈ 10.0', () => {
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0 },
      { value: 110, deposits: 0, withdrawals: 0 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result).toHaveLength(2);
    expect(result[0].twr_pct).toBe(0);
    expect(result[1].twr_pct).toBeCloseTo(10.0, 4);
  });

  it('deposit is stripped from the return — $100 deposit into a $100 portfolio that grows to $210 → twr_pct ≈ 10.0', () => {
    // prevValue = 100, value = 210, deposit = 100 → dailyReturn = (210 - 100 - 100) / 100 = 0.10
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0 },
      { value: 210, deposits: 100, withdrawals: 0 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[1].twr_pct).toBeCloseTo(10.0, 4);
  });

  it('withdrawal is added back — $50 withdrawal, portfolio drops from $100 to $45 (−5% return) → twr_pct ≈ −5.0', () => {
    // dailyReturn = (45 - (-50) - 100) / 100 = (45 + 50 - 100) / 100 = -0.05
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0 },
      { value: 45, deposits: 0, withdrawals: 50 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[1].twr_pct).toBeCloseTo(-5.0, 4);
  });

  it('TWR chains correctly across 3 periods: +10%, −10%, +20% → cumulative ≈ +18.8%', () => {
    // cumulative = 1.10 × 0.90 × 1.20 = 1.188 → 18.8%
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0 },
      { value: 110, deposits: 0, withdrawals: 0 },  // +10%
      { value: 99, deposits: 0, withdrawals: 0 },   // −10% of 110
      { value: 118.8, deposits: 0, withdrawals: 0 }, // +20% of 99
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[3].twr_pct).toBeCloseTo(18.8, 1);
  });

  it('prevValue = 0 → dailyReturn = 0, no division by zero', () => {
    const snapshots = [
      { value: 0, deposits: 0, withdrawals: 0 },
      { value: 100, deposits: 100, withdrawals: 0 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[1].twr_pct).toBe(0);
  });

  it('twr_pct is present on all returned entries including the first', () => {
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0 },
      { value: 105, deposits: 0, withdrawals: 0 },
      { value: 110, deposits: 0, withdrawals: 0 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result.every(s => 'twr_pct' in s)).toBe(true);
  });

  it('original snapshot fields are preserved alongside twr_pct', () => {
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0, date: '2025-01-01' },
      { value: 120, deposits: 0, withdrawals: 0, date: '2025-01-02' },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[0].date).toBe('2025-01-01');
    expect(result[1].date).toBe('2025-01-02');
    expect(result[1].value).toBe(120);
  });

  it('handles missing deposits/withdrawals fields gracefully (treated as 0)', () => {
    const snapshots = [
      { value: 100 },
      { value: 110 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[1].twr_pct).toBeCloseTo(10.0, 4);
  });

  it('negative return: portfolio drops 20% → twr_pct ≈ −20.0', () => {
    const snapshots = [
      { value: 100, deposits: 0, withdrawals: 0 },
      { value: 80, deposits: 0, withdrawals: 0 },
    ];
    const result = computeTwrSeries(snapshots);
    expect(result[1].twr_pct).toBeCloseTo(-20.0, 4);
  });

  it('large multi-period chain stays numerically stable', () => {
    // 12 flat periods (0% return) should produce 0% cumulative
    const snapshots = Array.from({ length: 12 }, () => ({
      value: 100,
      deposits: 0,
      withdrawals: 0,
    }));
    const result = computeTwrSeries(snapshots);
    expect(result[11].twr_pct).toBeCloseTo(0, 6);
  });
});
