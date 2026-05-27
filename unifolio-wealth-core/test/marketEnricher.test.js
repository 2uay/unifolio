import { describe, it, expect } from 'vitest';
import { enrichHoldingsWithMarketData } from '../src/lib/marketEnricher';

// Stub fetchers so tests never hit the network
const noQuotes = async () => ({});
const noProfiles = async () => ({});

// Build a minimal holding fixture
const holding = (overrides = {}) => ({
  ticker: 'AAPL',
  quantity: 10,
  current_price: 150,
  cost_basis: 1200,
  average_price: 120,
  market_value: 1500,
  daily_pnl_amount: null,
  daily_pnl_percent: null,
  sector: null,
  industry: null,
  country: null,
  exchange: null,
  logo: null,
  market_cap: null,
  ...overrides,
});

// Build a live quote object returned by the fetch stub
const quote = (overrides = {}) => ({
  current_price: 160,
  previous_close: 155,
  price_source: 'live',
  valuation_status: 'validated',
  rejected_quote: null,
  ...overrides,
});

describe('enrichHoldingsWithMarketData', () => {
  it('returns holdings unchanged when all quantities are zero', async () => {
    const h = holding({ quantity: 0 });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes: noQuotes, fetchProfiles: noProfiles });
    expect(result).toHaveLength(1);
    // No tickers registered → no fetch → original market_value preserved
    expect(result[0].market_value).toBe(1500);
  });

  it('applies live quote: market_value = qty × current_price', async () => {
    const h = holding({ quantity: 10, cost_basis: 1200 });
    // Quote returns current_price = 160
    const fetchQuotes = async () => ({ AAPL: quote({ current_price: 160, previous_close: 155 }) });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles: noProfiles });
    expect(result[0].market_value).toBe(10 * 160); // 1600
    expect(result[0].marketValue).toBe(10 * 160);
    expect(result[0].current_price).toBe(160);
  });

  it('daily_pnl_amount = (currentPrice - previousClose) × qty when quote is available', async () => {
    const h = holding({ quantity: 10, current_price: 150 });
    const fetchQuotes = async () => ({ AAPL: quote({ current_price: 160, previous_close: 155 }) });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles: noProfiles });
    // daily_pnl = (160 - 155) * 10 = 50
    expect(result[0].daily_pnl_amount).toBe(50);
    expect(result[0].dailyPnl).toBe(50);
  });

  it('daily_pnl_percent uses qty × previousClose as denominator (B8/R10 invariant)', async () => {
    const h = holding({ quantity: 10, current_price: 150 });
    const fetchQuotes = async () => ({ AAPL: quote({ current_price: 160, previous_close: 155 }) });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles: noProfiles });
    // daily_pnl_percent = 50 / (10 * 155) * 100 ≈ 0.3226%
    const expected = (50 / (10 * 155)) * 100;
    expect(result[0].daily_pnl_percent).toBeCloseTo(expected, 4);
    expect(result[0].dailyPct).toBeCloseTo(expected, 4);
    // Must NOT be cost-basis-denominated (cost_basis = 1200)
    expect(result[0].daily_pnl_percent).not.toBeCloseTo((50 / 1200) * 100, 1);
  });

  it('daily_pnl_amount is null when no quote and no broker daily P/L (B8 invariant)', async () => {
    const h = holding({
      quantity: 10,
      current_price: 150,
      daily_pnl_amount: null,
      dailyPnl: null,
    });
    // No quote → no previous_close
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes: noQuotes, fetchProfiles: noProfiles });
    // No live quote + no broker daily → null, not 0
    expect(result[0].daily_pnl_amount).toBeNull();
    expect(result[0].daily_pnl_percent).toBeNull();
  });

  it('preserves broker-provided daily_pnl_amount when no live quote', async () => {
    const h = holding({ quantity: 10, current_price: 150, daily_pnl_amount: 30 });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes: noQuotes, fetchProfiles: noProfiles });
    expect(result[0].daily_pnl_amount).toBe(30);
  });

  it('unrealized_gain_loss_amount = market_value − cost_basis', async () => {
    const h = holding({ quantity: 10, cost_basis: 1200 });
    const fetchQuotes = async () => ({ AAPL: quote({ current_price: 160, previous_close: 155 }) });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles: noProfiles });
    // market_value = 1600, cost_basis = 1200 → unrealized = 400
    expect(result[0].unrealized_gain_loss_amount).toBe(400);
    expect(result[0].unrealizedAmt).toBe(400);
  });

  it('enriches sector from profile when broker did not supply it', async () => {
    const h = holding({ sector: null, industry: null, country: null });
    const fetchProfiles = async () => ({
      AAPL: { finnhubIndustry: 'Technology', country: 'US', logo: 'logo.png', exchange: 'NASDAQ', marketCapitalization: 3000000 },
    });
    const fetchQuotes = async () => ({ AAPL: quote() });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles });
    expect(result[0].sector).toBe('Technology');
    expect(result[0].country).toBe('US');
    expect(result[0].logo).toBe('logo.png');
    expect(result[0].market_cap).toBe(3000000);
  });

  it('does not overwrite broker-supplied sector with profile data', async () => {
    const h = holding({ sector: 'FinancialServices', country: 'CA' });
    const fetchProfiles = async () => ({
      AAPL: { finnhubIndustry: 'Technology', country: 'US' },
    });
    const fetchQuotes = async () => ({ AAPL: quote() });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles });
    // Broker-supplied data wins
    expect(result[0].sector).toBe('FinancialServices');
    expect(result[0].country).toBe('CA');
  });

  it('falls back to broker price when no live quote is available', async () => {
    const h = holding({ quantity: 5, current_price: 200, market_value: 1000 });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes: noQuotes, fetchProfiles: noProfiles });
    // No quote → falls back to broker current_price = 200 → market_value = 5 * 200 = 1000
    expect(result[0].current_price).toBe(200);
    expect(result[0].market_value).toBe(1000);
    expect(result[0].price_source).toBe('broker');
    expect(result[0].valuation_status).toBe('broker_fallback');
  });

  it('handles quote enrichment timeout gracefully (falls back to broker prices)', async () => {
    const h = holding({ quantity: 10, current_price: 150 });
    // fetchQuotes rejects immediately simulating a timeout
    const failQuotes = async () => { throw new Error('Quote enrichment timed out'); };
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes: failQuotes, fetchProfiles: noProfiles });
    // Should fall back to broker price silently (no throw)
    expect(result[0].current_price).toBe(150);
    expect(result[0].market_value).toBe(10 * 150);
  });

  it('uses quote_symbol for the quote lookup key when set', async () => {
    // CDR row: ticker = 'LLY.NE', quote_symbol = 'LLY' (US underlying)
    const h = holding({ ticker: 'LLY.NE', quote_symbol: 'LLY', quantity: 5, current_price: 900 });
    const fetchQuotes = async () => ({ LLY: quote({ current_price: 950, previous_close: 900 }) });
    const result = await enrichHoldingsWithMarketData([h], { fetchQuotes, fetchProfiles: noProfiles });
    expect(result[0].current_price).toBe(950);
    expect(result[0].market_value).toBe(5 * 950); // 4750
  });
});
