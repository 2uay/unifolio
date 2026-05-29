import { describe, it, expect } from 'vitest';
import { alignBenchmarkSeriesToDates } from '../src/lib/benchmarks.js';

// Minimal synthetic price series: 3 monthly points
const SERIES = [
  { date: '2024-02-01', close: 200, timestamp: 1706745600 },
  { date: '2024-03-01', close: 300, timestamp: 1709251200 },
  { date: '2024-04-01', close: 400, timestamp: 1711929600 },
];

describe('alignBenchmarkSeriesToDates', () => {
  it('returns close: null for dates before the first series datapoint (R12 invariant)', () => {
    const result = alignBenchmarkSeriesToDates(SERIES, ['2024-01-15', '2024-01-31']);
    expect(result[0].close).toBeNull();
    expect(result[1].close).toBeNull();
    expect(result[0].date).toBe('2024-01-15');
  });

  it('returns the correct close for an exact date match', () => {
    const result = alignBenchmarkSeriesToDates(SERIES, ['2024-02-01', '2024-03-01', '2024-04-01']);
    expect(result[0].close).toBe(200);
    expect(result[1].close).toBe(300);
    expect(result[2].close).toBe(400);
  });

  it('forward-fills the prior point close for a date between series points', () => {
    const result = alignBenchmarkSeriesToDates(SERIES, ['2024-02-15', '2024-03-20']);
    // Feb 15 is after Feb 01 (200) but before Mar 01 (300) → 200
    expect(result[0].close).toBe(200);
    // Mar 20 is after Mar 01 (300) but before Apr 01 (400) → 300
    expect(result[1].close).toBe(300);
  });

  it('forward-fills the last known close for dates after the final datapoint', () => {
    const result = alignBenchmarkSeriesToDates(SERIES, ['2024-05-01', '2024-12-31']);
    expect(result[0].close).toBe(400);
    expect(result[1].close).toBe(400);
  });

  it('returns all close: null for an empty series', () => {
    const result = alignBenchmarkSeriesToDates([], ['2024-01-01', '2024-06-01']);
    expect(result).toHaveLength(2);
    expect(result[0].close).toBeNull();
    expect(result[1].close).toBeNull();
    expect(result[0].fallback).toBe(true);
  });

  it('returns an empty array for an empty dates input', () => {
    const result = alignBenchmarkSeriesToDates(SERIES, []);
    expect(result).toHaveLength(0);
  });

  it('single-element series: dates before → null, dates after → forward-filled close', () => {
    const single = [{ date: '2024-06-01', close: 500, timestamp: 1717200000 }];
    const result = alignBenchmarkSeriesToDates(single, [
      '2024-05-15', // before the single datapoint
      '2024-06-01', // exact match
      '2024-07-01', // after the single datapoint
    ]);
    expect(result[0].close).toBeNull();   // pre-history → null (R12 invariant)
    expect(result[1].close).toBe(500);    // exact match
    expect(result[2].close).toBe(500);    // forward-filled
  });

  it('handles an unsorted series by sorting internally', () => {
    const unsorted = [
      { date: '2024-04-01', close: 400 },
      { date: '2024-02-01', close: 200 },
      { date: '2024-03-01', close: 300 },
    ];
    const result = alignBenchmarkSeriesToDates(unsorted, ['2024-02-15', '2024-03-15']);
    expect(result[0].close).toBe(200);
    expect(result[1].close).toBe(300);
  });

  it('returns null-close objects with fallback: false (not the empty-series fallback: true)', () => {
    // Pre-history nulls from a non-empty series should NOT have fallback: true
    const result = alignBenchmarkSeriesToDates(SERIES, ['2024-01-01']);
    expect(result[0].close).toBeNull();
    expect(result[0].fallback).toBe(false);
  });
});
