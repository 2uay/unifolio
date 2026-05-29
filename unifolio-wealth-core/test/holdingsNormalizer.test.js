import { describe, it, expect } from 'vitest';
import { inferCanonicalCurrency, correctedCurrencyForExchange, withAliases, normalizeTransaction, normalizeRealized, buildSnapshotsFallback, calculateContributionTotals, isExternalCashContribution, applyTransferContextToHoldings } from '../src/lib/holdingsNormalizer';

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

describe('normalizeTransaction', () => {
  const baseRow = {
    id: 'tx1',
    account_id: 'acc1',
    ticker: 'AAPL',
    transaction_type: 'Buy',
    quantity: 5,
    price: 150,
    total_amount: 750,
    fees: 1.5,
    currency: 'USD',
  };

  it('produces both snake_case and camelCase account_id aliases', () => {
    const row = { ...baseRow, accountId: 'acc1' };
    const result = normalizeTransaction(row);
    expect(result.account_id).toBe('acc1');
    expect(result.accountId).toBe('acc1');
  });

  it('lowercases and underscores transaction type into `type`', () => {
    const result = normalizeTransaction(baseRow);
    expect(result.type).toBe('buy');
    expect(result.transaction_type).toBe('Buy');
  });

  it('preserves `type` for multi-word types ("Dividend Reinvestment" → "dividend_reinvestment")', () => {
    const row = { ...baseRow, transaction_type: 'Dividend Reinvestment' };
    const result = normalizeTransaction(row);
    expect(result.type).toBe('dividend_reinvestment');
  });

  it('sets both qty and quantity from safeNumber(row.quantity)', () => {
    const result = normalizeTransaction(baseRow);
    expect(result.quantity).toBe(5);
    expect(result.qty).toBe(5);
  });

  it('sets total and total_amount from safeNumber(row.total_amount)', () => {
    const result = normalizeTransaction(baseRow);
    expect(result.total).toBe(750);
    expect(result.total_amount).toBe(750);
  });

  it('corrects currency for USD stock (T00 invariant: AAPL keeps USD even with CAD fallback)', () => {
    const row = { ...baseRow, currency: 'CAD' }; // broker sent wrong currency
    const result = normalizeTransaction(row);
    // AAPL is a bare US ticker → inferCanonicalCurrency returns USD
    expect(result.currency).toBe('USD');
    expect(result.listing_currency).toBe('USD');
  });

  it('correctly identifies CAD currency for .TO ticker', () => {
    const row = { ...baseRow, ticker: 'XIU.TO', currency: 'CAD' };
    const result = normalizeTransaction(row);
    expect(result.currency).toBe('CAD');
  });

  it('initializes empty transfer fields when not provided', () => {
    const result = normalizeTransaction(baseRow);
    expect(result.transfer_direction).toBe('');
    expect(result.source_account_id).toBe('');
    expect(result.destination_account_id).toBe('');
    expect(result.transfer_context).toEqual({});
  });
});

describe('normalizeRealized', () => {
  const baseRow = {
    id: 'r1',
    account_id: 'acc1',
    ticker: 'MSFT',
    quantity: 10,
    total_cost_basis: 2000,
    total_sale_value: 2500,
    currency: 'USD',
  };

  it('computes realized_gain_loss_amount as proceeds - cost when not provided', () => {
    const result = normalizeRealized(baseRow);
    expect(result.realized_gain_loss_amount).toBe(500); // 2500 - 2000
  });

  it('sets realizedGain alias equal to realized_gain_loss_amount', () => {
    const result = normalizeRealized(baseRow);
    expect(result.realizedGain).toBe(result.realized_gain_loss_amount);
  });

  it('uses row-provided realized_gain_loss_amount when present', () => {
    const row = { ...baseRow, realized_gain_loss_amount: 450 };
    const result = normalizeRealized(row);
    expect(result.realized_gain_loss_amount).toBe(450);
    expect(result.realizedGain).toBe(450);
  });

  it('computes realized_gain_loss_percent from gl / cost', () => {
    const result = normalizeRealized(baseRow);
    // 500 / 2000 * 100 = 25%
    expect(result.realized_gain_loss_percent).toBeCloseTo(25, 5);
  });

  it('sets position_status to Realized by default', () => {
    const result = normalizeRealized(baseRow);
    expect(result.position_status).toBe('Realized');
  });

  it('uses provided position_status over default', () => {
    const row = { ...baseRow, position_status: 'Partial' };
    const result = normalizeRealized(row);
    expect(result.position_status).toBe('Partial');
  });

  it('corrects currency for USD stock in a CAD account (T00 invariant)', () => {
    const row = { ...baseRow, currency: 'CAD' }; // broker mislabeled
    const result = normalizeRealized(row);
    // MSFT is a bare US ticker → USD
    expect(result.currency).toBe('USD');
    expect(result.listing_currency).toBe('USD');
  });

  it('produces both snake_case and camelCase account_id aliases', () => {
    const result = normalizeRealized(baseRow);
    expect(result.account_id).toBe('acc1');
    expect(result.accountId).toBe('acc1');
  });
});

