import { describe, it, expect } from 'vitest';
import { classifyIncome } from '@/lib/incomeClassifier.js';
import { classifyRisk } from '@/lib/riskClassifier.js';

// ─── classifyIncome ───────────────────────────────────────────

describe('classifyIncome', () => {
  it('hard ticker override — KO → Dividend', () => {
    expect(classifyIncome({ ticker: 'KO' })).toBe('Dividend');
  });

  it('hard ticker override — NVDA → Growth', () => {
    expect(classifyIncome({ ticker: 'NVDA' })).toBe('Growth');
  });

  it('speculative ticker — GME → Speculative', () => {
    expect(classifyIncome({ ticker: 'GME' })).toBe('Speculative');
  });

  it('asset class shortcut — bond → Dividend', () => {
    expect(classifyIncome({ ticker: 'UNKNOWN', asset_class: 'bond' })).toBe('Dividend');
  });

  it('asset class shortcut — fixed income → Dividend', () => {
    expect(classifyIncome({ ticker: 'UNKNOWN', asset_class: 'fixed income' })).toBe('Dividend');
  });

  it('asset class shortcut — crypto → Speculative', () => {
    expect(classifyIncome({ ticker: 'MYCOIN', asset_class: 'crypto' })).toBe('Speculative');
  });

  it('sector mapping — Utilities → Dividend', () => {
    expect(classifyIncome({ ticker: 'UNKWN', sector: 'Utilities' })).toBe('Dividend');
  });

  it('sector mapping — Technology → Growth', () => {
    expect(classifyIncome({ ticker: 'UNKWN', sector: 'Technology' })).toBe('Growth');
  });

  it('unknown ticker + unknown sector → Hybrid (fallback)', () => {
    expect(classifyIncome({ ticker: 'ZZZZZ' })).toBe('Hybrid');
  });

  it('explicit dividend_yield ≥ 3 → Dividend (wins over ticker)', () => {
    // NVDA is in GROWTH_TICKERS, but yield overrides when it comes first
    expect(classifyIncome({ ticker: 'NVDA', dividend_yield: 4.5 })).toBe('Dividend');
  });

  it('explicit dividend_yield between 1-3 → Hybrid', () => {
    expect(classifyIncome({ ticker: 'ZZZZZ', dividend_yield: 2.0 })).toBe('Hybrid');
  });

  it('explicit dividend_yield < 1 → Growth', () => {
    expect(classifyIncome({ ticker: 'ZZZZZ', dividend_yield: 0.5 })).toBe('Growth');
  });

  it('CDR ticker KO.NE normalizes to KO → Dividend', () => {
    expect(classifyIncome({ ticker: 'KO.NE', underlying_ticker: 'KO' })).toBe('Dividend');
  });

  it('CDR ticker NVDA.NE normalizes via underlying_ticker → Growth', () => {
    expect(classifyIncome({ ticker: 'NVDA.NE', underlying_ticker: 'NVDA' })).toBe('Growth');
  });

  it('cash asset class → Hybrid', () => {
    expect(classifyIncome({ ticker: 'CASH', asset_class: 'cash' })).toBe('Hybrid');
  });

  it('Speculative sector (Crypto) → Speculative', () => {
    expect(classifyIncome({ ticker: 'UNKWN', sector: 'Cryptocurrency' })).toBe('Speculative');
  });

  it('empty holding → Hybrid (default)', () => {
    expect(classifyIncome({})).toBe('Hybrid');
  });

  it('no arguments → Hybrid (default)', () => {
    expect(classifyIncome()).toBe('Hybrid');
  });
});

// ─── classifyRisk ─────────────────────────────────────────────

describe('classifyRisk', () => {
  it('speculative hard ticker — GME → Speculative', () => {
    expect(classifyRisk({ ticker: 'GME' })).toBe('Speculative');
  });

  it('cash asset class → Defensive', () => {
    expect(classifyRisk({ ticker: 'CASH', asset_class: 'cash' })).toBe('Defensive');
  });

  it('money market asset class → Defensive', () => {
    expect(classifyRisk({ ticker: 'MMKT', asset_class: 'money market' })).toBe('Defensive');
  });

  it('crypto asset class → Speculative', () => {
    expect(classifyRisk({ ticker: 'MYCOIN', asset_class: 'cryptocurrency' })).toBe('Speculative');
  });

  it('Utilities sector → Defensive', () => {
    expect(classifyRisk({ ticker: 'UNKWN', sector: 'Utilities' })).toBe('Defensive');
  });

  it('Technology sector, small cap → Growth', () => {
    expect(classifyRisk({ ticker: 'SMALL', sector: 'Technology', market_cap: 5000 })).toBe('Growth');
  });

  it('Technology sector, mega-cap ≥ 200000 → Core', () => {
    expect(classifyRisk({ ticker: 'NVDA', sector: 'Technology', market_cap: 200_000 })).toBe('Core');
  });

  it('mega-cap market_cap ≥ 200000 without sector → Core', () => {
    expect(classifyRisk({ ticker: 'BIGCO', market_cap: 300_000 })).toBe('Core');
  });

  it('micro-cap market_cap < 300 → Speculative', () => {
    expect(classifyRisk({ ticker: 'TINY', market_cap: 100 })).toBe('Speculative');
  });

  it('small-cap market_cap in [2000, 50000) → Growth', () => {
    expect(classifyRisk({ ticker: 'SMCO', market_cap: 5_000 })).toBe('Growth');
  });

  it('large-cap market_cap ≥ 50000 → Core', () => {
    expect(classifyRisk({ ticker: 'LGCO', market_cap: 60_000 })).toBe('Core');
  });

  it('Speculative sector (Cryptocurrency) → Speculative', () => {
    expect(classifyRisk({ ticker: 'UNKWN', sector: 'Cryptocurrency' })).toBe('Speculative');
  });

  it('Core sector (Financials) → Core', () => {
    expect(classifyRisk({ ticker: 'UNKWN', sector: 'Financials' })).toBe('Core');
  });

  it('bond asset class → Defensive', () => {
    expect(classifyRisk({ ticker: 'BOND', asset_class: 'bond' })).toBe('Defensive');
  });

  it('unknown ticker + no sector + no market_cap → Core (fallback)', () => {
    expect(classifyRisk({ ticker: 'ZZZZZ' })).toBe('Core');
  });

  it('empty holding → Core (fallback)', () => {
    expect(classifyRisk({})).toBe('Core');
  });

  it('no arguments → Core (fallback)', () => {
    expect(classifyRisk()).toBe('Core');
  });

  it('CDR ticker normalizes via underlying_ticker — GME.NE → Speculative', () => {
    expect(classifyRisk({ ticker: 'GME.NE', underlying_ticker: 'GME' })).toBe('Speculative');
  });
});
