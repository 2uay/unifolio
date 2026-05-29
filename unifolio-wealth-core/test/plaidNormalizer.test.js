import { describe, it, expect } from 'vitest';
import { normalizePlaidData, __TEST__ } from '../src/lib/plaidNormalizer';

const { mapAccountSubtype, mapSecurityType, mapTransactionType, pickNativeCurrency } = __TEST__;

// ---------------------------------------------------------------------------
// pickNativeCurrency — Canadian ticker suffix detection
// ---------------------------------------------------------------------------
describe('pickNativeCurrency', () => {
  it('returns CAD for .TO ticker regardless of plaidCurrency', () => {
    expect(pickNativeCurrency('SHOP.TO', 'USD')).toBe('CAD');
  });

  it('returns CAD for .NE ticker', () => {
    expect(pickNativeCurrency('AAPL.NE', 'USD')).toBe('CAD');
  });

  it('returns CAD for .V (TSX Venture) ticker', () => {
    expect(pickNativeCurrency('XYZ.V', 'USD')).toBe('CAD');
  });

  it('trusts plaidCurrency for non-CA ticker', () => {
    expect(pickNativeCurrency('AAPL', 'USD')).toBe('USD');
  });

  it('defaults to USD when no plaidCurrency and non-CA ticker', () => {
    expect(pickNativeCurrency('MSFT', null)).toBe('USD');
  });

  it('returns USD for a plain ticker when plaidCurrency is USD', () => {
    expect(pickNativeCurrency('VOO', 'USD')).toBe('USD');
  });
});

// ---------------------------------------------------------------------------
// mapAccountSubtype
// ---------------------------------------------------------------------------
describe('mapAccountSubtype', () => {
  it("maps 'tfsa' → 'TFSA'", () => {
    expect(mapAccountSubtype('tfsa')).toBe('TFSA');
  });

  it("maps 'TFSA' (uppercase) → 'TFSA'", () => {
    expect(mapAccountSubtype('TFSA')).toBe('TFSA');
  });

  it("maps 'rrsp' → 'RRSP'", () => {
    expect(mapAccountSubtype('rrsp')).toBe('RRSP');
  });

  it("maps 'checking' → 'Cash'", () => {
    expect(mapAccountSubtype('checking')).toBe('Cash');
  });

  it("maps 'savings' → 'Cash'", () => {
    expect(mapAccountSubtype('savings')).toBe('Cash');
  });

  it("maps 'brokerage' → 'Brokerage'", () => {
    expect(mapAccountSubtype('brokerage')).toBe('Brokerage');
  });

  it("maps unknown subtype → 'Brokerage' (default)", () => {
    expect(mapAccountSubtype('unknown_type_xyz')).toBe('Brokerage');
  });

  it('handles null subtype → Brokerage', () => {
    expect(mapAccountSubtype(null)).toBe('Brokerage');
  });

  it('handles undefined subtype → Brokerage', () => {
    expect(mapAccountSubtype(undefined)).toBe('Brokerage');
  });
});

// ---------------------------------------------------------------------------
// mapSecurityType
// ---------------------------------------------------------------------------
describe('mapSecurityType', () => {
  it("maps 'equity' → 'Stock'", () => {
    expect(mapSecurityType('equity')).toBe('Stock');
  });

  it("maps 'etf' → 'ETF'", () => {
    expect(mapSecurityType('etf')).toBe('ETF');
  });

  it("maps 'mutual fund' (space-separated Plaid format) → 'Fund'", () => {
    expect(mapSecurityType('mutual fund')).toBe('Fund');
  });

  it("maps 'fixed income' (Plaid format) → 'Bond'", () => {
    expect(mapSecurityType('fixed income')).toBe('Bond');
  });

  it("maps unknown type → 'Stock' (default)", () => {
    expect(mapSecurityType('cryptocurrency')).toBe('Stock');
  });

  it('handles null type → Stock', () => {
    expect(mapSecurityType(null)).toBe('Stock');
  });
});