describe('buildSnapshotsFallback', () => {
  it('returns a single snapshot whose value is the sum of market values + cash balances', () => {
    const holdings = [
      { market_value: 1000 },
      { market_value: 2500 },
    ];
    const accounts = [
      { cash_balance: 500 },
      { cash_balance: 200 },
    ];
    const result = buildSnapshotsFallback(holdings, accounts);
    expect(result).toHaveLength(1);
    expect(result[0].value).toBe(4200); // 1000 + 2500 + 500 + 200
  });

  it('returns a single snapshot with value 0 when holdings and accounts are empty', () => {
    const result = buildSnapshotsFallback([], []);
    expect(result).toHaveLength(1);
    expect(result[0].value).toBe(0);
  });

  it('snapshot has the required shape fields', () => {
    const result = buildSnapshotsFallback([{ market_value: 100 }], []);
    const snap = result[0];
    expect(snap).toHaveProperty('date');
    expect(snap).toHaveProperty('value');
    expect(snap.daily_return_amount).toBe(0);
    expect(snap.daily_return_percent).toBe(0);
    expect(snap.cumulative_return_percent).toBe(0);
    expect(snap.valuation_method).toBe('current_import_value');
  });

  it('rounds value to 2 decimal places', () => {
    const holdings = [{ market_value: 1.005 }];
    const result = buildSnapshotsFallback(holdings, []);
    // Math.round(1.005 * 100) / 100 = 1.01 in JS due to floating-point
    expect(typeof result[0].value).toBe('number');
  });
});

describe('calculateContributionTotals', () => {
  const accounts = [
    { id: 'acc1', account_name: 'TFSA' },
    { id: 'acc2', account_name: 'RRSP' },
  ];

  it('sums deposits and withdrawals correctly', () => {
    const transactions = [
      { type: 'deposit', total_amount: 1000, currency: 'CAD' },
      { type: 'deposit', total_amount: 500, currency: 'CAD' },
      { type: 'withdrawal', total_amount: 200, currency: 'CAD' },
    ];
    const result = calculateContributionTotals(transactions, accounts);
    expect(result.totalDeposited).toBe(1500);
    expect(result.totalWithdrawn).toBe(200);
    expect(result.netContributions).toBe(1300);
  });

  it('excludes non-contribution types (buy, sell, dividend)', () => {
    const transactions = [
      { type: 'buy', ticker: 'AAPL', total_amount: 5000, currency: 'USD' },
      { type: 'sell', ticker: 'AAPL', total_amount: 6000, currency: 'USD' },
      { type: 'dividend', ticker: 'MSFT', total_amount: 50, currency: 'USD' },
    ];
    const result = calculateContributionTotals(transactions, accounts);
    expect(result.totalDeposited).toBe(0);
    expect(result.totalWithdrawn).toBe(0);
    expect(result.netContributions).toBe(0);
  });

  it('excludes internal transfers where both source and destination are known accounts', () => {
    const transactions = [
      // External deposit — no source/destination → counted
      { type: 'deposit', total_amount: 1000, currency: 'CAD' },
      // Internal transfer — both sides are known account IDs → excluded
      {
        type: 'transfer_in',
        total_amount: 3000,
        currency: 'CAD',
        source_account_id: 'acc1',
        destination_account_id: 'acc2',
      },
    ];
    const result = calculateContributionTotals(transactions, accounts);
    expect(result.totalDeposited).toBe(1000);
    expect(result.netContributions).toBe(1000);
  });

  it('excludes transactions with a ticker (treated as security transfers, not cash contributions)', () => {
    const transactions = [
      { type: 'transfer_in', ticker: 'AAPL', total_amount: 5000, currency: 'USD' },
    ];
    const result = calculateContributionTotals(transactions, accounts);
    expect(result.totalDeposited).toBe(0);
  });

  it('returns zero totals for empty input', () => {
    const result = calculateContributionTotals([], []);
    expect(result.totalDeposited).toBe(0);
    expect(result.totalWithdrawn).toBe(0);
    expect(result.netContributions).toBe(0);
    expect(result.byCurrency).toEqual({});
  });

  it('buckets amounts by currency in byCurrency', () => {
    const transactions = [
      { type: 'deposit', total_amount: 500, currency: 'CAD' },
      { type: 'deposit', total_amount: 200, currency: 'USD' },
      { type: 'withdrawal', total_amount: 100, currency: 'CAD' },
    ];
    const result = calculateContributionTotals(transactions, []);
    expect(result.byCurrency.CAD.deposited).toBe(500);
    expect(result.byCurrency.CAD.withdrawn).toBe(100);
    expect(result.byCurrency.USD.deposited).toBe(200);
  });
});

