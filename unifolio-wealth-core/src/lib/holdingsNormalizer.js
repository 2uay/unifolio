import { safeNumber, safeDivide } from '@/lib/safeNum';
import { displayTicker, securityKey } from '@/lib/securityIdentity';

// Canonical trading currency inference. Used to correct rows already
// persisted in Supabase before the upstream import-time fix landed.
// Tries every reliable signal in priority order:
//   1. security_identity ('us'|'tsx'|'cdr') — set during import by
//      resolveSecurityIdentity, present on every row that went through it.
//   2. Listing exchange (NASDAQ/NYSE → USD, TSX/NEO → CAD).
//   3. Issuer country (US → USD, CA → CAD).
//   4. Ticker suffix (.TO/.NE/.V/.CN → CAD).
//   5. Bare ticker with no Canadian signal → USD (mirrors securityIdentity
//      Phase 3b: a bare ticker with no CDR text is, by overwhelming
//      empirical default, a US listing).
//   6. Fallback to whatever currency was passed in.
export const US_LISTING_EXCHANGES = new Set(['NASDAQ', 'NYSE', 'NYSEARCA', 'ARCA', 'BATS', 'IEX', 'AMEX', 'XNAS', 'XNYS']);
export const CA_LISTING_EXCHANGES = new Set(['TSX', 'NEO', 'TSXV', 'CSE', 'XTSE', 'XCNQ', 'CBOE CANADA']);

export function inferCanonicalCurrency({ exchange, country, ticker, identity, fallback }) {
  // 1. security_identity — most reliable, set at import time.
  if (identity === 'us') return 'USD';
  if (identity === 'cdr' || identity === 'tsx') return 'CAD';

  // 2. Listing exchange.
  if (exchange) {
    const e = String(exchange).toUpperCase();
    if (US_LISTING_EXCHANGES.has(e) || /NASDAQ|NYSE|ARCA|BATS|IEX|AMEX/.test(e)) return 'USD';
    if (CA_LISTING_EXCHANGES.has(e) || /TSX|NEO|TSXV|CSE/.test(e)) return 'CAD';
  }

  // 3. Issuer country (IBKR populates this reliably on POST.IssuerCountryCode).
  if (country) {
    const c = String(country).toUpperCase();
    if (c === 'US' || c === 'USA') return 'USD';
    if (c === 'CA' || c === 'CAN') return 'CAD';
  }

  // 4. Ticker suffix.
  if (ticker) {
    const t = String(ticker).toUpperCase().trim();
    if (/\.(TO|NE|NEO|TSX|V|CN)$/.test(t) || /:NEO$|:TSX$/.test(t)) return 'CAD';
    // 5. Bare ticker with no Canadian suffix → US default.
    if (/^[A-Z]{1,5}$/.test(t)) return 'USD';
  }

  // 6. Fallback.
  return fallback;
}

// Backwards-compatible shim for call sites that only have an exchange string.
// Prefer inferCanonicalCurrency() with full context.
export function correctedCurrencyForExchange(exchange, fallback) {
  return inferCanonicalCurrency({ exchange, fallback });
}

export function normalizeTransaction(row) {
  const type = row.transaction_type ?? row.type ?? 'Other';
  const exch = row.listing_exchange ?? row.listingExchange ?? '';
  const correctedCurrency = inferCanonicalCurrency({
    exchange: exch,
    country: row.country ?? row.issuerCountry ?? row.issuer_country_code ?? '',
    ticker: row.ticker ?? row.symbol ?? '',
    identity: row.security_identity ?? row.securityIdentity ?? '',
    fallback: row.currency ?? 'USD',
  });
  return {
    ...row,
    account_id: row.account_id ?? row.accountId,
    accountId: row.account_id ?? row.accountId,
    security_key: securityKey(row),
    securityKey: securityKey(row),
    display_ticker: displayTicker(row) || row.ticker,
    quote_symbol: row.quote_symbol ?? row.quoteSymbol ?? row.ticker,
    listing_exchange: exch,
    listing_currency: correctedCurrency,
    security_identity: row.security_identity ?? row.securityIdentity ?? '',
    identity_confidence: row.identity_confidence ?? row.identityConfidence ?? '',
    underlying_ticker: row.underlying_ticker ?? row.underlyingTicker ?? row.ticker,
    transaction_type: type,
    type: String(type).toLowerCase().replace(/\s+/g, '_'),
    qty: safeNumber(row.quantity),
    quantity: safeNumber(row.quantity),
    price: safeNumber(row.price),
    total: safeNumber(row.total_amount ?? row.total),
    total_amount: safeNumber(row.total_amount ?? row.total),
    fees: safeNumber(row.fees),
    currency: correctedCurrency,
    transfer_direction: row.transfer_direction ?? row.transferDirection ?? '',
    source_account_id: row.source_account_id ?? row.sourceAccount ?? '',
    destination_account_id: row.destination_account_id ?? row.destinationAccount ?? '',
    transfer_context: row.transfer_context ?? row.transferContext ?? {},
    transferContext: row.transfer_context ?? row.transferContext ?? {},
  };
}