// ---------------------------------------------------------------------------
// mapTransactionType
// ---------------------------------------------------------------------------
describe('mapTransactionType', () => {
  it("maps 'buy' → 'Buy'", () => {
    expect(mapTransactionType('buy', undefined)).toBe('Buy');
  });

  it("maps 'sell' → 'Sell'", () => {
    expect(mapTransactionType('sell', undefined)).toBe('Sell');
  });

  it("maps 'dividend' → 'Dividend'", () => {
    expect(mapTransactionType('dividend', undefined)).toBe('Dividend');
  });

  it("maps 'transfer_in' type → 'Transfer In'", () => {
    // type='transfer', subtype='in' → combined='transfer_in'
    expect(mapTransactionType('transfer', 'in')).toBe('Transfer In');
  });

  it("maps type='transfer_in' (direct) → 'Transfer In'", () => {
    expect(mapTransactionType('transfer_in', undefined)).toBe('Transfer In');
  });

  it("maps 'transfer_out' → 'Transfer Out'", () => {
    expect(mapTransactionType('transfer', 'out')).toBe('Transfer Out');
  });

  it("maps unknown type → 'Other'", () => {
    expect(mapTransactionType('cancel', undefined)).toBe('Other');
  });

  it("maps 'fee' → 'Fee'", () => {
    expect(mapTransactionType('fee', undefined)).toBe('Fee');
  });
});

// ---------------------------------------------------------------------------
// normalizePlaidData — integration test with a minimal fixture
// ---------------------------------------------------------------------------
describe('normalizePlaidData', () => {
  const userId = 'user_1';
  const itemId = 'item_abc';
  const institutionId = 'ins_001';

  const fixture = {
    userId,
    itemId,
    institutionId,
    institutionName: 'Test Bank',
    institutionLogo: null,
    plaidAccounts: [
      {
        account_id: 'acc_1',
        name: 'My TFSA',
        official_name: null,
        subtype: 'tfsa',
        balances: { iso_currency_code: 'CAD', available: 5000, current: 5200 },
      },
    ],
    plaidSecurities: [
      {
        security_id: 'sec_1',
        ticker_symbol: 'SHOP.TO',
        name: 'Shopify Inc.',
        type: 'equity',
        close_price: 80.5,
        iso_currency_code: 'USD', // Plaid might misreport for .TO tickers
      },
    ],
    plaidHoldings: [
      {
        security_id: 'sec_1',
        account_id: 'acc_1',
        quantity: 10,
        cost_basis: 650,
        institution_value: 805,
      },
    ],
    plaidTransactions: [
      {
        investment_transaction_id: 'tx_1',
        account_id: 'acc_1',
        security_id: 'sec_1',
        date: '2024-01-15',
        type: 'buy',
        subtype: 'buy',
        quantity: 10,
        price: 65,
        amount: 650,
        fees: 4.99,
        iso_currency_code: 'USD',
      },
    ],
  };

  const result = normalizePlaidData(fixture);

  it('returns an institution with the expected id', () => {
    expect(result.institutions).toHaveLength(1);
    expect(result.institutions[0].id).toBe(`plaid_${userId}_${institutionId}`);
  });

  it('maps account subtype to correct account_type', () => {
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0].account_type).toBe('TFSA');
  });

  it('sets the holding ticker from the security', () => {
    expect(result.holdings).toHaveLength(1);
    expect(result.holdings[0].ticker).toBe('SHOP.TO');
  });

  it('derives holding currency as CAD for .TO ticker (ignoring Plaid USD)', () => {
    expect(result.holdings[0].currency).toBe('CAD');
  });

  it('maps transaction type correctly', () => {
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].transaction_type).toBe('Buy');
  });

  it('empty plaidHoldings returns empty holdings array without throwing', () => {
    const empty = normalizePlaidData({ ...fixture, plaidHoldings: [], plaidTransactions: [] });
    expect(empty.holdings).toHaveLength(0);
    expect(empty.transactions).toHaveLength(0);
  });
});
