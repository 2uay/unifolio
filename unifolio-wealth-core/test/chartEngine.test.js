import { describe, it, expect } from 'vitest';
import { SMA, EMA, MACD, RSI, BollingerBands } from '../src/lib/chartEngine.js';

// Synthetic OHLCV bar from a single close price (O=H=L=C for exact indicator math)
function bar(close) {
  return { open: close, high: close, low: close, close, volume: 1000 };
}

function makeData(closes) {
  return closes.map(bar);
}

// ─── SMA ─────────────────────────────────────────────────────────────────────

describe('SMA', () => {
  it('returns null for bars before warmup completes', () => {
    const data = makeData([10, 20, 30, 40, 50]);
    const result = SMA(data, 3);
    expect(result[0]).toBeNull();
    expect(result[1]).toBeNull();
  });

  it('computes window average correctly', () => {
    const data = makeData([10, 20, 30, 40, 50]);
    const result = SMA(data, 3);
    expect(result[2]).toBe(20);   // (10+20+30)/3
    expect(result[3]).toBe(30);   // (20+30+40)/3
    expect(result[4]).toBe(40);   // (30+40+50)/3
  });

  it('returns all nulls when data is shorter than period', () => {
    const data = makeData([10, 20]);
    const result = SMA(data, 3);
    expect(result.every(v => v === null)).toBe(true);
  });
});

// ─── EMA ─────────────────────────────────────────────────────────────────────

describe('EMA', () => {
  it('returns null for bars before warmup completes', () => {
    const data = makeData([10, 20, 30, 40, 50]);
    const result = EMA(data, 3);
    expect(result[0]).toBeNull();
    expect(result[1]).toBeNull();
  });

  it('first warm-up bar equals SMA of the first period bars', () => {
    // period=3: EMA[2] = SMA([10,20,30]) = 20
    const data = makeData([10, 20, 30, 40, 50]);
    const sma = SMA(data, 3);
    const ema = EMA(data, 3);
    expect(ema[2]).toBe(sma[2]);
    expect(ema[2]).toBe(20);
  });

  it('subsequent values apply multiplier 2/(period+1)', () => {
    // period=3, multiplier=0.5
    // EMA[2] = 20 (SMA seed)
    // EMA[3] = (40−20)×0.5 + 20 = 30
    // EMA[4] = (50−30)×0.5 + 30 = 40
    const data = makeData([10, 20, 30, 40, 50]);
    const result = EMA(data, 3);
    expect(result[2]).toBe(20);
    expect(result[3]).toBe(30);
    expect(result[4]).toBe(40);
  });

  it('reacts to price changes faster than SMA of same period', () => {
    // A spike at the end should pull EMA further than SMA
    const data = makeData([10, 10, 10, 10, 10, 10, 10, 100]);
    const ema = EMA(data, 3);
    const sma = SMA(data, 3);
    const last = data.length - 1;
    // EMA reflects the spike more aggressively than SMA
    expect(ema[last]).toBeGreaterThan(sma[last]);
  });
});

// ─── MACD ────────────────────────────────────────────────────────────────────

describe('MACD', () => {
  // 35 bars of linearly increasing prices — enough to produce the first signal
  // Default params: fastPeriod=12, slowPeriod=26, signalPeriod=9
  const SLOW = 26;
  const SIGNAL = 9;
  const data = makeData(Array.from({ length: 35 }, (_, i) => 100 + i));
  const { macd, macdSignal } = MACD(data);

  it('macd[i] is null for the first slowPeriod − 1 bars (never 0 from null-padding)', () => {
    // Indices 0 to slowPeriod-2 must be null, not 0
    for (let i = 0; i < SLOW - 1; i++) {
      expect(macd[i]).toBeNull();
    }
  });

  it('macd[slowPeriod − 1] is the first defined value', () => {
    expect(macd[SLOW - 1]).not.toBeNull();
  });

  it('macdSignal is null before slowPeriod + signalPeriod − 2 (R11 invariant)', () => {
    // Signal EMA warms up over the non-null MACD tail only.
    // First non-null MACD is at index SLOW-1=25; signal needs SIGNAL bars → first defined at 25+8=33.
    const firstSignalIdx = SLOW - 1 + SIGNAL - 1; // = 33
    for (let i = 0; i < firstSignalIdx; i++) {
      expect(macdSignal[i]).toBeNull();
    }
  });

  it('macdSignal is defined at slowPeriod + signalPeriod − 2', () => {
    const firstSignalIdx = SLOW - 1 + SIGNAL - 1; // = 33
    expect(macdSignal[firstSignalIdx]).not.toBeNull();
  });

  it('macdSignal leading null count exceeds fastPeriod + signalPeriod − 2 (R11: no early bias)', () => {
    // Without the R11 fix, signal would be non-null at fastPeriod+signalPeriod-2 = 19.
    // With the fix, it stays null until index 33 — verifies no null-padding bias.
    const earlyBiasIdx = 12 + 9 - 2; // = 19 (what the old broken implementation produced)
    expect(macdSignal[earlyBiasIdx]).toBeNull();
  });
});