export function normalizeRealized(row) {
  const qty = safeNumber(row.quantity ?? row.quantity_closed);
  const cost = safeNumber(row.total_cost_basis ?? row.cost_basis);
  const proceeds = safeNumber(row.total_sale_value ?? row.proceeds);
  const gl = safeNumber(row.realized_gain_loss_amount ?? proceeds - cost);
  const exch = row.listing_exchange ?? row.listingExchange ?? row.exchange ?? '';
  const correctedCurrency = inferCanonicalCurrency({
    exchange: exch,
    country: row.country ?? row.issuerCountry ?? row.issuer_country_code ?? '',
    ticker: row.ticker ?? row.symbol ?? '',
    identity: row.security_identity ?? row.securityIdentity ?? '',
    fallback: row.currency ?? 'USD',
  });
  return {
    ...row,
    account_id: row.account_id ?? row.accountId,
    accountId: row.account_id ?? row.accountId,
    ticker: displayTicker(row) || row.ticker,
    security_key: securityKey(row),
    securityKey: securityKey(row),
    display_ticker: displayTicker(row) || row.ticker,
    quote_symbol: row.quote_symbol ?? row.quoteSymbol ?? row.ticker,
    listing_exchange: exch,
    listing_currency: correctedCurrency,
    security_identity: row.security_identity ?? row.securityIdentity ?? '',
    identity_confidence: row.identity_confidence ?? row.identityConfidence ?? '',
    underlying_ticker: row.underlying_ticker ?? row.underlyingTicker ?? row.ticker,
    name: row.asset_name ?? row.name ?? row.ticker,
    asset_class: row.asset_class ?? row.assetClass ?? 'Stock',
    assetClass: row.asset_class ?? row.assetClass ?? 'Stock',
    sector: row.sector ?? 'Unknown',
    currency: correctedCurrency,
    quantity: qty,
    total_cost_basis: cost,
    total_sale_value: proceeds,
    realized_gain_loss_amount: gl,
    realizedGain: gl,
    realized_gain_loss_percent: safeNumber(row.realized_gain_loss_percent ?? safeDivide(gl, cost) * 100),
    position_status: row.position_status ?? 'Realized',
  };
}

// Detects whether a transaction is a real external cash deposit/withdrawal
// vs. an internal account-to-account transfer. If both source and destination
// are known internal account IDs the movement is classified as internal (null).
export function isExternalCashContribution(t, knownAccountIds) {
  const type = String(t.transaction_type ?? t.type ?? '').toLowerCase().replace(/\s+/g, '_');
  const hasTicker = Boolean(t.ticker);
  const source = t.source_account_id || t.transfer_context?.sourceAccount || '';
  const destination = t.destination_account_id || t.transfer_context?.destinationAccount || '';
  const internalTransfer = knownAccountIds.has(source) && knownAccountIds.has(destination);
  if (hasTicker || internalTransfer) return null;
  if (type === 'deposit' || type === 'transfer_in') return 'deposit';
  if (type === 'withdrawal' || type === 'transfer_out') return 'withdrawal';
  return null;
}

// Creates a single-point snapshot from current holdings + account cash balances.
// Used as a fallback when there is no historical price data to reconstruct a
// full time series.
export function buildSnapshotsFallback(holdings = [], accounts = []) {
  const currentValue = holdings.reduce((sum, h) => sum + safeNumber(h.market_value), 0)
    + accounts.reduce((sum, a) => sum + safeNumber(a.cash_balance), 0);
  return [{
    date: new Date().toISOString().slice(0, 10),
    value: Math.round(currentValue * 100) / 100,
    daily_return_amount: 0,
    daily_return_percent: 0,
    cumulative_return_percent: 0,
    deposits: 0,
    withdrawals: 0,
    net_contributions: 0,
    valuation_method: 'current_import_value',
  }];
}

