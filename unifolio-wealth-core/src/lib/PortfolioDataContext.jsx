import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  accounts as sampleAccounts,
  holdings as sampleHoldings,
  institutions as sampleInstitutions,
  transactions as sampleTransactions,
  portfolioSnapshots as samplePortfolioSnapshots,
  accountTypes as sampleAccountTypes,
  calcPortfolioTotals as sampleCalcPortfolioTotals,
  calcAccountValue as sampleCalcAccountValue,
} from '@/lib/mockData';
import { rawRealizedPositions as sampleRealizedPositions } from '@/lib/realizedPositions';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { safeNumber, safeDivide } from '@/lib/safeNum';
import { IMPORT_PORTFOLIO_KEY } from '@/lib/importPersistence';
import { getSecurityCurrency } from '@/lib/securityCurrency';
import { fetchValidatedPrices, fetchHistoricalPricesForTickers, fetchManyProfiles, inferQuoteSymbol } from '@/lib/stockApi';
import { getLocallyDeletedAccountIds, isLocalDeleteAllPending } from '@/lib/dataDeletion';
import { displayTicker, securityKey } from '@/lib/securityIdentity';
import { buildHoldingsFromTransactions } from '@/lib/transactionEngine';
import { linkTransferTransactions } from '@/lib/transferLinker';

const PortfolioDataContext = createContext(null);

const ENGINE_FLAG_KEY = 'unifolio_use_transaction_engine';
function transactionEngineEnabled() {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(ENGINE_FLAG_KEY) : null;
    return v === null ? true : v === 'true';
  } catch { return true; }
}