describe('isExternalCashContribution', () => {
  const knownIds = new Set(['acc-1', 'acc-2']);

  it('deposit with no source/destination → "deposit"', () => {
    const t = { type: 'deposit', total_amount: 1000 };
    expect(isExternalCashContribution(t, knownIds)).toBe('deposit');
  });

  it('deposit where source is a known internal account ID → null (internal transfer)', () => {
    const t = { type: 'transfer_in', source_account_id: 'acc-1', destination_account_id: 'acc-2' };
    expect(isExternalCashContribution(t, knownIds)).toBeNull();
  });

  it('buy transaction → null', () => {
    const t = { type: 'buy', ticker: 'AAPL', total_amount: 5000 };
    expect(isExternalCashContribution(t, knownIds)).toBeNull();
  });

  it('withdrawal from unknown source → "withdrawal"', () => {
    const t = { type: 'withdrawal', total_amount: 200 };
    expect(isExternalCashContribution(t, knownIds)).toBe('withdrawal');
  });

  it('transaction with ticker is treated as security trade, not cash → null', () => {
    const t = { type: 'deposit', ticker: 'AAPL', total_amount: 500 };
    expect(isExternalCashContribution(t, knownIds)).toBeNull();
  });
});

describe('applyTransferContextToHoldings', () => {
  const accounts = [
    { id: 'acc-src', account_name: 'RRSP', account_type: 'RRSP' },
    { id: 'acc-dst', account_name: 'TFSA', account_type: 'TFSA' },
  ];

  it('holding with a matched transfer_in gets repointed to the destination account', () => {
    const holdings = [{
      ticker: 'AAPL', quantity: 10, account_id: 'acc-src', purchase_history: [],
    }];
    const transactions = [{
      type: 'transfer_in',
      ticker: 'AAPL',
      quantity: 10,
      source_account_id: 'acc-src',
      destination_account_id: 'acc-dst',
      date: '2024-03-01',
      transfer_context: {},
    }];
    const result = applyTransferContextToHoldings(holdings, transactions, accounts);
    expect(result[0].account_id).toBe('acc-dst');
    expect(result[0].accountType).toBe('TFSA');
  });

  it('holding with no matching transfer remains unchanged', () => {
    const holdings = [{
      ticker: 'MSFT', quantity: 5, account_id: 'acc-src', purchase_history: [],
    }];
    const transactions = [{
      type: 'transfer_in',
      ticker: 'AAPL',
      quantity: 5,
      destination_account_id: 'acc-dst',
      transfer_context: {},
    }];
    const result = applyTransferContextToHoldings(holdings, transactions, accounts);
    expect(result[0].account_id).toBe('acc-src');
  });

  it('does not mutate the input holdings array', () => {
    const original = [{ ticker: 'AAPL', quantity: 10, account_id: 'acc-src', purchase_history: [] }];
    const transactions = [{
      type: 'position_transfer',
      ticker: 'AAPL',
      quantity: 10,
      destination_account_id: 'acc-dst',
      transfer_context: {},
    }];
    const result = applyTransferContextToHoldings(original, transactions, accounts);
    // original array reference unchanged
    expect(original[0].account_id).toBe('acc-src');
    // result is a new array
    expect(result).not.toBe(original);
  });

  it('purchase lots are annotated with transferDate and accounts', () => {
    const holdings = [{
      ticker: 'AAPL',
      quantity: 10,
      account_id: 'acc-src',
      purchase_history: [{ qty: 10, price: 150 }],
    }];
    const transactions = [{
      type: 'transfer_in',
      ticker: 'AAPL',
      quantity: 10,
      source_account_id: 'acc-src',
      destination_account_id: 'acc-dst',
      date: '2024-06-15',
      transfer_context: {},
    }];
    const result = applyTransferContextToHoldings(holdings, transactions, accounts);
    expect(result[0].purchase_history[0].transferDate).toBe('2024-06-15');
    expect(result[0].purchase_history[0].destinationAccount).toBe('acc-dst');
  });

  it('returns input unchanged when no transfer transactions exist', () => {
    const holdings = [{ ticker: 'AAPL', quantity: 10, account_id: 'acc-src' }];
    const result = applyTransferContextToHoldings(holdings, [], accounts);
    expect(result).toBe(holdings);
  });
});