// Sums external cash deposits and withdrawals from a transaction list.
// Internal account-to-account transfers (where both sides are known accounts)
// are excluded — only real external cash movements are counted.
export function calculateContributionTotals(transactions = [], accounts = []) {
  const knownAccountIds = new Set(accounts.flatMap(a => [a.id, a.account_name]).filter(Boolean));
  return transactions.reduce((totals, t) => {
    const kind = isExternalCashContribution(t, knownAccountIds);
    if (!kind) return totals;
    const amount = Math.abs(safeNumber(t.total_amount ?? t.total ?? t.netAmount ?? t.grossAmount));
    if (kind === 'deposit') totals.totalDeposited += amount;
    if (kind === 'withdrawal') totals.totalWithdrawn += amount;
    totals.byCurrency[t.currency || 'USD'] = totals.byCurrency[t.currency || 'USD'] || { deposited: 0, withdrawn: 0 };
    totals.byCurrency[t.currency || 'USD'][kind === 'deposit' ? 'deposited' : 'withdrawn'] += amount;
    totals.netContributions = totals.totalDeposited - totals.totalWithdrawn;
    return totals;
  }, { totalDeposited: 0, totalWithdrawn: 0, netContributions: 0, byCurrency: {} });
}

// Annotates holdings with transfer-context data: when a position_transfer,
// transfer_in, or transfer_out transaction matches a holding (same security,
// source account, quantity within 1% tolerance), the holding's account_id is
// repointed to the destination account and purchase lots are annotated with
// the transfer date and accounts involved.
export function applyTransferContextToHoldings(holdings = [], transactions = [], accounts = []) {
  const accountLookup = new Map(accounts.flatMap(a => [[a.id, a], [a.account_name, a]].filter(([key]) => key)));
  const activeTransfers = transactions
    .filter(t => ['position_transfer', 'transfer_in', 'transfer_out'].includes(t.type))
    .filter(t => t.ticker && safeNumber(t.quantity) > 0)
    .filter(t => t.destination_account_id || t.transfer_context?.destinationAccount);

  if (!activeTransfers.length) return holdings;

  return holdings.map(holding => {
    const match = activeTransfers.find(t => {
      const sameSecurity = securityKey(t) === securityKey(holding);
      const sameSource = !t.source_account_id || t.source_account_id === holding.account_id || t.transfer_context?.sourceAccount === holding.account_id;
      return sameSecurity && sameSource && Math.abs(safeNumber(t.quantity) - safeNumber(holding.quantity)) <= Math.max(0.01, safeNumber(holding.quantity) * 0.01);
    });
    if (!match) return holding;
    const destinationRaw = match.destination_account_id || match.transfer_context?.destinationAccount;
    const destination = accountLookup.get(destinationRaw);
    if (!destination?.id || destination.id === holding.account_id) return holding;
    return {
      ...holding,
      account_id: destination.id,
      accountId: destination.id,
      accountType: destination.account_type || holding.accountType,
      transfer_context: match.transfer_context,
      purchase_history: (holding.purchase_history || []).map(lot => ({
        ...lot,
        transferDate: match.date,
        sourceAccount: match.source_account_id || match.transfer_context?.sourceAccount || holding.account_id,
        destinationAccount: destination.id,
      })),
      purchaseHistory: (holding.purchase_history || []).map(lot => ({
        ...lot,
        transferDate: match.date,
        sourceAccount: match.source_account_id || match.transfer_context?.sourceAccount || holding.account_id,
        destinationAccount: destination.id,
      })),
    };
  });
}

