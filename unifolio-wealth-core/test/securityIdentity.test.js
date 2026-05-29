import { describe, it, expect } from 'vitest';
import {
  resolveSecurityIdentity,
  securityKey,
  displayTicker,
  currencyForListing,
  normalizeExchange,
} from '../src/lib/securityIdentity';

describe('resolveSecurityIdentity', () => {
  it('bare NASDAQ ticker (AAPL) resolves to US identity with USD currency', () => {
    const result = resolveSecurityIdentity({ ticker: 'AAPL', currency: 'USD' });
    expect(result.security_identity).toBe('us');
    expect(result.underlying_ticker).toBe('AAPL');
    expect(result.listing_currency).toBe('USD');
    expect(result.currency).toBe('USD');
  });

  it('.TO ticker resolves to TSX identity with CAD currency', () => {
    const result = resolveSecurityIdentity({ ticker: 'TD.TO' });
    expect(result.security_identity).toBe('tsx');
    expect(result.underlying_ticker).toBe('TD');
    expect(result.listing_exchange).toBe('TSX');
    expect(result.listing_currency).toBe('CAD');
  });

  it('.NE ticker resolves to CDR identity with underlying_ticker stripped of exchange suffix', () => {
    const result = resolveSecurityIdentity({ ticker: 'AAPL.NE' });
    expect(result.security_identity).toBe('cdr');
    expect(result.underlying_ticker).toBe('AAPL');
    expect(result.listing_exchange).toBe('NEO');
    expect(result.listing_currency).toBe('CAD');
    expect(result.currency).toBe('CAD');
  });

  it('display_ticker for .NE CDR includes "CDR" suffix on the underlying', () => {
    const result = resolveSecurityIdentity({ ticker: 'AAPL.NE' });
    expect(result.display_ticker).toBe('AAPL CDR');
  });

  it('IBKR row with NASDAQ listing_exchange corrects CAD account-currency tag to USD', () => {
    // IBKR sometimes emits the account base currency on POST/TRFR rows for USD-listed
    // securities when CurrencyPrimary is blank. The exchange is the authoritative signal.
    const result = resolveSecurityIdentity({
      ticker: 'MSFT',
      listing_exchange: 'NASDAQ',
      currency: 'CAD',
    });
    expect(result.security_identity).toBe('us');
    expect(result.currency).toBe('USD');
    expect(result.listing_currency).toBe('USD');
  });

  it('IBKR TSX row with CAD currency tag keeps CAD', () => {
    const result = resolveSecurityIdentity({
      ticker: 'RY',
      listing_exchange: 'TSX',
      currency: 'CAD',
    });
    expect(result.security_identity).toBe('tsx');
    expect(result.listing_currency).toBe('CAD');
    expect(result.currency).toBe('CAD');
  });

  it('bare ticker with CDR in name resolves to CDR identity even without .NE suffix', () => {
    const result = resolveSecurityIdentity({ ticker: 'LLY', name: 'Eli Lilly CDR (CAD Hedged)' });
    expect(result.security_identity).toBe('cdr');
    expect(result.underlying_ticker).toBe('LLY');
    expect(result.listing_currency).toBe('CAD');
  });

  it('missing ticker returns unknown identity', () => {
    const result = resolveSecurityIdentity({ ticker: '' });
    expect(result.security_identity).toBe('unknown');
  });

  it('identity_confidence is high for IBKR rows with full broker identity', () => {
    const result = resolveSecurityIdentity({
      ticker: 'VOO',
      listing_exchange: 'NYSEARCA',
      currency: 'USD',
    });
    expect(result.identity_confidence).toBe('high');
  });

  it('identity_confidence is high for .TO suffix', () => {
    const result = resolveSecurityIdentity({ ticker: 'XIU.TO' });
    expect(result.identity_confidence).toBe('high');
  });
});

describe('securityKey', () => {
  it('two rows with same ticker and currency produce the same key', () => {
    const key1 = securityKey({ ticker: 'AAPL', currency: 'USD' });
    const key2 = securityKey({ ticker: 'AAPL', currency: 'USD' });
    expect(key1).toBe(key2);
  });

  it('different tickers with same currency produce different keys', () => {
    const key1 = securityKey({ ticker: 'AAPL', currency: 'USD' });
    const key2 = securityKey({ ticker: 'MSFT', currency: 'USD' });
    expect(key1).not.toBe(key2);
  });

  it('same ticker in different currencies produce different keys', () => {
    const key1 = securityKey({ ticker: 'TD', currency: 'USD' });
    const key2 = securityKey({ ticker: 'TD', currency: 'CAD' });
    expect(key1).not.toBe(key2);
  });

  it('returns pre-computed security_key field when present', () => {
    const row = { security_key: 'AAPL@NASDAQ:USD', ticker: 'AAPL', currency: 'USD' };
    expect(securityKey(row)).toBe('AAPL@NASDAQ:USD');
  });

  it('US listing and CDR of same underlying have distinct keys after resolveSecurityIdentity', () => {
    const usRow = resolveSecurityIdentity({ ticker: 'AAPL', currency: 'USD' });
    const cdrRow = resolveSecurityIdentity({ ticker: 'AAPL.NE' });
    expect(securityKey(usRow)).not.toBe(securityKey(cdrRow));
  });

  it('handles empty row without throwing', () => {
    expect(() => securityKey({})).not.toThrow();
  });
});

describe('displayTicker', () => {
  it('plain US stock returns the bare ticker as-is', () => {
    const result = resolveSecurityIdentity({ ticker: 'AAPL', currency: 'USD' });
    expect(displayTicker(result)).toBe('AAPL');
  });

  it('CDR row returns "<underlying> CDR"', () => {
    const result = resolveSecurityIdentity({ ticker: 'AAPL.NE' });
    expect(displayTicker(result)).toBe('AAPL CDR');
  });

  it('TSX row returns the .TO quote symbol', () => {
    const result = resolveSecurityIdentity({ ticker: 'TD.TO' });
    // display_ticker for a TSX row is the .TO quote symbol
    expect(displayTicker(result)).toContain('TD');
    expect(displayTicker(result)).not.toContain('CDR');
  });

  it('falls back to ticker field when no display_ticker present', () => {
    expect(displayTicker({ ticker: 'VOO' })).toBe('VOO');
  });

  it('returns empty string for an empty row', () => {
    expect(displayTicker({})).toBe('');
  });
});

describe('currencyForListing', () => {
  it('NYSE → USD', () => {
    expect(currencyForListing('NYSE')).toBe('USD');
  });

  it('NASDAQ → USD', () => {
    expect(currencyForListing('NASDAQ')).toBe('USD');
  });

  it('TSX → CAD', () => {
    expect(currencyForListing('TSX')).toBe('CAD');
  });

  it('TSXV → CAD', () => {
    expect(currencyForListing('TSXV')).toBe('CAD');
  });

  it('NEO (Cboe Canada) → CAD', () => {
    expect(currencyForListing('NEO')).toBe('CAD');
  });

  it('XTSE (IBKR MIC code for TSX) normalises to TSX → CAD', () => {
    expect(currencyForListing('XTSE')).toBe('CAD');
  });

  it('XNAS (IBKR MIC code for NASDAQ) normalises to NASDAQ → USD', () => {
    expect(currencyForListing('XNAS')).toBe('USD');
  });

  it('NYSEARCA → USD', () => {
    expect(currencyForListing('NYSEARCA')).toBe('USD');
  });

  it('unknown exchange → null', () => {
    expect(currencyForListing('LSE')).toBeNull();
  });

  it('empty string → null', () => {
    expect(currencyForListing('')).toBeNull();
  });
});
