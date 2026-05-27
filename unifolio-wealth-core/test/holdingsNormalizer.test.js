import { describe, it, expect } from 'vitest';
import { inferCanonicalCurrency, correctedCurrencyForExchange, withAliases } from '../src/lib/holdingsNormalizer';

describe('inferCanonicalCurrency', () => {
  it('returns USD for NYSE exchange', () => {
    expect(inferCanonicalCurrency({ exchange: 'NYSE', fallback: 'CAD' })).toBe('USD');
  });

  it('returns USD for NASDAQ exchange', () => {
    expect(inferCanonicalCurrency({ exchange: 'NASDAQ', fallback: 'CAD' })).toBe('USD');
  });

  it('returns CAD for TSX exchange', () => {
    expect(inferCanonicalCurrency({ exchange: 'TSX', fallback: 'USD' })).toBe('CAD');
  });

  it('returns CAD for .TO ticker suffix', () => {
    expect(inferCanonicalCurrency({ ticker: 'XIU.TO', fallback: 'USD' })).toBe('CAD');
  });

  it('returns CAD for .NE ticker suffix', () => {
    expect(inferCanonicalCurrency({ ticker: 'SU.NE', fallback: 'USD' })).toBe('CAD');
  });

  it('returns USD for bare 1-5 letter ticker with no Canadian signal', () => {
    expect(inferCanonicalCurrency({ ticker: 'AAPL', fallback: 'CAD' })).toBe('USD');
  });

  it('returns USD for 1-letter bare ticker', () => {
    expect(inferCanonicalCurrency({ ticker: 'F', fallback: 'CAD' })).toBe('USD');
  });

  it('returns USD for identity=us', () => {
    expect(inferCanonicalCurrency({ identity: 'us', fallback: 'CAD' })).toBe('USD');
  });

  it('returns CAD for identity=tsx', () => {
    expect(inferCanonicalCurrency({ identity: 'tsx', fallback: 'USD' })).toBe('CAD');
  });

  it('returns CAD for identity=cdr', () => {
    expect(inferCanonicalCurrency({ identity: 'cdr', fallback: 'USD' })).toBe('CAD');
  });

  it('returns USD for country=US', () => {
    expect(inferCanonicalCurrency({ country: 'US', fallback: 'CAD' })).toBe('USD');
  });

  it('returns CAD for country=CA', () => {
    expect(inferCanonicalCurrency({ country: 'CA', fallback: 'USD' })).toBe('CAD');
  });

  it('returns fallback when no signal is present', () => {
    expect(inferCanonicalCurrency({ fallback: 'EUR' })).toBe('EUR');
  });

  it('identity takes priority over exchange (us identity overrides CAD exchange)', () => {
    expect(inferCanonicalCurrency({ identity: 'us', exchange: 'TSX', fallback: 'CAD' })).toBe('USD');
  });
});

describe('correctedCurrencyForExchange', () => {
  it('returns USD for NYSE via shim', () => {
    expect(correctedCurrencyForExchange('NYSE', 'CAD')).toBe('USD');
  });

  it('returns CAD for TSX via shim', () => {
    expect(correctedCurrencyForExchange('TSX', 'USD')).toBe('CAD');
  });

  it('returns fallback when exchange is unknown', () => {
    expect(correctedCurrencyForExchange('UNKNOWN', 'EUR')).toBe('EUR');
  });
});

describe('withAliases', () => {
  const baseHolding = {
    id: 'h1',
    account_id: 'acc1',
    ticker: 'AAPL',
    quantity: 10,
    average_price: 150,
    current_price: 180,
    cost_basis: 1500,
    currency: 'USD',
  };

  it('creates camelCase aliases for snake_case fields (costBasis/cost_basis)', () => {
    const result = withAliases(baseHolding);
    expect(result.cost_basis).toBe(1500);
    expect(result.costBasis).toBe(1500);
  });

  it('creates camelCase aliases for quantity/position', () => {
    const result = withAliases(baseHolding);
    expect(result.quantity).toBe(10);
    expect(result.position).toBe(10);
  });

  it('keeps USD currency for a USD holding in a CAD account (T00 invariant)', () => {
    const accountMap = { acc1: { base_currency: 'CAD' } };
    const result = withAliases(baseHolding, accountMap);
    // AAPL is a bare US ticker → USD; the account's CAD base_currency must not override it.
    expect(result.currency).toBe('USD');
    expect(result.listing_currency).toBe('USD');
  });

  it('returns CAD for a .TO ticker held in any account', () => {
    const holding = { ...baseHolding, ticker: 'XIU.TO', currency: 'CAD' };
    const accountMap = { acc1: { base_currency: 'CAD' } };
    const result = withAliases(holding, accountMap);
    expect(result.currency).toBe('CAD');
    expect(result.listing_currency).toBe('CAD');
  });

  it('sets unrealized gain from market_value - cost_basis when not provided', () => {
    const holding = { ...baseHolding, market_value: 1800 }; // 10 * 180
    const result = withAliases(holding);
    expect(result.unrealized_gain_loss_amount).toBe(300); // 1800 - 1500
    expect(result.unrealizedAmt).toBe(300);
  });

  it('works with empty accountMap (no account lookup needed)', () => {
    const result = withAliases(baseHolding);
    expect(result.ticker).toBe('AAPL');
    expect(result.currency).toBe('USD');
  });

  it('sets asset_class default to Stock when not provided', () => {
    const result = withAliases(baseHolding);
    expect(result.asset_class).toBe('Stock');
    expect(result.assetClass).toBe('Stock');
  });

  it('initializes purchase_history to [] when not an array', () => {
    const result = withAliases(baseHolding);
    expect(Array.isArray(result.purchase_history)).toBe(true);
    expect(result.purchase_history).toHaveLength(0);
  });
});