export function withAliases(holding, accountMap = {}) {
  const qty = safeNumber(holding.quantity ?? holding.position);
  const avg = safeNumber(holding.average_price ?? holding.avgPrice);
  const price = safeNumber(holding.current_price ?? holding.lastPrice ?? holding.price ?? avg);
  const marketValue = safeNumber(holding.market_value ?? holding.marketValue ?? qty * price);
  const costBasis = safeNumber(holding.cost_basis ?? holding.costBasis ?? qty * avg);
  const unrealized = safeNumber(holding.unrealized_gain_loss_amount ?? holding.unrealizedAmt ?? marketValue - costBasis);
  const account = accountMap[holding.account_id ?? holding.accountId];
  // Defence-in-depth currency override for already-persisted rows. The
  // broker's row-level currency tag is often the account base currency
  // (CAD for the user's CAD-base IBKR account), not the security's actual
  // listing currency. We use every reliable signal we have to override.
  const exchHint = holding.listing_exchange ?? holding.listingExchange ?? holding.exchange ?? '';
  const rawCurrency = holding.listing_currency ?? holding.listingCurrency ?? holding.currency ?? account?.base_currency ?? 'USD';
  const correctedCurrency = inferCanonicalCurrency({
    exchange: exchHint,
    country: holding.country ?? holding.issuerCountry ?? holding.issuer_country_code ?? '',
    ticker: holding.ticker ?? holding.symbol ?? '',
    identity: holding.security_identity ?? holding.securityIdentity ?? '',
    fallback: rawCurrency,
  });
  return {
    ...holding,
    id: holding.id,
    account_id: holding.account_id ?? holding.accountId,
    accountId: holding.account_id ?? holding.accountId,
    ticker: displayTicker(holding) || holding.ticker,
    security_key: securityKey(holding),
    securityKey: securityKey(holding),
    display_ticker: displayTicker(holding) || holding.ticker,
    quote_symbol: holding.quote_symbol ?? holding.quoteSymbol ?? holding.ticker,
    listing_exchange: exchHint,
    // Force corrected currency on both the trade-currency field and the
    // listing-currency field so downstream `convert(..., holding.currency)`
    // and FX summary calls see the right unit.
    currency: correctedCurrency,
    listing_currency: correctedCurrency,
    security_identity: holding.security_identity ?? holding.securityIdentity ?? '',
    identity_confidence: holding.identity_confidence ?? holding.identityConfidence ?? '',
    underlying_ticker: holding.underlying_ticker ?? holding.underlyingTicker ?? holding.ticker,
    name: holding.asset_name ?? holding.name ?? holding.ticker,
    quantity: qty,
    position: qty,
    average_price: avg,
    avgPrice: avg,
    current_price: price,
    lastPrice: price,
    market_value: marketValue,
    marketValue,
    cost_basis: costBasis,
    costBasis,
    unrealized_gain_loss_amount: unrealized,
    unrealizedAmt: unrealized,
    unrealized_gain_loss_percent: safeNumber(holding.unrealized_gain_loss_percent ?? safeDivide(unrealized, costBasis) * 100),
    unrealizedPct: safeNumber(holding.unrealized_gain_loss_percent ?? safeDivide(unrealized, costBasis) * 100),
    realized_gain_loss_amount: safeNumber(holding.realized_gain_loss_amount ?? holding.realizedGain),
    realizedGain: safeNumber(holding.realized_gain_loss_amount ?? holding.realizedGain),
    daily_pnl_amount: safeNumber(holding.daily_pnl_amount ?? holding.dailyPnl),
    dailyPnl: safeNumber(holding.daily_pnl_amount ?? holding.dailyPnl),
    daily_pnl_percent: safeNumber(holding.daily_pnl_percent ?? holding.dailyPct),
    dailyPct: safeNumber(holding.daily_pnl_percent ?? holding.dailyPct),
    // NOTE: `currency` is intentionally set once above to `correctedCurrency`.
    // A duplicate `currency:` key here previously clobbered the corrected
    // listing currency with the raw broker tag, defeating inferCanonicalCurrency.
    asset_class: holding.asset_class ?? holding.assetClass ?? 'Stock',
    assetClass: holding.asset_class ?? holding.assetClass ?? 'Stock',
    sector: holding.sector ?? 'Unknown',
    industry: holding.industry ?? 'Unknown',
    country: holding.country ?? 'Unknown',
    exchange: holding.exchange ?? holding.listingExchange ?? '',
    purchase_history: Array.isArray(holding.purchase_history) ? holding.purchase_history : [],
    purchaseHistory: Array.isArray(holding.purchase_history) ? holding.purchase_history : [],
    sparkline: holding.sparkline ?? [],
  };
}