// ─── BollingerBands ──────────────────────────────────────────────────────────

describe('BollingerBands', () => {
  it('returns null for bars before warmup completes (default period=20)', () => {
    const data = makeData(Array(25).fill(100));
    const { bbUpper, bbMid, bbLower } = BollingerBands(data);
    expect(bbUpper[18]).toBeNull();
    expect(bbMid[18]).toBeNull();
    expect(bbLower[18]).toBeNull();
  });

  it('upper/lower equal mid for a constant-price series (variance = 0)', () => {
    // σ = 0 → upper = mid + 0 = mid; lower = mid − 0 = mid
    const data = makeData(Array(20).fill(100));
    const { bbUpper, bbMid, bbLower } = BollingerBands(data);
    expect(bbUpper[19]).toBe(100);
    expect(bbMid[19]).toBe(100);
    expect(bbLower[19]).toBe(100);
  });

  it('upper and lower are symmetric around mid', () => {
    const closes = [10, 12, 8, 15, 9, 11, 14, 7, 13, 10];
    const data = makeData(closes);
    const { bbUpper, bbMid, bbLower } = BollingerBands(data, 5);
    const last = closes.length - 1;
    expect(bbUpper[last]).not.toBeNull();
    const halfBand = (bbUpper[last] - bbLower[last]) / 2;
    const midToUp = bbUpper[last] - bbMid[last];
    const midToDown = bbMid[last] - bbLower[last];
    expect(Math.abs(midToUp - midToDown)).toBeLessThan(0.01);
    expect(Math.abs(midToUp - halfBand)).toBeLessThan(0.01);
  });

  it('band width is non-zero for a volatile series', () => {
    // Alternating high/low creates large variance → wide bands
    const data = makeData([10, 90, 10, 90, 10, 90, 10, 90, 10, 90]);
    const { bbUpper, bbLower, bbMid } = BollingerBands(data, 5);
    const last = data.length - 1;
    expect(bbUpper[last] - bbMid[last]).toBeGreaterThan(0);
    expect(bbMid[last] - bbLower[last]).toBeGreaterThan(0);
  });
});

// ─── RSI ─────────────────────────────────────────────────────────────────────

describe('RSI', () => {
  it('returns null for bars before warmup (indices 0 to period)', () => {
    // i=0 → null; i=1..period-1 → null (accumulation); i=period → first RSI
    const data = makeData(Array.from({ length: 20 }, (_, i) => 100 + i));
    const result = RSI(data, 14);
    expect(result[0]).toBeNull();
    expect(result[13]).toBeNull();  // i = period - 1, still accumulating
  });

  it('first RSI value appears at index period', () => {
    const data = makeData(Array.from({ length: 20 }, (_, i) => 100 + i));
    const result = RSI(data, 14);
    expect(result[14]).not.toBeNull();
  });

  it('all-up-day series produces RSI near 100 (no losses → RS → ∞)', () => {
    // When losses = 0, the implementation uses rs=100 → RSI ≈ 99.01
    // The key property: RSI is above 99 (near the 100 limit)
    const data = makeData(Array.from({ length: 20 }, (_, i) => 100 + i));
    const result = RSI(data, 14);
    expect(result[14]).toBeGreaterThan(99);
    expect(result[19]).toBeGreaterThan(99);
  });

  it('produces values between 0 and 100 for mixed up/down data', () => {
    const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.15, 43.61,
                    44.33, 44.83, 45.1, 45.15, 46.0, 45.61, 46.28, 46.28, 46.0];
    const data = makeData(closes);
    const result = RSI(data, 14);
    const defined = result.filter(v => v !== null);
    expect(defined.length).toBeGreaterThan(0);
    defined.forEach(v => {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    });
  });
});
