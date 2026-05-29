import { describe, it, expect } from 'vitest';
import { linkTransferTransactions, __TEST__ } from '../src/lib/transferLinker';

const { scorePair, originalLotFromBuys, direction, hintFrom } = __TEST__;

// ---------------------------------------------------------------------------
// direction()
// ---------------------------------------------------------------------------
describe('direction', () => {
  it('returns "in" for Transfer In type', () => {
    expect(direction({ type: 'Transfer In' })).toBe('in');
  });
  it('returns "out" for Transfer Out type', () => {
    expect(direction({ type: 'Transfer Out' })).toBe('out');
  });
  it('returns "in" for transfer_in transaction_type', () => {
    expect(direction({ transaction_type: 'transfer_in' })).toBe('in');
  });
  it('returns "out" for transfer_out transaction_type', () => {
    expect(direction({ transaction_type: 'transfer_out' })).toBe('out');
  });
  it('returns "in" for ATON type', () => {
    expect(direction({ type: 'ATON' })).toBe('in');
  });
  it('returns "in" for IPD type', () => {
    expect(direction({ type: 'IPD' })).toBe('in');
  });
  it('returns "in" for Position Transfer In', () => {
    expect(direction({ type: 'Position Transfer In' })).toBe('in');
  });
  it('returns "out" for Position Transfer Out', () => {
    expect(direction({ type: 'Position Transfer Out' })).toBe('out');
  });
  it('respects transferDirection field over type', () => {
    expect(direction({ transferDirection: 'in', type: 'Transfer Out' })).toBe('in');
  });
  it('respects transfer_direction field over type', () => {
    expect(direction({ transfer_direction: 'out', type: 'Transfer In' })).toBe('out');
  });
  it('returns null for non-transfer type', () => {
    expect(direction({ type: 'Buy' })).toBeNull();
  });
  it('returns null for empty object', () => {
    expect(direction({})).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// hintFrom()
// ---------------------------------------------------------------------------
describe('hintFrom', () => {
  it('returns null when no hint fields present', () => {
    expect(hintFrom({ type: 'Transfer In', ticker: 'AAPL' })).toBeNull();
  });
  it('returns lowercased destinationAccount', () => {
    expect(hintFrom({ destinationAccount: 'IBKR' })).toBe('ibkr');
  });
  it('returns lowercased sourceAccount', () => {
    expect(hintFrom({ sourceAccount: 'Wealthsimple' })).toBe('wealthsimple');
  });
  it('includes notes field', () => {
    expect(hintFrom({ notes: 'Transfer to questrade' })).toBe('transfer to questrade');
  });
  it('includes transfer_context.notes', () => {
    expect(hintFrom({ transfer_context: { notes: 'ATON from WS' } })).toBe('aton from ws');
  });
  it('includes transferContext.destinationAccount', () => {
    expect(hintFrom({ transferContext: { destinationAccount: 'IBKR' } })).toBe('ibkr');
  });
  it('joins multiple hint fields with space', () => {
    const result = hintFrom({ destinationAccount: 'IBKR', notes: 'aton' });
    expect(result).toContain('ibkr');
    expect(result).toContain('aton');
  });
  it('filters out falsy candidates', () => {
    expect(hintFrom({ destinationAccount: '', notes: 'ibkr' })).toBe('ibkr');
  });
});

// ---------------------------------------------------------------------------
// scorePair()
// ---------------------------------------------------------------------------
describe('scorePair', () => {
  const baseOut = {
    ticker: 'AAPL', account: 'ws-1', quantity: -100, date: '2024-03-01',
    institution: 'Wealthsimple',
  };
  const baseIn = {
    ticker: 'AAPL', account: 'ibkr-1', quantity: 100, date: '2024-03-03',
    institution: 'IBKR',
  };

  it('returns a positive score for a matching pair', () => {
    expect(scorePair(baseOut, baseIn)).toBeGreaterThan(0);
  });
  it('returns -Infinity for mismatched tickers', () => {
    expect(scorePair(baseOut, { ...baseIn, ticker: 'MSFT' })).toBe(-Infinity);
  });
  it('returns -Infinity when both rows share the same account', () => {
    expect(scorePair(baseOut, { ...baseIn, account: 'ws-1' })).toBe(-Infinity);
  });
  it('returns -Infinity when quantity is zero', () => {
    expect(scorePair({ ...baseOut, quantity: 0 }, baseIn)).toBe(-Infinity);
  });
  it('returns -Infinity when qty delta exceeds 1%', () => {
    // 100 vs 102 = 2% delta
    expect(scorePair(baseOut, { ...baseIn, quantity: 102 })).toBe(-Infinity);
  });
  it('accepts qty within 1% tolerance', () => {
    // 100 vs 100.5 = 0.5% delta
    expect(scorePair(baseOut, { ...baseIn, quantity: 100.5 })).toBeGreaterThan(-Infinity);
  });
  it('returns -Infinity when dates are more than 7 days apart', () => {
    expect(scorePair(baseOut, { ...baseIn, date: '2024-03-15' })).toBe(-Infinity);
  });
  it('accepts dates exactly 7 days apart', () => {
    expect(scorePair(baseOut, { ...baseIn, date: '2024-03-08' })).toBeGreaterThan(-Infinity);
  });
  it('scores same-day pair higher than 5-day apart pair', () => {
    const sameDay = scorePair(baseOut, { ...baseIn, date: '2024-03-01' });
    const fiveDays = scorePair(baseOut, { ...baseIn, date: '2024-03-06' });
    expect(sameDay).toBeGreaterThan(fiveDays);
  });
  it('boosts score when out-hint mentions destination institution', () => {
    const withHint = scorePair(
      { ...baseOut, notes: 'transfer to ibkr' },
      baseIn
    );
    expect(withHint).toBeGreaterThan(scorePair(baseOut, baseIn));
  });
  it('normalises .TO ticker suffix before comparing', () => {
    const outTO = { ...baseOut, ticker: 'XIU.TO' };
    const inTO  = { ...baseIn,  ticker: 'XIU.TO' };
    expect(scorePair(outTO, inTO)).toBeGreaterThan(0);
  });
  it('normalises CDR suffix before comparing', () => {
    const outCDR = { ...baseOut, ticker: 'AAPL CDR' };
    expect(scorePair(outCDR, baseIn)).toBeGreaterThan(0);
  });
  it('handles invalid dates by returning -Infinity', () => {
    expect(scorePair({ ...baseOut, date: 'bad-date' }, baseIn)).toBe(-Infinity);
  });
});

// ---------------------------------------------------------------------------
// originalLotFromBuys()
// ---------------------------------------------------------------------------
describe('originalLotFromBuys', () => {
  const makeBuy = (overrides) => ({
    type: 'Buy',
    account: 'ws-1',
    ticker: 'AAPL',
    quantity: 10,
    price: 150,
    date: '2024-01-15',
    ...overrides,
  });

  const outRow = {
    account: 'ws-1',
    ticker: 'AAPL',
    quantity: -10,
    date: '2024-02-01',
    institution: 'Wealthsimple',
  };

  it('returns null when transactions list is empty', () => {
    expect(originalLotFromBuys([], outRow)).toBeNull();
  });
  it('returns null when outRow has no account', () => {
    expect(originalLotFromBuys([makeBuy()], { ...outRow, account: undefined })).toBeNull();
  });
  it('returns null when no buys exist in the source account/ticker', () => {
    const buy = makeBuy({ account: 'ibkr-1' }); // different account
    expect(originalLotFromBuys([buy], outRow)).toBeNull();
  });
  it('returns null when buys have no usable price', () => {
    const buy = makeBuy({ price: 0, grossAmount: undefined, costBasis: undefined });
    expect(originalLotFromBuys([buy], outRow)).toBeNull();
  });
  it('returns correct avg price for a single buy that covers the full qty', () => {
    const buy = makeBuy({ quantity: 10, price: 180 });
    const result = originalLotFromBuys([buy, { ...outRow, type: 'Transfer Out' }], outRow);
    expect(result).not.toBeNull();
    expect(result.price).toBeCloseTo(180, 5);
    expect(result.consumedQty).toBeCloseTo(10, 5);
  });
  it('FIFO-consumes two buys and returns weighted average price', () => {
    // Buy 5 @ 100, Buy 5 @ 200 → avg 150 for 10 shares
    const txns = [
      makeBuy({ quantity: 5, price: 100, date: '2024-01-10' }),
      makeBuy({ quantity: 5, price: 200, date: '2024-01-20' }),
    ];
    const result = originalLotFromBuys(txns, outRow);
    expect(result).not.toBeNull();
    expect(result.price).toBeCloseTo(150, 5);
    expect(result.consumedQty).toBeCloseTo(10, 5);
  });
  it('only consumes as many lots as needed (partial FIFO)', () => {
    // Transfer-out 5 shares, two buys of 5 each → should only consume first lot
    const txns = [
      makeBuy({ quantity: 5, price: 100, date: '2024-01-10' }),
      makeBuy({ quantity: 5, price: 200, date: '2024-01-20' }),
    ];
    const partialOut = { ...outRow, quantity: -5 };
    const result = originalLotFromBuys(txns, partialOut);
    expect(result).not.toBeNull();
    expect(result.price).toBeCloseTo(100, 5);
    expect(result.consumedQty).toBeCloseTo(5, 5);
  });
  it('uses grossAmount/qty as fallback price when price field is 0', () => {
    const buy = makeBuy({ price: 0, grossAmount: 1500, quantity: 10 });
    const result = originalLotFromBuys([buy], outRow);
    expect(result).not.toBeNull();
    expect(result.price).toBeCloseTo(150, 5);
  });
  it('uses costBasis/qty as second fallback price', () => {
    const buy = makeBuy({ price: 0, grossAmount: undefined, costBasis: 1200, quantity: 10 });
    const result = originalLotFromBuys([buy], outRow);
    expect(result).not.toBeNull();
    expect(result.price).toBeCloseTo(120, 5);
  });
  it('ignores buys dated after the transfer-out date', () => {
    const futureBuy = makeBuy({ date: '2024-03-01' }); // after outRow.date 2024-02-01
    expect(originalLotFromBuys([futureBuy], outRow)).toBeNull();
  });
  it('populates sourceBroker from outRow.institution', () => {
    const buy = makeBuy({ quantity: 10, price: 150 });
    const result = originalLotFromBuys([buy], { ...outRow, institution: 'WS Trade' });
    expect(result.sourceBroker).toBe('WS Trade');
  });
  it('includes a human-readable note', () => {
    const buy = makeBuy({ quantity: 10, price: 150 });
    const result = originalLotFromBuys([buy], outRow);
    expect(result.note).toMatch(/cost basis carried from/i);
  });
});

// ---------------------------------------------------------------------------
// linkTransferTransactions() — end-to-end
// ---------------------------------------------------------------------------
describe('linkTransferTransactions', () => {
  function makeOut(overrides) {
    return {
      id: 'out-1', type: 'Transfer Out', account: 'ws-1',
      ticker: 'AAPL', quantity: -50, date: '2024-04-01',
      institution: 'Wealthsimple',
      ...overrides,
    };
  }
  function makeIn(overrides) {
    return {
      id: 'in-1', type: 'Transfer In', account: 'ibkr-1',
      ticker: 'AAPL', quantity: 50, date: '2024-04-03',
      institution: 'IBKR',
      ...overrides,
    };
  }
  function makeBuy(overrides) {
    return {
      id: 'buy-1', type: 'Buy', account: 'ws-1',
      ticker: 'AAPL', quantity: 50, price: 170, date: '2024-02-15',
      ...overrides,
    };
  }

  it('returns the input unchanged when passed an empty array', () => {
    expect(linkTransferTransactions([])).toEqual([]);
  });
  it('returns transactions unchanged when no transfer types exist', () => {
    const txns = [{ id: 'b1', type: 'Buy', ticker: 'AAPL' }];
    const result = linkTransferTransactions(txns);
    expect(result[0]).not.toHaveProperty('_linkedSource');
    expect(result[0]).not.toHaveProperty('_linkedDestination');
  });
  it('does not annotate when there are only inbound transfers (no outs)', () => {
    const result = linkTransferTransactions([makeIn()]);
    expect(result[0]).not.toHaveProperty('_linkedSource');
  });
  it('does not annotate when there are only outbound transfers (no ins)', () => {
    const result = linkTransferTransactions([makeOut()]);
    expect(result[0]).not.toHaveProperty('_linkedDestination');
  });
  it('annotates matching in with _linkedSource and out with _linkedDestination', () => {
    const result = linkTransferTransactions([makeOut(), makeIn()]);
    const out = result.find(t => t.id === 'out-1');
    const inn = result.find(t => t.id === 'in-1');
    expect(inn).toHaveProperty('_linkedSource');
    expect(out).toHaveProperty('_linkedDestination');
  });
  it('does not mutate the original input objects', () => {
    const txns = [makeOut(), makeIn()];
    linkTransferTransactions(txns);
    expect(txns[0]).not.toHaveProperty('_linkedDestination');
    expect(txns[1]).not.toHaveProperty('_linkedSource');
  });
  it('_linkedSource includes sourceBroker from the out row', () => {
    const result = linkTransferTransactions([makeOut(), makeIn()]);
    const inn = result.find(t => t.id === 'in-1');
    expect(inn._linkedSource.sourceBroker).toBe('Wealthsimple');
  });
  it('_linkedDestination includes destinationBroker from the in row', () => {
    const result = linkTransferTransactions([makeOut(), makeIn()]);
    const out = result.find(t => t.id === 'out-1');
    expect(out._linkedDestination.destinationBroker).toBe('IBKR');
  });
  it('propagates cost basis price when source buys exist', () => {
    const result = linkTransferTransactions([makeOut(), makeIn(), makeBuy()]);
    const inn = result.find(t => t.id === 'in-1');
    expect(inn._linkedSource.price).toBeCloseTo(170, 5);
  });
  it('omits price in _linkedSource when no source buys are found', () => {
    // No buy transaction included
    const result = linkTransferTransactions([makeOut(), makeIn()]);
    const inn = result.find(t => t.id === 'in-1');
    expect(inn._linkedSource).not.toHaveProperty('price');
  });
  it('note references "no buys found" when cost basis is unavailable', () => {
    const result = linkTransferTransactions([makeOut(), makeIn()]);
    const inn = result.find(t => t.id === 'in-1');
    expect(inn._linkedSource.note).toMatch(/no buys found/i);
  });
  it('does not link transfers with mismatched tickers', () => {
    const result = linkTransferTransactions([
      makeOut({ ticker: 'AAPL' }),
      makeIn({ ticker: 'MSFT' }),
    ]);
    expect(result.find(t => t.id === 'in-1')).not.toHaveProperty('_linkedSource');
  });
  it('does not link when dates are more than 7 days apart', () => {
    const result = linkTransferTransactions([
      makeOut({ date: '2024-04-01' }),
      makeIn({ date: '2024-04-15' }),
    ]);
    expect(result.find(t => t.id === 'in-1')).not.toHaveProperty('_linkedSource');
  });
  it('does not link transfers in the same account', () => {
    const result = linkTransferTransactions([
      makeOut({ account: 'ws-1' }),
      makeIn({ account: 'ws-1' }),
    ]);
    expect(result.find(t => t.id === 'in-1')).not.toHaveProperty('_linkedSource');
  });
  it('greedy match: two separate pairs are each linked to their best match', () => {
    const txns = [
      makeOut({ id: 'out-A', ticker: 'AAPL', account: 'ws-1', date: '2024-04-01' }),
      makeOut({ id: 'out-B', ticker: 'MSFT', account: 'ws-2', date: '2024-04-02' }),
      makeIn({ id: 'in-A', ticker: 'AAPL', account: 'ibkr-1', date: '2024-04-03' }),
      makeIn({ id: 'in-B', ticker: 'MSFT', account: 'ibkr-2', date: '2024-04-04' }),
    ];
    const result = linkTransferTransactions(txns);
    const inA = result.find(t => t.id === 'in-A');
    const inB = result.find(t => t.id === 'in-B');
    expect(inA._linkedSource.sourceTxId).toBe('out-A');
    expect(inB._linkedSource.sourceTxId).toBe('out-B');
  });
  it('each out/in is matched at most once (no double-matching)', () => {
    // Two in-rows for the same ticker/qty/date — only one should be linked
    const txns = [
      makeOut({ id: 'out-1' }),
      makeIn({ id: 'in-1', account: 'ibkr-1' }),
      makeIn({ id: 'in-2', account: 'ibkr-2' }),
    ];
    const result = linkTransferTransactions(txns);
    const linked = result.filter(t => t._linkedSource);
    expect(linked.length).toBe(1);
  });
  it('handles transaction_type snake_case variant', () => {
    const result = linkTransferTransactions([
      { id: 'out-1', transaction_type: 'transfer_out', account: 'ws-1', ticker: 'AAPL', quantity: -20, date: '2024-04-01', institution: 'WS' },
      { id: 'in-1',  transaction_type: 'transfer_in',  account: 'ibkr-1', ticker: 'AAPL', quantity: 20,  date: '2024-04-02', institution: 'IBKR' },
    ]);
    expect(result.find(t => t.id === 'in-1')).toHaveProperty('_linkedSource');
  });
  it('handles ATON type on the in-side', () => {
    const result = linkTransferTransactions([
      makeOut({ id: 'out-1' }),
      { id: 'in-1', type: 'ATON', account: 'ibkr-1', ticker: 'AAPL', quantity: 50, date: '2024-04-02', institution: 'IBKR' },
    ]);
    expect(result.find(t => t.id === 'in-1')).toHaveProperty('_linkedSource');
  });
});