// Merge transaction-engine recomputed values onto existing holdings rows.
// We trust the engine for cost_basis, avg_price, quantity, realized P/L,
// dividends — but keep broker metadata (sector, country, logos, IDs) and let
// downstream enrichment fill in the live current_price.
function mergeEngineRecomputation(holdings, transactions, { historicalPrices = {} } = {}) {
  if (!transactionEngineEnabled()) return holdings;
  if (!Array.isArray(transactions) || transactions.length === 0) return holdings;
  // Link cross-broker transfer chains so the engine can carry original cost
  // basis from the source-account BUY through to the destination's TX_TRANSFER_IN.
  const linkedTransactions = linkTransferTransactions(transactions);
  const engineRows = buildHoldingsFromTransactions({
    transactions: linkedTransactions,
    baseCurrency: 'USD',
    historicalPrices,
  });
  if (engineRows.length === 0) return holdings;
  // Index by (account_id, ticker_upper) — fall back to ticker-only when account
  // is missing on either side (rare).
  const byKey = new Map();
  engineRows.forEach((row) => {
    const tk = String(row.ticker || row.display_ticker || '').toUpperCase();
    if (!tk) return;
    byKey.set(`${row.account_id || ''}::${tk}`, row);
    byKey.set(`::${tk}`, row); // ticker-only fallback
  });
  return holdings.map((h) => {
    const tk = String(h.ticker || h.display_ticker || '').toUpperCase();
    const acct = h.account_id || h.accountId || '';
    const eng = byKey.get(`${acct}::${tk}`) || byKey.get(`::${tk}`);
    if (!eng) return h;

    // The broker statement is the source of truth for current quantity & cost
    // basis (its POST section is reconciled with the actual position). The
    // engine is the source of truth for *flow* (realized gains, dividends, lot
    // history). When the engine's reconstructed quantity disagrees with the
    // broker (most commonly because TRFR transfer-in rows are missing from the
    // statement window), we keep broker fields and just attach the engine lots
    // so the UI can show what we DO know plus surface the reconciliation gap.
    const brokerQty = safeNumber(h.quantity ?? h.position);
    const engineQty = safeNumber(eng.quantity);
    const reconciles = brokerQty > 0 && Math.abs(engineQty - brokerQty) < 0.0001;

    if (!reconciles && brokerQty > 0) {
      return {
        ...h,
        // Keep broker quantity + cost basis verbatim.
        realized_gain_loss_amount: eng.realized_gain_loss_amount,
        realizedAmt: eng.realized_gain_loss_amount,
        dividends_received: eng.dividends_native,
        dividends_native: eng.dividends_native,
        dividends_base: eng.dividends_base,
        interest_native: eng.interest_native,
        interest_base: eng.interest_base,
        total_return: eng.total_return,
        total_return_base: eng.total_return_base,
        total_return_pct: eng.total_return_pct,
        total_fees: eng.fees,
        _engine_lots: eng.lots,
        _engine_computed: true,
        _engine_quantity: engineQty,
        _engine_quantity_gap: brokerQty - engineQty,
      };
    }

    // When the engine reconstructs cost basis as 0 (e.g. transferred-in
    // shares with no source-broker price chain AND no historical-price
    // fallback hit), but the broker statement DID report a real cost basis
    // (IBKR's POST.CostBasisMoney for a transfer-in with a basis carryover),
    // keep the broker's number. Replacing $2,465 with $0 is always wrong.
    const brokerCost = safeNumber(h.cost_basis ?? h.costBasis);
    const engineCost = safeNumber(eng.cost_basis);
    const useBrokerCost = engineCost <= 0 && brokerCost > 0;
    const finalCost = useBrokerCost ? brokerCost : engineCost;
    const finalAvg = useBrokerCost
      ? safeNumber(h.average_price ?? h.avgPrice ?? (eng.quantity > 0 ? brokerCost / eng.quantity : 0))
      : eng.avg_price;
    const finalAvgClean = useBrokerCost ? finalAvg : eng.avg_price_clean;

    return {
      ...h,
      quantity: eng.quantity,
      cost_basis: finalCost,
      costBasis: finalCost,
      average_price: finalAvg,
      avg_price: finalAvg,
      avgPrice: finalAvg,
      avg_price_clean: finalAvgClean,
      realized_gain_loss_amount: eng.realized_gain_loss_amount,
      realizedAmt: eng.realized_gain_loss_amount,
      dividends_received: eng.dividends_native,
      dividends_native: eng.dividends_native,
      dividends_base: eng.dividends_base,
      // Interest income from money-market funds / T-bills (engine emits
      // these as of the TX_INTEREST handler in commit 313809f).
      interest_native: eng.interest_native,
      interest_base: eng.interest_base,
      // Total return = unrealized + realized + dividends + interest, in
      // the security's native currency and in the user's base. These
      // are emitted by transactionEngine but were never being read into
      // the holding object — they're what the Holdings table needs to
      // render a "Total Return" column or a per-row total-return %.
      total_return: eng.total_return,
      total_return_base: eng.total_return_base,
      total_return_pct: eng.total_return_pct,
      total_fees: eng.fees,
      _engine_lots: eng.lots,
      _engine_computed: true,
      _broker_cost_preserved: useBrokerCost ? true : false,
    };
  });
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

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
const US_LISTING_EXCHANGES = new Set(['NASDAQ', 'NYSE', 'NYSEARCA', 'ARCA', 'BATS', 'IEX', 'AMEX', 'XNAS', 'XNYS']);
const CA_LISTING_EXCHANGES = new Set(['TSX', 'NEO', 'TSXV', 'CSE', 'XTSE', 'XCNQ', 'CBOE CANADA']);

function inferCanonicalCurrency({ exchange, country, ticker, identity, fallback }) {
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

function correctedCurrencyForExchange(exchange, fallback) {
  // Backwards-compatible shim for the few call sites that only have an
  // exchange string. Prefer inferCanonicalCurrency() with full context.
  return inferCanonicalCurrency({ exchange, fallback });
}

function withAliases(holding, accountMap = {}) {
  const qty = safeNumber(holding.quantity ?? holding.position);
  const avg = safeNumber(holding.average_price ?? holding.avgPrice);
  const price = safeNumber(holding.current_price ?? holding.lastPrice ?? holding.price ?? avg);
  const marketValue = safeNumber(holding.market_value ?? holding.marketValue ?? qty * price);
  const costBasis = safeNumber(holding.cost_basis ?? holding.costBasis ?? qty * avg);
  const unrealized = safeNumber(holding.unrealized_gain_loss_amount ?? holding.unrealizedAmt ?? marketValue - costBasis);
  const account = accountMap[holding.account_id ?? holding.accountId];
  const exchHint = holding.listing_exchange ?? holding.listingExchange ?? holding.exchange ?? '';
  // CHOKE POINT for currency correctness. `holding.currency` from legacy
  // imports is unreliable — csvParser fallbacks polluted it with
  // `account.currency`, so a USD stock in a CAD account ends up tagged CAD.
  // The ticker is the authoritative signal; override both fields here so
  // every downstream consumer (totals, %-of-NAV, stacked children, realized
  // rows, tax engine, exports) sees the right unit.
  //
  // EXCEPTION: when the user has explicitly confirmed the security identity
  // via the "Edit security" inline editor (identity_confidence='confirmed'),
  // we trust their saved currency. Otherwise the editor "doesn't actually
  // change anything" — they pick CAD, we save it to Supabase, then on the
  // next reload this override silently flips it back to whatever
  // getSecurityCurrency returns for the ticker.
  const isConfirmed = (holding.identity_confidence ?? holding.identityConfidence) === 'confirmed';
  const nativeCurrency = isConfirmed
    ? (holding.listing_currency || holding.currency || getSecurityCurrency(holding))
    : getSecurityCurrency(holding);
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
    currency: nativeCurrency,
    listing_currency: nativeCurrency,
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

function normalizeTransaction(row) {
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
    // csvParser writes netAmount / proceeds / costBasis / grossAmount instead
    // of total_amount. Without this fallback, every CSV-imported transaction
    // ends up with total_amount=0, which makes transactionEngine compute
    // lotPrice=0 (buys) and proceedsPerShare=0 (sells) — every closed lot
    // looks like a 100% loss.
    total: safeNumber(row.total_amount ?? row.total ?? row.netAmount ?? row.proceeds ?? row.costBasis ?? row.grossAmount),
    total_amount: safeNumber(row.total_amount ?? row.total ?? row.netAmount ?? row.proceeds ?? row.costBasis ?? row.grossAmount),
    fees: safeNumber(row.fees),
    currency: correctedCurrency,
    transfer_direction: row.transfer_direction ?? row.transferDirection ?? '',
    source_account_id: row.source_account_id ?? row.sourceAccount ?? '',
    destination_account_id: row.destination_account_id ?? row.destinationAccount ?? '',
    transfer_context: row.transfer_context ?? row.transferContext ?? {},
    transferContext: row.transfer_context ?? row.transferContext ?? {},
  };
}

function normalizeRealized(row) {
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

// "We know what you have right now and nothing else" fallback. Returns a
// flat-line series across the lookback window so the chart renders as a
// horizontal line at the current value, not a single floating dot. Returns
// an empty array if there's literally nothing to chart (no cash, no
// holdings) — the consumer will then show its empty state instead.
function buildSnapshotsFallback(holdings, accounts, days = 90) {
  const currentValue = (holdings || []).reduce((sum, h) => sum + safeNumber(h.market_value), 0)
    + (accounts || []).reduce((sum, a) => sum + safeNumber(a.cash_balance), 0);
  if (currentValue <= 0) return [];
  const rounded = Math.round(currentValue * 100) / 100;
  const today = new Date();
  const snaps = [];
  for (let i = days; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    snaps.push({
      date: d.toISOString().slice(0, 10),
      value: rounded,
      daily_return_amount: 0,
      daily_return_percent: 0,
      cumulative_return_percent: 0,
      deposits: 0,
      withdrawals: 0,
      net_contributions: 0,
      valuation_method: 'current_import_value',
    });
  }
  return snaps;
}

// Reconstruct a historical portfolio-value series from current holdings + a
// historical-price fetch, when we don't have a transaction history to walk.
// Assumes the user held the *current* quantities for the entire lookback —
// inaccurate for active traders (who will have transactions and won't hit
// this path) but the right answer for Plaid users on first connect, manual
// CSV imports without trade history, etc. Without it, those users see a
// chart with one floating dot instead of a line.
async function buildSnapshotsFromCurrentHoldings(holdings, accounts, days = 365) {
  const activeHoldings = (holdings || []).filter(h => h.ticker && safeNumber(h.quantity) > 0);
  if (activeHoldings.length === 0) return buildSnapshotsFallback(holdings, accounts);

  const today = new Date();
  const fromDate = new Date(today);
  fromDate.setDate(today.getDate() - days);
  const fromDateStr = fromDate.toISOString().slice(0, 10);

  const tickers = [...new Set(activeHoldings.map(h => h.quote_symbol || h.ticker).filter(Boolean))];

  let priceHistory = {};
  try {
    priceHistory = await fetchHistoricalPricesForTickers(tickers, fromDateStr);
  } catch (err) {
    console.warn('[PortfolioData] Holdings-backfilled reconstruction price fetch failed:', err?.message || err);
    return buildSnapshotsFallback(holdings, accounts);
  }
  const hasAnyPrices = priceHistory && Object.values(priceHistory).some(byDate => byDate && Object.keys(byDate).length > 0);
  if (!hasAnyPrices) return buildSnapshotsFallback(holdings, accounts);

  // Cash is assumed constant across the lookback — without deposit /
  // withdrawal transactions we can't model it any better. The error is
  // bounded; cash is a small fraction of most portfolios.
  const cashConstant = (accounts || []).reduce((sum, a) => sum + safeNumber(a.cash_balance), 0);

  // Seed last-known-price from the current quote so any days the historical
  // fetch doesn't cover (common near today — fetches usually lag a day or
  // two) still get a price.
  const lastKnownPrice = {};
  activeHoldings.forEach(h => {
    const key = h.quote_symbol || h.ticker;
    if (key && safeNumber(h.current_price) > 0) lastKnownPrice[key] = safeNumber(h.current_price);
  });

  const snapshots = [];
  const cursor = new Date(fromDate);
  const end = new Date(today);
  while (cursor <= end) {
    const date = cursor.toISOString().slice(0, 10);
    tickers.forEach(ticker => {
      const p = priceHistory[ticker]?.[date];
      if (p) lastKnownPrice[ticker] = p;
    });
    let holdingsValue = 0;
    activeHoldings.forEach(h => {
      const key = h.quote_symbol || h.ticker;
      const qty = safeNumber(h.quantity);
      const price = lastKnownPrice[key];
      if (price && qty > 0) holdingsValue += qty * price;
    });
    snapshots.push({
      date,
      value: Math.round((cashConstant + holdingsValue) * 100) / 100,
      daily_return_amount: 0,
      daily_return_percent: 0,
      cumulative_return_percent: 0,
      deposits: 0,
      withdrawals: 0,
      net_contributions: 0,
      valuation_method: 'holdings_backfilled',
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  if (!snapshots.some(s => s.value > 0)) return buildSnapshotsFallback(holdings, accounts);
  return snapshots;
}

async function buildHistoricalSnapshots(holdings, accounts, transactions) {
  const today = new Date().toISOString().slice(0, 10);
  const sorted = [...transactions]
    .filter(t => t.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  if (sorted.length === 0) return buildSnapshotsFromCurrentHoldings(holdings, accounts);

  const firstDate = String(sorted[0].date).slice(0, 10);

  // All tickers that appear in trades or current active holdings
  const tradeTickers = [...new Set([
    ...sorted
      .filter(t => t.ticker)
      .map(t => t.quote_symbol || t.ticker),
    ...holdings.filter(h => h.ticker && safeNumber(h.quantity) > 0).map(h => h.quote_symbol || h.ticker),
  ].filter(Boolean))];

  // Fetch historical closing prices per ticker
  let priceHistory = {};
  if (tradeTickers.length > 0) {
    try {
      priceHistory = await fetchHistoricalPricesForTickers(tradeTickers, firstDate);
    } catch (err) {
      console.warn('[PortfolioData] Historical price fetch failed:', err?.message || err);
    }
  }

  // Seed last-known prices from current holdings so gaps near today are filled
  const lastKnownPrice = {};
  holdings.forEach(h => {
    const priceKey = h.quote_symbol || h.ticker;
    if (priceKey && safeNumber(h.current_price) > 0) {
      lastKnownPrice[priceKey] = safeNumber(h.current_price);
    }
  });

  // Walk every calendar day from firstDate → today
  const snapshots = [];
  const holdingsMap = {}; // ticker → shares held
  let cash = 0;
  let txIdx = 0;

  const cursor = new Date(firstDate);
  const end = new Date(today);

  while (cursor <= end) {
    const date = cursor.toISOString().slice(0, 10);
    let dayDeposits = 0;
    let dayWithdrawals = 0;

    // Apply all transactions on or before this date
    while (txIdx < sorted.length && String(sorted[txIdx].date).slice(0, 10) <= date) {
      const t = sorted[txIdx];
      const rawType = String(t.transaction_type ?? t.type ?? '').toLowerCase().trim();
      const ticker = t.quote_symbol || t.ticker;
      const qty = safeNumber(t.quantity ?? t.qty);
      const amount = Math.abs(safeNumber(t.total_amount ?? t.total));

      if (rawType === 'buy') {
        if (ticker) holdingsMap[ticker] = (holdingsMap[ticker] || 0) + qty;
        cash -= amount;
      } else if (rawType === 'sell') {
        if (ticker) holdingsMap[ticker] = Math.max(0, (holdingsMap[ticker] || 0) - qty);
        cash += amount;
      } else if (rawType === 'deposit') {
        cash += amount;
        dayDeposits += amount;
      } else if (rawType === 'withdrawal') {
        cash -= amount;
        dayWithdrawals += amount;
      } else if (rawType === 'dividend' || rawType === 'interest') {
        cash += amount;
      } else if (rawType === 'fee') {
        cash -= amount;
      } else if (rawType === 'transfer in' || rawType === 'transfer_in') {
        if (ticker && qty > 0) {
          holdingsMap[ticker] = (holdingsMap[ticker] || 0) + qty;
        } else {
          cash += amount;
          dayDeposits += amount;
        }
      } else if (rawType === 'transfer out' || rawType === 'transfer_out') {
        if (ticker && qty > 0) {
          holdingsMap[ticker] = Math.max(0, (holdingsMap[ticker] || 0) - qty);
        } else {
          cash -= amount;
          dayWithdrawals += amount;
        }
      }
      // position transfer, currency conversion, stock split, other → no portfolio value impact
      txIdx++;
    }

    // Forward-fill prices from historical data for this date
    tradeTickers.forEach(ticker => {
      const p = priceHistory[ticker]?.[date];
      if (p) lastKnownPrice[ticker] = p;
    });

    // Compute portfolio value: holdings at last known prices + cash
    let holdingsValue = 0;
    Object.entries(holdingsMap).forEach(([ticker, qty]) => {
      if (qty > 0 && lastKnownPrice[ticker]) {
        holdingsValue += qty * lastKnownPrice[ticker];
      }
    });

    const value = Math.round((Math.max(0, cash) + holdingsValue) * 100) / 100;

    snapshots.push({
      date,
      value,
      daily_return_amount: 0,
      daily_return_percent: 0,
      cumulative_return_percent: 0,
      deposits: Math.round(dayDeposits * 100) / 100,
      withdrawals: Math.round(dayWithdrawals * 100) / 100,
      net_contributions: Math.round((dayDeposits - dayWithdrawals) * 100) / 100,
      valuation_method: 'reconstructed',
    });

    cursor.setDate(cursor.getDate() + 1);
  }

  // If reconstruction produced all-zero values (e.g. no price history at
  // all for the tx tickers), try the current-holdings backfill path —
  // it doesn't depend on transaction tickers and often succeeds when the
  // transaction-driven pass produces nothing useful.
  if (!snapshots.some(s => s.value > 0)) return buildSnapshotsFromCurrentHoldings(holdings, accounts);

  return snapshots;
}

async function enrichHoldingsWithMarketData(holdings) {
  // Always recompute quote_symbol via inferQuoteSymbol — stored values
  // can be wrong ("META CDR", "VFV") from older parser versions and
  // would silently 404 against Yahoo, leaving the broker price (= the
  // user's average cost) sitting as a fake "live" current_price.
  // inferQuoteSymbol now strips " CDR" / exchange suffixes and re-applies
  // the right one based on identity + currency.
  const holdingsWithFreshSymbol = holdings.map(h => ({
    ...h,
    quote_symbol: inferQuoteSymbol(h),
  }));
  holdings = holdingsWithFreshSymbol;
  const activeTickers = [...new Set(holdings
    .filter(h => safeNumber(h.quantity) > 0)
    .map(h => h.quote_symbol || h.ticker)
    .filter(Boolean))];

  if (activeTickers.length === 0) return holdings;

  // Profile lookups use the underlying US ticker (LLY, not LLY.NE) so a CDR
  // and the underlying share resolve to the same Finnhub profile. Cached 30
  // days, so this is essentially free after the first import.
  const profileTickers = [...new Set(holdings
    .filter(h => safeNumber(h.quantity) > 0)
    .map(h => h.underlying_ticker || h.ticker)
    .filter(Boolean))];

  let quotes = {};
  let profiles = {};
  try {
    [quotes, profiles] = await Promise.all([
      withTimeout(fetchValidatedPrices(activeTickers, holdings), 9000, 'Quote enrichment'),
      withTimeout(fetchManyProfiles(profileTickers), 9000, 'Profile enrichment').catch(err => {
        console.warn('[PortfolioData] Profile enrichment unavailable:', err?.message || err);
        return {};
      }),
    ]);
  } catch (error) {
    console.warn('[PortfolioData] Quote enrichment unavailable:', error?.message || error);
  }

  // Helper: only apply profile fields when the broker didn't supply real data.
  // IBKR provides sector/country in the SECU section; we shouldn't overwrite it.
  const isMissing = (v) => !v || v === 'Unknown' || v === '';

  return holdings.map(holding => {
    const quoteKey = holding.quote_symbol || holding.ticker;
    const quote = quotes[quoteKey];
    const qty = safeNumber(holding.quantity);
    const brokerPrice = safeNumber(holding.current_price ?? holding.lastPrice ?? holding.price);
    const validatedPrice = safeNumber(quote?.current_price, null);
    const currentPrice = validatedPrice ?? brokerPrice;
    const avgPrice = safeNumber(holding.average_price ?? holding.avgPrice ?? currentPrice);
    const costBasis = safeNumber(holding.cost_basis ?? holding.costBasis ?? qty * avgPrice);
    const marketValue = safeNumber(qty * currentPrice, safeNumber(holding.market_value ?? holding.marketValue));
    const previousClose = safeNumber(quote?.previous_close, brokerPrice || currentPrice);
    const unrealized = marketValue - costBasis;
    const dailyPnl = quote?.previous_close ? (currentPrice - previousClose) * qty : safeNumber(holding.daily_pnl_amount ?? holding.dailyPnl);
    const priceSource = quote?.price_source || (brokerPrice ? 'broker' : 'unavailable');
    const valuationStatus = quote?.valuation_status || (brokerPrice ? 'broker_fallback' : 'unavailable');

    const profile = profiles[String(holding.underlying_ticker || holding.ticker || '').toUpperCase()];
    const enrichedSector = isMissing(holding.sector) && profile?.finnhubIndustry ? profile.finnhubIndustry : holding.sector;
    const enrichedIndustry = isMissing(holding.industry) && profile?.finnhubIndustry ? profile.finnhubIndustry : holding.industry;
    const enrichedCountry = isMissing(holding.country) && profile?.country ? profile.country : holding.country;
    const enrichedLogo = holding.logo || profile?.logo || null;
    const enrichedMarketCap = holding.market_cap ?? profile?.marketCapitalization ?? null;
    const enrichedExchange = holding.exchange || profile?.exchange || holding.listing_exchange || '';

    return {
      ...holding,
      current_price: currentPrice,
      lastPrice: currentPrice,
      market_value: marketValue,
      marketValue,
      cost_basis: costBasis,
      costBasis,
      unrealized_gain_loss_amount: unrealized,
      unrealizedAmt: unrealized,
      unrealized_gain_loss_percent: safeDivide(unrealized, costBasis) * 100,
      unrealizedPct: safeDivide(unrealized, costBasis) * 100,
      daily_pnl_amount: dailyPnl,
      dailyPnl,
      daily_pnl_percent: safeDivide(dailyPnl, costBasis) * 100,
      dailyPct: safeDivide(dailyPnl, costBasis) * 100,
      price_source: priceSource,
      valuation_status: valuationStatus,
      quote_rejected: quote?.rejected_quote || null,
      sector: enrichedSector,
      industry: enrichedIndustry,
      country: enrichedCountry,
      exchange: enrichedExchange,
      logo: enrichedLogo,
      market_cap: enrichedMarketCap,
    };
  });
}

function isExternalCashContribution(t, knownAccountIds) {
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

function calculateContributionTotals(transactions = [], accounts = []) {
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

function applyTransferContextToHoldings(holdings = [], transactions = [], accounts = []) {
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

function sampleBundle() {
  return {
    source: 'sample',
    isSample: true,
    isImported: false,
    hasImportedPortfolio: false,
    isEmptyPortfolio: false,
    accounts: sampleAccounts,
    holdings: sampleHoldings,
    institutions: sampleInstitutions,
    transactions: sampleTransactions.map(normalizeTransaction),
    realizedPositions: sampleRealizedPositions,
    portfolioSnapshots: samplePortfolioSnapshots,
    accountTypes: sampleAccountTypes,
  };
}

function emptyBundle() {
  return {
    source: 'empty',
    isSample: false,
    isImported: false,
    hasImportedPortfolio: false,
    isEmptyPortfolio: true,
    accounts: [],
    holdings: [],
    institutions: [],
    transactions: [],
    realizedPositions: [],
    portfolioSnapshots: [],
    accountTypes: [],
  };
}

async function loadLocalImportedBundle() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(IMPORT_PORTFOLIO_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    const locallyDeleted = new Set(getLocallyDeletedAccountIds());
    const keepAccount = row => !locallyDeleted.has(row.account_id ?? row.accountId ?? row.id);
    const accounts = (Array.isArray(stored.accounts) ? stored.accounts : []).filter(keepAccount);
    const holdingsRaw = (Array.isArray(stored.holdings) ? stored.holdings : []).filter(keepAccount);
    if (accounts.length === 0 && holdingsRaw.length === 0) return null;

    const accountMap = Object.fromEntries(accounts.map(a => [a.id, a]));
    const transactions = (stored.transactions || []).filter(keepAccount).map(normalizeTransaction);
    const transferAdjusted = applyTransferContextToHoldings(holdingsRaw.map(h => withAliases(h, accountMap)), transactions, accounts);
    const holdings = mergeEngineRecomputation(transferAdjusted, transactions);
    const realizedPositions = (stored.realizedPositions || []).filter(keepAccount).map(normalizeRealized);
    const accountTypes = [...new Set(accounts.map(a => a.account_type).filter(Boolean))];

    return {
      source: 'local-import',
      isSample: false,
      isImported: true,
      hasImportedPortfolio: true,
      isEmptyPortfolio: false,
      accounts,
      holdings,
      institutions: Array.isArray(stored.institutions) ? stored.institutions : [],
      transactions,
      realizedPositions,
      // Prefer real historical reconstruction (transactions walked
      // against Yahoo closes) over the flat-line fallback whenever we
      // have transactions to walk. The fallback only kicks in for
      // pure holdings-snapshot imports with no transaction history.
      portfolioSnapshots: transactions.length > 0
        ? await buildHistoricalSnapshots(holdings, accounts, transactions)
        : buildSnapshotsFallback(holdings, accounts),
      accountTypes: accountTypes.length ? accountTypes : sampleAccountTypes,
    };
  } catch (error) {
    console.warn('[PortfolioData] Could not load local imported portfolio:', error?.message || error);
    return null;
  }
}

// Find transfer-in transactions whose price would resolve to 0 (no linked
// source price, no broker totalCash). For those tickers we fetch historical
// closes back to the earliest needing-backfill transfer date so the engine
// can use the market price on that date as the cost basis.
function transfersNeedingHistoricalBackfill(transactions) {
  if (!Array.isArray(transactions)) return { tickers: [], earliestDate: null };
  const TRANSFER_TYPES = new Set(['transfer_in', 'transferin', 'position_transfer_in', 'ipd', 'aton']);
  const needs = transactions.filter(tx => {
    if (!tx) return false;
    const type = String(tx.transaction_type || tx.type || '').toLowerCase().replace(/[\s-]+/g, '_');
    if (!TRANSFER_TYPES.has(type)) return false;
    const linkedPrice = safeNumber(tx._linkedSource?.price);
    const cash = Math.abs(safeNumber(tx.total_cash ?? tx.totalCash ?? 0));
    const qty = Math.abs(safeNumber(tx.quantity ?? tx.qty ?? 0));
    const cashImpliedPrice = qty > 0 ? cash / qty : 0;
    return linkedPrice <= 0 && cashImpliedPrice <= 0;
  });
  if (needs.length === 0) return { tickers: [], earliestDate: null };
  const tickers = [...new Set(needs.map(tx => String(tx.quote_symbol || tx.ticker || '').toUpperCase()).filter(Boolean))];
  const dates = needs.map(tx => String(tx.date || tx.transaction_date || '').slice(0, 10)).filter(Boolean).sort();
  return { tickers, earliestDate: dates[0] || null };
}

async function mergeEngineWithHistoricalBackfill(holdings, transactions) {
  if (!transactionEngineEnabled()) return mergeEngineRecomputation(holdings, transactions);
  const { tickers, earliestDate } = transfersNeedingHistoricalBackfill(transactions);
  if (tickers.length === 0 || !earliestDate) {
    return mergeEngineRecomputation(holdings, transactions);
  }
  let historicalPrices = {};
  try {
    historicalPrices = await fetchHistoricalPricesForTickers(tickers, earliestDate);
  } catch (err) {
    console.warn('[PortfolioData] Historical-price backfill for transfer-in cost basis failed:', err?.message || err);
  }
  return mergeEngineRecomputation(holdings, transactions, { historicalPrices });
}

async function enrichImportedBundle(bundle) {
  if (!bundle?.hasImportedPortfolio) return bundle;
  const engineMerged = await mergeEngineWithHistoricalBackfill(bundle.holdings || [], bundle.transactions || []);
  const holdings = await enrichHoldingsWithMarketData(engineMerged);
  return {
    ...bundle,
    holdings,
    portfolioSnapshots: await buildHistoricalSnapshots(holdings, bundle.accounts || [], bundle.transactions || []),
  };
}

export function PortfolioDataProvider({ children }) {
  const { isAuthenticated, isDemoMode, isLoadingAuth, user } = useAuth();
  const [bundle, setBundle] = useState(emptyBundle);
  const [isLoadingPortfolio, setIsLoadingPortfolio] = useState(false);
  // `loadError` lets consuming pages distinguish "no portfolio yet" from
  // "Supabase load failed" and offer a retry — see D5 in the audit notes.
  const [loadError, setLoadError] = useState(null);

  const refreshPortfolioData = useCallback(async () => {
    // Don't flicker sample data while auth is still resolving — caused the
    // dashboard to render with 4 sample dots until a tab switch forced a
    // remount once real data arrived.
    if (isLoadingAuth) return;

    if (!isAuthenticated || isDemoMode || !user?.id) {
      setBundle(sampleBundle());
      return;
    }

    if (isLocalDeleteAllPending(user.id)) {
      setBundle(emptyBundle());
      return;
    }

    const localImportedBundle = await loadLocalImportedBundle();
    setIsLoadingPortfolio(true);
    setLoadError(null);
    // Only swap to the local-imported bundle if we actually have one. Previously
    // we stomped to emptyBundle() on every refresh, which produced a visible
    // empty-state flash on first sign-in (chart with disconnected dots, blank
    // holdings page) until the Supabase queries completed — or, if RLS-filtered
    // them to zero rows due to the session race below, persisted indefinitely.
    if (localImportedBundle) setBundle(localImportedBundle);

    // Force supabase-js to materialize the session before we hit RLS-guarded
    // tables. Without this, queries fired off the React-state propagation of
    // SIGNED_IN (via user?.id changing in useAuth) can go out before the
    // postgrest client has the JWT attached — RLS silently filters them to
    // zero rows, which looks identical to "no data." The onAuthStateChange
    // subscription below will retrigger this function when the session lands.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      setIsLoadingPortfolio(false);
      return;
    }

    try {
      const [institutionsRes, accountsRes, holdingsRes, transactionsRes, realizedRes] = await withTimeout(
        Promise.all([
          supabase.from('institutions').select('*').eq('user_id', user.id),
          supabase.from('accounts').select('*').eq('user_id', user.id),
          supabase.from('holdings').select('*').eq('user_id', user.id),
          supabase.from('transactions').select('*').eq('user_id', user.id),
          supabase.from('realized_positions').select('*').eq('user_id', user.id),
        ]),
        9000,
        'Portfolio data load',
      );

      const hardError = [institutionsRes, accountsRes, holdingsRes, transactionsRes]
        .find(res => res.error);
      if (hardError) throw hardError.error;

      const locallyDeleted = new Set(getLocallyDeletedAccountIds());
      const keepAccount = row => !locallyDeleted.has(row.account_id ?? row.accountId ?? row.id);
      const accounts = (Array.isArray(accountsRes.data) ? accountsRes.data : []).filter(keepAccount);
      const holdingsRaw = (Array.isArray(holdingsRes.data) ? holdingsRes.data : []).filter(keepAccount);
      if (accounts.length === 0 && holdingsRaw.length === 0) {
        setBundle(localImportedBundle ? await enrichImportedBundle(localImportedBundle) : emptyBundle());
        return;
      }

      const accountMap = Object.fromEntries(accounts.map(a => [a.id, a]));
      const transactions = (transactionsRes.data || []).filter(keepAccount).map(normalizeTransaction);
      const transferAdjusted = applyTransferContextToHoldings(holdingsRaw.map(h => withAliases(h, accountMap)), transactions, accounts);
      const engineMerged = await mergeEngineWithHistoricalBackfill(transferAdjusted, transactions);
      const holdings = await enrichHoldingsWithMarketData(engineMerged);
      const realizedPositions = realizedRes.error ? [] : (realizedRes.data || []).filter(keepAccount).map(normalizeRealized);
      const accountTypes = [...new Set(accounts.map(a => a.account_type).filter(Boolean))];

      // Drop institutions that no longer have any (non-tombstoned) accounts.
      // Keeps the Accounts/Institutions pages clean immediately after a delete,
      // even if the server-side institution row is still being pruned.
      const referencedInstitutionIds = new Set(
        accounts.map(a => a.institution_id ?? a.institutionId).filter(Boolean),
      );
      const filteredInstitutions = (institutionsRes.data || []).filter(
        inst => referencedInstitutionIds.has(inst.id),
      );

      setBundle({
        source: 'supabase',
        isSample: false,
        isImported: true,
        hasImportedPortfolio: true,
        isEmptyPortfolio: false,
        accounts,
        holdings,
        institutions: filteredInstitutions,
        transactions,
        realizedPositions,
        portfolioSnapshots: await buildHistoricalSnapshots(holdings, accounts, transactions),
        accountTypes: accountTypes.length ? accountTypes : sampleAccountTypes,
      });
    } catch (error) {
      // Surface the failure instead of silently rendering as "empty portfolio".
      // Pages can read `loadError` to show a retry banner; calling
      // `refreshPortfolioData()` runs the same path again.
      console.warn('[PortfolioData] Falling back after data load issue:', error?.message || error);
      setLoadError(error?.message || 'Failed to load portfolio data — check your connection and try again.');
      setBundle(localImportedBundle ? await enrichImportedBundle(localImportedBundle) : emptyBundle());
    } finally {
      setIsLoadingPortfolio(false);
    }
  }, [isAuthenticated, isDemoMode, isLoadingAuth, user?.id]);

  useEffect(() => {
    refreshPortfolioData();
  }, [refreshPortfolioData]);

  // Canonical "supabase session is fully ready" signal. The React-state path
  // (useAuth → user?.id changing → useCallback recompute → useEffect above)
  // occasionally fires before supabase-js's postgrest client has the JWT,
  // making first-sign-in queries return zero rows. Listening to the SDK's own
  // auth event closes that gap; getSession() inside refreshPortfolioData
  // makes the double-fire idempotent on the happy path.
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        refreshPortfolioData();
      }
    });
    return () => subscription.unsubscribe();
  }, [refreshPortfolioData]);

  useEffect(() => {
    const handler = () => refreshPortfolioData();
    window.addEventListener('unifolio:portfolio-imported', handler);
    return () => window.removeEventListener('unifolio:portfolio-imported', handler);
  }, [refreshPortfolioData]);

  const helpers = useMemo(() => {
    const getAccount = (accountId) => bundle.accounts.find(a => a.id === accountId) ?? null;
    const getInstitution = (institutionId) => bundle.institutions.find(i => i.id === institutionId) ?? null;
    const getInstitutionForAccount = (accountId) => {
      const acc = getAccount(accountId);
      return acc ? getInstitution(acc.institution_id ?? acc.institutionId) : null;
    };
    const calcAccountValue = (accountId) => {
      const acc = getAccount(accountId);
      if (!acc) return 0;
      const holdingsValue = bundle.holdings
        .filter(h => (h.account_id ?? h.accountId) === accountId && h.quantity > 0)
        .reduce((sum, h) => sum + safeNumber(h.market_value), 0);
      return holdingsValue + safeNumber(acc.cash_balance);
    };
    const calcPortfolioTotals = () => {
      const holdingsValue = bundle.holdings.filter(h => h.quantity > 0).reduce((sum, h) => sum + safeNumber(h.market_value), 0);
      const cashTotal = bundle.accounts.reduce((sum, a) => sum + safeNumber(a.cash_balance), 0);
      const totalValue = holdingsValue + cashTotal;
      const totalCostBasis = bundle.holdings.reduce((sum, h) => sum + safeNumber(h.cost_basis), 0);
      const totalUnrealizedGain = bundle.holdings.reduce((sum, h) => sum + safeNumber(h.unrealized_gain_loss_amount), 0);
      const totalRealizedGain = bundle.holdings.reduce((sum, h) => sum + safeNumber(h.realized_gain_loss_amount), 0);
      return {
        total_value: totalValue,
        totalValue,
        holdings_value: holdingsValue,
        holdingsValue,
        cash_total: cashTotal,
        cashTotal,
        total_cost_basis: totalCostBasis,
        totalCostBasis,
        total_unrealized_gain: totalUnrealizedGain,
        totalUnrealizedGain,
        total_realized_gain: totalRealizedGain,
        totalRealizedGain,
        holding_count: bundle.holdings.filter(h => h.quantity > 0).length,
        holdingCount: bundle.holdings.filter(h => h.quantity > 0).length,
        account_count: bundle.accounts.length,
        accountCount: bundle.accounts.length,
      };
    };
    const calcContributionTotals = () => calculateContributionTotals(bundle.transactions, bundle.accounts);
    return { getAccount, getInstitution, getInstitutionForAccount, calcAccountValue, calcPortfolioTotals, calcContributionTotals };
  }, [bundle]);

  const updateTransferTransaction = useCallback(async (transactionId, updates) => {
    if (!transactionId) throw new Error('Missing transaction id.');
    const now = new Date().toISOString();
    const patch = {
      source_account_id: updates.source_account_id ?? updates.sourceAccount ?? '',
      destination_account_id: updates.destination_account_id ?? updates.destinationAccount ?? '',
      transfer_context: updates.transfer_context ?? updates.transferContext ?? {},
      notes: updates.notes ?? '',
      transfer_edited_at: now,
    };

    if (typeof window !== 'undefined') {
      try {
        const stored = JSON.parse(localStorage.getItem(IMPORT_PORTFOLIO_KEY) || 'null');
        if (stored?.transactions) {
          stored.transactions = stored.transactions.map(row => row.id === transactionId ? { ...row, ...patch } : row);
          localStorage.setItem(IMPORT_PORTFOLIO_KEY, JSON.stringify(stored));
        }
      } catch {
        // Supabase remains authoritative when local fallback cannot be updated.
      }
    }

    if (user?.id) {
      const { error } = await supabase
        .from('transactions')
        .update(patch)
        .eq('user_id', user.id)
        .eq('id', transactionId);
      if (error) throw error;
    }

    await refreshPortfolioData();
  }, [refreshPortfolioData, user?.id]);

  const createTransaction = useCallback(async (txData) => {
    const newTx = {
      ...txData,
      id: txData.id || `ai-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      created_at: new Date().toISOString(),
      user_id: user?.id || null,
    };

    if (typeof window !== 'undefined') {
      try {
        const stored = JSON.parse(localStorage.getItem(IMPORT_PORTFOLIO_KEY) || 'null');
        if (stored?.transactions) {
          stored.transactions = [...stored.transactions, newTx];
          localStorage.setItem(IMPORT_PORTFOLIO_KEY, JSON.stringify(stored));
        }
      } catch {
        // non-fatal
      }
    }

    if (user?.id) {
      const { error } = await supabase.from('transactions').insert([newTx]);
      if (error) throw error;
    }

    await refreshPortfolioData();
  }, [refreshPortfolioData, user?.id]);

  // Surface a load failure to the user with an inline retry — replaces the
  // old silent "looks empty" behaviour. The toast persists until acted on.
  useEffect(() => {
    if (!loadError) return;
    toast.error(loadError, {
      duration: 10000,
      action: { label: 'Retry', onClick: () => refreshPortfolioData() },
    });
  }, [loadError, refreshPortfolioData]);

  const value = useMemo(() => ({
    ...bundle,
    // Suppress the empty-state flash: while Supabase is still in-flight,
    // treat the portfolio as non-empty so pages don't briefly render
    // EmptyPortfolioState before real data arrives.
    isEmptyPortfolio: bundle.isEmptyPortfolio && !isLoadingPortfolio,
    ...helpers,
    isLoadingPortfolio,
    loadError,
    refreshPortfolioData,
    updateTransferTransaction,
    createTransaction,
  }), [bundle, helpers, isLoadingPortfolio, loadError, refreshPortfolioData, updateTransferTransaction, createTransaction]);

  return <PortfolioDataContext.Provider value={value}>{children}</PortfolioDataContext.Provider>;
}

export function usePortfolioData() {
  const context = useContext(PortfolioDataContext);
  if (!context) throw new Error('usePortfolioData must be used within PortfolioDataProvider');
  return {
    getInstitution: () => null,
    getInstitutionForAccount: () => null,
    getAccount: () => null,
    calcAccountValue: () => 0,
    calcPortfolioTotals: () => ({}),
    calcContributionTotals: () => ({ totalDeposited: 0, totalWithdrawn: 0, netContributions: 0, byCurrency: {} }),
    ...context,
  };
}
