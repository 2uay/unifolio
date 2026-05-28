// ============================================================
// Unifolio CSV Parser
// Parses uploaded broker CSV/TSV files, detects broker format,
// auto-maps columns, validates rows, and returns normalized data.
// ============================================================

import { buildSecurityAmbiguities, currencyForListing, resolveSecurityIdentity, securityKey, verifyIdentities } from '@/lib/securityIdentity';

// ─── SECURITY CURRENCY DERIVATION ─────────────────────────────
//
// A security's NATIVE currency must come from the broker's per-security
// currency field — NEVER from the account's denomination. A USD-listed stock
// (e.g. TTWO) held in a CAD-base account is still a USD security. The account
// currency only describes the account entity / its cash balance.
//
// Resolution order:
//   1. The broker's per-security currency field (IBKR `CurrencyPrimary`,
//      Wealthsimple "market price/value currency").
//   2. The security's listing exchange (NASDAQ/NYSE → USD, TSX/NEO → CAD)
//      via `currencyForListing`.
//   3. A neutral default ('USD') only when the currency is genuinely
//      undeterminable. The account currency is never consulted.
/**
 * @param {{ securityCurrency?: any, exchange?: any, fallback?: string }} [opts]
 * @returns {string}
 */
function deriveSecurityCurrency(opts = {}) {
  const { securityCurrency, exchange, fallback = 'USD' } = opts;
  const explicit = String(securityCurrency || '').trim().toUpperCase();
  if (explicit) return explicit;
  const fromExchange = currencyForListing(exchange);
  if (fromExchange) return fromExchange;
  return fallback;
}

// Currency for a transaction row. When the row is tied to a security (has a
// ticker/symbol) the currency is the SECURITY's native currency and must be
// derived from the broker's per-security currency field or the listing
// exchange — never the account currency. When the row is a pure cash movement
// (deposit / withdrawal / interest / fee with no security), its currency
// legitimately IS the account's cash-balance currency, so the account currency
// remains a valid fallback there.
/**
 * @param {{ symbol?: any, securityCurrency?: any, exchange?: any, accountCurrency?: any }} [opts]
 * @returns {string}
 */
function deriveTransactionCurrency(opts = {}) {
  const { symbol, securityCurrency, exchange, accountCurrency } = opts;
  const explicit = String(securityCurrency || '').trim().toUpperCase();
  if (explicit) return explicit;
  const hasSecurity = Boolean(String(symbol || '').trim());
  if (hasSecurity) {
    return deriveSecurityCurrency({ exchange });
  }
  // Pure cash row — the account's cash currency is the correct fallback.
  return String(accountCurrency || '').trim().toUpperCase() || 'USD';
}

// ─── RAW CSV PARSING ──────────────────────────────────────────

export function parseCSVText(text) {
  // Strip UTF-8 BOM that Excel prepends to every CSV export (﻿).
  // Without this the first column header is "﻿Date" (not "Date") and autoMapColumns fails it.
  text = text.replace(/^﻿/, '');
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const rows = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    // Truncate individual cell values to 2,000 chars to prevent degenerate regex/loop paths.
    rows.push(parseCSVLine(line).map(cell => cell.length > 2000 ? cell.slice(0, 2000) : cell));
  }
  return rows;
}

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

// ─── BROKER DETECTION ─────────────────────────────────────────

const BROKER_SIGNATURES = {
  wealthsimple_holdings: ['account_id', 'account_type', 'symbol', 'quantity'],
  wealthsimple_activity: ['transaction_date', 'activity_type', 'activity_sub_type', 'net_cash_amount'],
  wealthsimple: ['activity type', 'account currency', 'net amount'],
  ibkr: ['asset category', 'financial instrument', 'trade date', 'execution price'],
  ibkr_flex: ['tradeid', 'accountid', 'assetcategory', 'symbol', 'tradeprice'],
  questrade: ['activity type', 'settlement date', 'gross amount'],
  unifolio: ['settlement date', 'institution', 'account type', 'ticker', 'asset name'],
  unifolio_holdings: ['institution', 'account', 'account type', 'ticker', 'market value', 'average price'],
  td: ['account number', 'transaction type', 'security name'],
  generic: [],
};

export function detectBroker(headers) {
  const normalized = headers.map(h => h.toLowerCase().trim());

  if (['transaction_date', 'account_id', 'account_type', 'activity_type', 'activity_sub_type', 'net_cash_amount'].every(h => normalized.includes(h))) return 'wealthsimple_activity';
  if (['account_id', 'account_type', 'symbol', 'quantity'].every(h => normalized.includes(h))
    && normalized.some(h => /market|value|price|book|cost/.test(h))) return 'wealthsimple_holdings';
  if (normalized.includes('tradeid') || normalized.includes('trade id') || normalized.includes('ibkr trade id')) return 'ibkr_flex';
  if (normalized.includes('asset category') && normalized.includes('symbol') && normalized.includes('trade price')) return 'ibkr';
  if (normalized.includes('average price') && normalized.includes('market value') && normalized.includes('account type') && !normalized.includes('date')) return 'unifolio_holdings';
  if (normalized.includes('settlement date') && normalized.includes('institution') && normalized.includes('asset name')) return 'unifolio';
  if (normalized.includes('activity type') && normalized.includes('account currency')) return 'wealthsimple';
  if (normalized.includes('activity type') && normalized.includes('gross amount')) return 'questrade';
  if (normalized.includes('account number') && normalized.includes('security name')) return 'td';
  return 'generic';
}

// ─── COLUMN MAPPING ───────────────────────────────────────────

// Pre-lowercased candidate arrays — created once at module load so
// autoMapColumns never calls .toLowerCase() per invocation.
const COLS = {
  // date
  DATE:               ['date'],
  DATE_TD:            ['date', 'trade date'],
  DATE_TRADE:         ['trade date', 'date'],
  DATE_IBKR:          ['trade date', 'date/time', 'date'],
  DATE_IBKR_FLEX:     ['tradedate', 'settledate', 'date'],
  DATE_WS:            ['transaction_date', 'date'],
  DATE_WS_ACTIVITY:   ['transaction_date'],
  SETTLE_DATE:        ['settlement date'],
  SETTLE_DATE_WS:     ['settlement_date', 'settlement date'],
  SETTLE_DATE_WS_ACT: ['settlement_date'],
  // account identifiers
  INSTITUTION:        ['institution'],
  ACCOUNT:            ['account'],
  ACCOUNT_WS:         ['account_id', 'account'],
  ACCOUNT_WS_ACT:     ['account_id'],
  ACCOUNT_FLEX:       ['accountid', 'account'],
  ACCOUNT_NUM:        ['account number', 'account'],
  ACCOUNT_TYPE:       ['account type'],
  ACCOUNT_TYPE_WS:    ['account_type'],
  ACCOUNT_TYPE_WS_H:  ['account_type', 'account type'],
  // transaction type
  TYPE_UNIFOLIO:      ['type', 'activity type', 'transaction type'],
  TYPE_IBKR:          ['buy/sell', 'activity type'],
  TYPE_FLEX:          ['buysell', 'activitycode'],
  TYPE_WS:            ['activity type', 'type'],
  TYPE_WS_ACT:        ['activity_type'],
  TYPE_QUESTRADE:     ['activity type', 'transaction type'],
  TYPE_TD:            ['transaction type', 'activity type'],
  WS_SUBTYPE:         ['activity_sub_type'],
  DIRECTION:          ['direction'],
  // ticker / symbol
  TICKER_SYMBOL:      ['ticker', 'symbol'],
  SYMBOL_TICKER:      ['symbol', 'ticker'],
  TICKER:             ['ticker'],
  SYMBOL:             ['symbol'],
  // name / description
  NAME_FULL:          ['asset name', 'name', 'description', 'security name'],
  NAME_ASSET:         ['asset name', 'name'],
  NAME_WS_H:          ['name', 'security name', 'description'],
  NAME_WS:            ['name', 'security name'],
  NAME:               ['name'],
  NAME_IBKR:          ['description', 'financial instrument'],
  NAME_FLEX:          ['description', 'longname'],
  NAME_QUESTRADE:     ['description', 'security name'],
  NAME_TD:            ['security name', 'description'],
  // asset class
  ASSET_CLASS:        ['asset class', 'asset category'],
  ASSET_CLASS_ONLY:   ['asset class'],
  ASSET_CATEGORY:     ['asset category'],
  ASSET_CLASS_WS:     ['asset_class', 'asset class', 'security type'],
  ASSET_CAT_FLEX:     ['assetcategory'],
  // quantity
  QTY_FULL:           ['quantity', 'qty', 'shares'],
  QTY_SHORT:          ['quantity', 'qty'],
  QTY:                ['quantity'],
  // price
  PRICE_UNIFOLIO:     ['price', 'trade price', 'execution price'],
  PRICE_IBKR:         ['trade price', 'price'],
  PRICE_FLEX:         ['tradeprice', 'price'],
  PRICE_UNIT:         ['unit_price'],
  PRICE_WS:           ['unit_price', 'price'],
  PRICE_WS_H:         ['current_price', 'market price', 'price', 'unit_price'],
  PRICE:              ['price'],
  // amounts
  GROSS_AMT:          ['gross amount'],
  GROSS_AMT_WS:       ['gross amount', 'amount'],
  GROSS_AMT_TD:       ['amount', 'gross amount'],
  PROCEEDS:           ['proceeds'],
  NET_AMT:            ['net amount'],
  NET_AMT_WS:         ['net_cash_amount', 'net amount'],
  NET_AMT_WS_ACT:     ['net_cash_amount'],
  // fees
  FEES_UNIFOLIO:      ['fees', 'commission', 'taxes'],
  FEES_IBKR:          ['commission', 'taxes'],
  FEES:               ['commission'],
  FEES_WS:            ['commission', 'fees'],
  // currency
  CURRENCY:           ['currency'],
  CURRENCY_WS:        ['account currency', 'currency'],
  CURRENCY_WS_H:      ['market price currency', 'market value currency', 'currency'],
  // cost / value
  COST_BASIS:         ['cost basis'],
  COST_BASIS_WS_H:    ['book_value', 'book value', 'cost basis', 'cost'],
  COST_BASIS_FLEX:    ['costbasis'],
  MKT_VALUE:          ['market value'],
  MKT_VALUE_WS_H:     ['market_value', 'market value', 'current_value', 'current value', 'value'],
  AVG_PRICE:          ['average price', 'avg price'],
  AVG_PRICE_WS_H:     ['average_price', 'average price', 'avg price', 'book price'],
  // P/L
  REALIZED_GL:        ['realized g/l', 'realized p/l', 'realized gain'],
  REALIZED_GL_IBKR:   ['realized p/l', 'realized gain/loss'],
  REALIZED_GL_FLEX:   ['fifopnlrealized', 'realizedpl'],
  // exchange / listing
  EXCHANGE:           ['exchange', 'listing exchange', 'mic'],
  LISTING_EXCHANGE:   ['exchange', 'listing exchange'],
  MIC:                ['mic'],
  // misc
  NOTES:              ['notes'],
};

// Returns a map from Unifolio field → detected CSV header index
export function autoMapColumns(headers, broker) {
  const normalized = headers.map(h => h.toLowerCase().trim());
  // candidates are pre-lowercased COLS arrays — no .toLowerCase() needed here
  const find = (candidates) => {
    for (const c of candidates) {
      const idx = normalized.findIndex(h => h.includes(c));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const maps = {
    unifolio: {
      date:           find(COLS.DATE),
      settlementDate: find(COLS.SETTLE_DATE),
      institution:    find(COLS.INSTITUTION),
      account:        find(COLS.ACCOUNT),
      accountType:    find(COLS.ACCOUNT_TYPE),
      type:           find(COLS.TYPE_UNIFOLIO),
      ticker:         find(COLS.TICKER_SYMBOL),
      name:           find(COLS.NAME_FULL),
      assetClass:     find(COLS.ASSET_CLASS),
      quantity:       find(COLS.QTY_FULL),
      price:          find(COLS.PRICE_UNIFOLIO),
      grossAmount:    find(COLS.GROSS_AMT),
      fees:           find(COLS.FEES_UNIFOLIO),
      netAmount:      find(COLS.NET_AMT),
      currency:       find(COLS.CURRENCY),
      costBasis:      find(COLS.COST_BASIS),
      proceeds:       find(COLS.PROCEEDS),
      realizedGL:     find(COLS.REALIZED_GL),
      notes:          find(COLS.NOTES),
    },
    unifolio_holdings: {
      institution:    find(COLS.INSTITUTION),
      account:        find(COLS.ACCOUNT),
      accountType:    find(COLS.ACCOUNT_TYPE),
      ticker:         find(COLS.TICKER),
      name:           find(COLS.NAME_ASSET),
      assetClass:     find(COLS.ASSET_CLASS_ONLY),
      quantity:       find(COLS.QTY),
      price:          find(COLS.PRICE),
      marketValue:    find(COLS.MKT_VALUE),
      currency:       find(COLS.CURRENCY),
      costBasis:      find(COLS.COST_BASIS),
      avgPrice:       find(COLS.AVG_PRICE),
    },
    ibkr: {
      date:           find(COLS.DATE_IBKR),
      type:           find(COLS.TYPE_IBKR),
      ticker:         find(COLS.SYMBOL),
      name:           find(COLS.NAME_IBKR),
      assetClass:     find(COLS.ASSET_CATEGORY),
      quantity:       find(COLS.QTY),
      price:          find(COLS.PRICE_IBKR),
      grossAmount:    find(COLS.PROCEEDS),
      fees:           find(COLS.FEES_IBKR),
      currency:       find(COLS.CURRENCY),
      costBasis:      find(COLS.COST_BASIS),
      realizedGL:     find(COLS.REALIZED_GL_IBKR),
    },
    ibkr_flex: {
      date:           find(COLS.DATE_IBKR_FLEX),
      type:           find(COLS.TYPE_FLEX),
      ticker:         find(COLS.SYMBOL),
      name:           find(COLS.NAME_FLEX),
      assetClass:     find(COLS.ASSET_CAT_FLEX),
      quantity:       find(COLS.QTY),
      price:          find(COLS.PRICE_FLEX),
      grossAmount:    find(COLS.PROCEEDS),
      fees:           find(COLS.FEES_IBKR),
      currency:       find(COLS.CURRENCY),
      account:        find(COLS.ACCOUNT_FLEX),
      costBasis:      find(COLS.COST_BASIS_FLEX),
      realizedGL:     find(COLS.REALIZED_GL_FLEX),
    },
    wealthsimple: {
      date:           find(COLS.DATE_WS),
      settlementDate: find(COLS.SETTLE_DATE_WS),
      type:           find(COLS.TYPE_WS),
      ticker:         find(COLS.TICKER_SYMBOL),
      name:           find(COLS.NAME_WS),
      quantity:       find(COLS.QTY_SHORT),
      price:          find(COLS.PRICE_WS),
      grossAmount:    find(COLS.GROSS_AMT_WS),
      fees:           find(COLS.FEES_WS),
      netAmount:      find(COLS.NET_AMT_WS),
      currency:       find(COLS.CURRENCY_WS),
      account:        find(COLS.ACCOUNT_WS),
      accountType:    find(COLS.ACCOUNT_TYPE_WS),
    },
    wealthsimple_holdings: {
      account:        find(COLS.ACCOUNT_WS),
      accountType:    find(COLS.ACCOUNT_TYPE_WS_H),
      ticker:         find(COLS.SYMBOL_TICKER),
      name:           find(COLS.NAME_WS_H),
      assetClass:     find(COLS.ASSET_CLASS_WS),
      quantity:       find(COLS.QTY_FULL),
      price:          find(COLS.PRICE_WS_H),
      marketValue:    find(COLS.MKT_VALUE_WS_H),
      // Wealthsimple holdings exports both an "account currency" (always CAD
      // for a TFSA) and a "Market Price Currency" / "Market Value Currency"
      // (the security's native trading currency, e.g. USD for VOO held in a
      // CAD TFSA via WS's FX conversion). Only the per-security currency
      // columns are a valid source for security identity; the account
      // currency is the account's home cash and must never seed a security's
      // currency. With no resolvable per-security column we leave currency
      // empty so downstream listing/exchange resolution decides.
      currency:       find(COLS.CURRENCY_WS_H),
      // Real exchange + MIC are present in WS holdings exports — capture them
      // so we don't have to guess from the name field.
      exchange:       find(COLS.EXCHANGE),
      listingExchange: find(COLS.LISTING_EXCHANGE),
      mic:            find(COLS.MIC),
      costBasis:      find(COLS.COST_BASIS_WS_H),
      avgPrice:       find(COLS.AVG_PRICE_WS_H),
    },
    wealthsimple_activity: {
      date:           find(COLS.DATE_WS_ACTIVITY),
      settlementDate: find(COLS.SETTLE_DATE_WS_ACT),
      account:        find(COLS.ACCOUNT_WS_ACT),
      accountType:    find(COLS.ACCOUNT_TYPE_WS),
      type:           find(COLS.TYPE_WS_ACT),
      subType:        find(COLS.WS_SUBTYPE),
      direction:      find(COLS.DIRECTION),
      ticker:         find(COLS.SYMBOL),
      name:           find(COLS.NAME),
      currency:       find(COLS.CURRENCY),
      quantity:       find(COLS.QTY),
      price:          find(COLS.PRICE_UNIT),
      fees:           find(COLS.FEES),
      netAmount:      find(COLS.NET_AMT_WS_ACT),
    },
    questrade: {
      date:           find(COLS.DATE_TRADE),
      settlementDate: find(COLS.SETTLE_DATE),
      type:           find(COLS.TYPE_QUESTRADE),
      ticker:         find(COLS.SYMBOL_TICKER),
      name:           find(COLS.NAME_QUESTRADE),
      quantity:       find(COLS.QTY_SHORT),
      price:          find(COLS.PRICE),
      grossAmount:    find(COLS.GROSS_AMT),
      fees:           find(COLS.FEES),
      netAmount:      find(COLS.NET_AMT),
      currency:       find(COLS.CURRENCY),
      account:        find(COLS.ACCOUNT_NUM),
    },
    td: {
      date:           find(COLS.DATE_TD),
      type:           find(COLS.TYPE_TD),
      ticker:         find(COLS.SYMBOL_TICKER),
      name:           find(COLS.NAME_TD),
      quantity:       find(COLS.QTY_SHORT),
      price:          find(COLS.PRICE),
      grossAmount:    find(COLS.GROSS_AMT_TD),
      fees:           find(COLS.FEES_WS),
      currency:       find(COLS.CURRENCY),
      account:        find(COLS.ACCOUNT_NUM),
    },
  };

  return maps[broker] || maps.generic || maps.unifolio;
}

// ─── ROW NORMALIZATION ────────────────────────────────────────

function txnType(raw) {
  const v = (raw || '').toLowerCase().trim();
  if (['position transfer', 'asset transfer', 'security transfer', 'transfer of positions', 'transfer position'].some(k => v.includes(k))) return 'Position Transfer';
  if (['transfer in', 'tfr in', 'xfer in', 'inbound transfer'].some(k => v.includes(k))) return 'Transfer In';
  if (['transfer out', 'tfr out', 'xfer out', 'outbound transfer'].some(k => v.includes(k))) return 'Transfer Out';
  if (v === 'b' || ['buy', 'purchased', 'purchase'].some(k => v.includes(k))) return 'Buy';
  if (v === 's' || ['sell', 'sold', 'sale'].some(k => v.includes(k))) return 'Sell';
  if (['div', 'dividend', 'divend', 'distribution'].some(k => v.includes(k))) return 'Dividend';
  if (['dep', 'deposit', 'contribution', 'cash in'].some(k => v.includes(k))) return 'Deposit';
  if (['withdrawal', 'withdraw', 'cash out'].some(k => v.includes(k))) return 'Withdrawal';
  if (['interest', 'int'].some(k => v.includes(k))) return 'Interest';
  if (['fee', 'admin fee', 'management fee'].some(k => v.includes(k))) return 'Fee';
  if (['split', 'stock split'].some(k => v.includes(k))) return 'Stock Split';
  if (['fx', 'currency conversion', 'exchange'].some(k => v.includes(k))) return 'Currency Conversion';
  return raw || 'Unknown';
}

function transferDirection(type) {
  if (type === 'Transfer In' || type === 'Deposit') return 'in';
  if (type === 'Transfer Out' || type === 'Withdrawal') return 'out';
  return '';
}

function getCell(row, map, field) {
  const idx = map[field];
  if (idx === undefined || idx === -1) return '';
  return (row[idx] || '').trim();
}

function parseNum(s) {
  if (!s) return 0;
  const raw = String(s).trim();
  const isNegative = raw.startsWith('(') && raw.endsWith(')');
  const cleaned = raw.replace(/[($,\s)]/g, '');
  const n = parseFloat(cleaned);
  if (isNaN(n)) return 0;
  return isNegative ? -n : n;
}

function parseDate(s) {
  if (!s) return null;
  // Try ISO first
  const d = new Date(s);
  if (!isNaN(d)) return d.toISOString().slice(0, 10);
  // Try DD/MM/YYYY
  const parts = s.split(/[\/\-\.]/);
  if (parts.length === 3) {
    const [a, b, c] = parts.map(Number);
    if (c > 1000) return new Date(c, b - 1, a).toISOString().slice(0, 10);
    if (a > 1000) return new Date(a, b - 1, c).toISOString().slice(0, 10);
  }
  return null;
}

const TICKER_RE = /^[A-Z0-9.\-]+$/i;

export function parseRows(rows, headers, columnMap) {
  const valid = [];
  const errors = [];
  const warnings = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rawDate = getCell(row, columnMap, 'date');
    const rawTicker = getCell(row, columnMap, 'ticker');
    const rawQty = getCell(row, columnMap, 'quantity');
    const rawPrice = getCell(row, columnMap, 'price');
    const rawType = getCell(row, columnMap, 'type');

    const rowErrors = [];
    const date = parseDate(rawDate);
    if (!date && rawDate) rowErrors.push('Invalid date format');

    const ticker = rawTicker.toUpperCase().replace(/\s+/g, '');
    const quantity = parseNum(rawQty);
    const price = parseNum(rawPrice);
    const type = txnType(rawType);

    // Skip IBKR/broker header-continuation rows
    if (row[0] === headers[0]) continue;
    // Skip completely empty meaningful rows
    if (!ticker && !rawDate && quantity === 0) continue;

    const rowWarnings = [];
    if (ticker && (ticker.length > 20 || !TICKER_RE.test(ticker))) {
      rowWarnings.push(`Unusual ticker format: "${ticker}"`);
    }
    if (rawQty && !Number.isFinite(quantity)) {
      rowWarnings.push(`Non-numeric quantity: "${rawQty}"`);
    }

    const record = {
      date: date || rawDate,
      type,
      ticker: ticker || null,
      name: getCell(row, columnMap, 'name') || ticker,
      assetClass: getCell(row, columnMap, 'assetClass') || 'Equity',
      quantity,
      price,
      grossAmount: parseNum(getCell(row, columnMap, 'grossAmount')),
      fees: parseNum(getCell(row, columnMap, 'fees')),
      netAmount: parseNum(getCell(row, columnMap, 'netAmount')),
      currency: (getCell(row, columnMap, 'currency') || 'USD').toUpperCase(),
      account: getCell(row, columnMap, 'account') || '',
      accountType: getCell(row, columnMap, 'accountType') || '',
      institution: getCell(row, columnMap, 'institution') || '',
      costBasis: parseNum(getCell(row, columnMap, 'costBasis')),
      proceeds: parseNum(getCell(row, columnMap, 'proceeds')),
      realizedGL: parseNum(getCell(row, columnMap, 'realizedGL')),
      notes: getCell(row, columnMap, 'notes') || '',
      ...(rowWarnings.length > 0 ? { _warnings: rowWarnings } : {}),
    };

    if (rowWarnings.length > 0) warnings.push({ rowIndex: i + 1, ticker, messages: rowWarnings });

    if (rowErrors.length > 0) {
      errors.push({ rowIndex: i, row: record, errors: rowErrors });
    } else {
      valid.push(resolveSecurityIdentity(record));
    }
  }

  return { valid, errors, warnings };
}

// ─── HOLDINGS PARSING ─────────────────────────────────────────

export function parseHoldingsRows(rows, headers, columnMap) {
  const valid = [];
  const errors = [];
  const warnings = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rawTicker = getCell(row, columnMap, 'ticker');
    const rawQty = getCell(row, columnMap, 'quantity');
    const rawPrice = getCell(row, columnMap, 'price');

    if (!rawTicker) continue;

    const ticker = rawTicker.toUpperCase().trim();
    const quantity = parseNum(rawQty);
    const price = parseNum(rawPrice);
    const avgPrice = parseNum(getCell(row, columnMap, 'avgPrice')) || price;
    const marketValue = parseNum(getCell(row, columnMap, 'marketValue')) || quantity * price;
    const costBasis = parseNum(getCell(row, columnMap, 'costBasis')) || quantity * avgPrice;

    if (!ticker) {
      errors.push({ rowIndex: i, errors: ['Missing ticker'] });
      continue;
    }

    const rowWarnings = [];
    if (ticker.length > 20 || !TICKER_RE.test(ticker)) {
      rowWarnings.push(`Unusual ticker format: "${ticker}"`);
    }
    if (rawQty && !Number.isFinite(quantity)) {
      rowWarnings.push(`Non-numeric quantity: "${rawQty}"`);
    }
    if (rowWarnings.length > 0) warnings.push({ rowIndex: i + 1, ticker, messages: rowWarnings });

    // A holding's currency is the security's native currency: take the broker's
    // per-security currency column, else derive it from the listing exchange.
    // The account currency is never consulted here.
    const exchange = getCell(row, columnMap, 'exchange')
      || getCell(row, columnMap, 'listingExchange')
      || getCell(row, columnMap, 'mic');
    const currency = deriveSecurityCurrency({
      securityCurrency: getCell(row, columnMap, 'currency'),
      exchange,
    });

    valid.push(resolveSecurityIdentity({
      ticker,
      name: getCell(row, columnMap, 'name') || ticker,
      assetClass: getCell(row, columnMap, 'assetClass') || 'Equity',
      quantity,
      price,
      avgPrice,
      marketValue,
      costBasis,
      currency,
      exchange,
      listingExchange: exchange,
      account: getCell(row, columnMap, 'account') || '',
      accountType: getCell(row, columnMap, 'accountType') || '',
      institution: getCell(row, columnMap, 'institution') || '',
      ...(rowWarnings.length > 0 ? { _warnings: rowWarnings } : {}),
    }));
  }

  return { valid, errors, warnings };
}

// ─── IBKR FLEX SECTIONED REPORT PARSING ──────────────────────

function isIBKRSectionedReport(rows) {
  return rows.some(row => row[0] === 'BOF')
    && rows.some(row => row[0] === 'BOS')
    && rows.some(row => row[0] === 'HEADER')
    && rows.some(row => row[0] === 'DATA');
}

function normalizedAssetClass(value) {
  const v = (value || '').toUpperCase();
  if (v === 'STK') return 'Stock';
  if (v === 'CASH') return 'Cash';
  if (v === 'OPT') return 'Option';
  if (v === 'FUND') return 'Fund';
  if (v === 'BOND') return 'Bond';
  if (v === 'FUT') return 'Future';
  return value || 'Other';
}

function detailRow(row) {
  const level = (row.LevelOfDetail || '').toUpperCase();
  return !level || ['DETAIL', 'EXECUTION', 'SUMMARY'].includes(level);
}

function compactDate(value) {
  if (!value) return null;
  return parseDate(String(value).split(';')[0]);
}

function mapBySymbol(rows) {
  const map = {};
  rows.forEach(row => {
    const symbol = (row.Symbol || '').toUpperCase();
    if (symbol && !symbol.includes('TOTAL')) map[symbol] = row;
  });
  return map;
}

function getSectionRows(sections, code) {
  return sections[code]?.rows || [];
}

function daysBetweenDates(start, end) {
  if (!start || !end) return null;
  const ms = new Date(end) - new Date(start);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function buildRealizedPositionsFromTrades(trades, account, securityBySymbol = {}, institution = 'Interactive Brokers') {
  const realized = [];
  const lotsByTicker = {};
  // Exclude FX / currency-conversion rows from realized-P/L FIFO. IBKR books FX
  // trades with currency-pair tickers (EUR.USD, CAD.USD) and AssetClass CASH;
  // they must not be lot-matched as equities. We key the exclusion on the row's
  // type and asset class — NOT on the ticker containing a "." — because a
  // dotted ticker is also how Canadian-listed equities (.TO/.NE/.V/.CN) and US
  // dual-class shares (BRK.B) are spelled, and those are real realizable
  // positions that must flow through the FIFO computation.
  const isFxRow = t => t.type === 'Currency Conversion'
    || String(t.assetClass || '').toUpperCase() === 'CASH';
  const sorted = [...trades]
    .filter(t => t.ticker && !isFxRow(t) && ['Buy', 'Sell'].includes(t.type))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  sorted.forEach(trade => {
    const ticker = trade.ticker.toUpperCase();
    lotsByTicker[ticker] = lotsByTicker[ticker] || [];

    if (trade.type === 'Buy' && trade.quantity > 0) {
      lotsByTicker[ticker].push({
        date: trade.date,
        quantity: trade.quantity,
        price: trade.price,
        cost: Math.abs(trade.costBasis || trade.netAmount || trade.grossAmount || (trade.quantity * trade.price)),
      });
      return;
    }

    if (trade.type !== 'Sell') return;

    let remaining = Math.abs(trade.quantity);
    if (remaining <= 0) return;

    const matchedLots = [];
    while (remaining > 0 && lotsByTicker[ticker].length > 0) {
      const lot = lotsByTicker[ticker][0];
      const closedQty = Math.min(remaining, lot.quantity);
      matchedLots.push({
        openDate: lot.date,
        quantity: closedQty,
        buyPrice: lot.price,
        cost: closedQty * lot.price,
      });
      lot.quantity -= closedQty;
      remaining -= closedQty;
      if (lot.quantity <= 0.000001) lotsByTicker[ticker].shift();
    }

    // The TRADE's reported quantity is the source of truth for the avg_sell_price
    // denominator. matchedLots may be SHORTER than the trade qty when the
    // import file's date range cuts off prior buys (e.g. you sold 15 NVO on
    // 2026-02-02 but the file only contains 3 unmatched FIFO shares because
    // the original purchases were before the file's start date). Using the
    // matched qty as the divisor produced wrong per-share prices like
    // 868.35/3 = $289 for what was actually a $57.89 sale.
    const actualSellQty = Math.abs(trade.quantity);
    const matchedQty = matchedLots.reduce((sum, lot) => sum + lot.quantity, 0);
    const quantityClosed = actualSellQty || matchedQty;
    const matchedCostBasis = matchedLots.reduce((sum, lot) => sum + lot.cost, 0);
    const totalSaleValue = Math.abs(trade.proceeds || trade.grossAmount || (actualSellQty * trade.price));
    // For unmatched portion (no prior buy in this file), fall back to broker's
    // own CostBasis if present so cost-basis math still reconciles.
    const totalCostBasis = matchedQty < actualSellQty && trade.costBasis
      ? Math.abs(trade.costBasis)
      : (matchedCostBasis || Math.abs(trade.costBasis || 0));
    const realizedGL = trade.realizedGL || (totalSaleValue - totalCostBasis);
    const openDate = matchedLots[0]?.openDate || trade.date;
    const sec = securityBySymbol[ticker] || {};
    // Security currency comes from the trade's resolved currency (CurrencyPrimary
    // upstream) or the security's listing exchange — never the account currency.
    const securityCurrency = deriveSecurityCurrency({
      securityCurrency: trade.listing_currency || trade.currency || sec.CurrencyPrimary,
      exchange: trade.listing_exchange || sec.ListingExchange,
    });

    realized.push({
      id: `realized-${ticker}-${trade.tradeId || trade.id || trade.date}-${realized.length}`,
      account_id: trade.account,
      account: trade.account,
      accountType: trade.accountType || account.accountType,
      institution,
      ticker,
      raw_ticker: trade.raw_ticker || ticker,
      security_key: securityKey(trade),
      display_ticker: trade.display_ticker || ticker,
      quote_symbol: trade.quote_symbol || ticker,
      listing_exchange: trade.listing_exchange || sec.ListingExchange || '',
      listing_currency: securityCurrency,
      security_identity: trade.security_identity || '',
      identity_confidence: trade.identity_confidence || '',
      underlying_ticker: trade.underlying_ticker || ticker,
      name: trade.name || sec.Description || ticker,
      asset_class: trade.assetClass || normalizedAssetClass(sec.AssetClass),
      assetClass: trade.assetClass || normalizedAssetClass(sec.AssetClass),
      sector: 'Unknown',
      country: sec.IssuerCountryCode || '',
      exchange: sec.ListingExchange || '',
      currency: securityCurrency,
      quantity: quantityClosed,
      // avg_buy_price and avg_sell_price both use actualSellQty as the
      // denominator so the displayed per-share prices match what the user
      // actually executed at, even when only a partial FIFO match was found.
      average_buy_price: quantityClosed ? totalCostBasis / quantityClosed : 0,
      average_sell_price: quantityClosed ? totalSaleValue / quantityClosed : trade.price,
      total_cost_basis: totalCostBasis,
      total_sale_value: totalSaleValue,
      realized_gain_loss_amount: realizedGL,
      realizedGain: realizedGL,
      realized_gain_loss_percent: totalCostBasis ? (realizedGL / totalCostBasis) * 100 : 0,
      open_date: openDate,
      close_date: trade.date,
      holding_period_days: daysBetweenDates(openDate, trade.date),
      position_status: 'Realized',
      sourceSection: trade.sourceSection,
      tradeId: trade.tradeId || trade.id || '',
    });
  });

  return realized;
}

// ─── WEALTHSIMPLE ACTIVITY EXPORT PARSING ────────────────────

function isWealthsimpleActivityReport(headers) {
  const normalized = headers.map(h => h.toLowerCase().trim());
  return ['transaction_date', 'account_id', 'account_type', 'activity_type', 'activity_sub_type', 'symbol', 'quantity', 'unit_price', 'net_cash_amount']
    .every(header => normalized.includes(header));
}

function isWealthsimpleHoldingsReport(headers) {
  const normalized = headers.map(h => h.toLowerCase().trim());
  return ['account_id', 'account_type', 'symbol', 'quantity'].every(header => normalized.includes(header))
    && normalized.some(header => /market|value|price|book|cost/.test(header));
}

function rowsToObjects(rows, headers) {
  return rows.map(row => {
    const obj = {};
    headers.forEach((header, index) => {
      obj[header] = row[index] ?? '';
    });
    return obj;
  });
}

function inferAssetClass(symbol, name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('etf') || ['VOO', 'VFV', 'SCHG', 'SPRX', 'IBIT'].includes(String(symbol || '').toUpperCase())) return 'ETF';
  return 'Stock';
}

function inferWealthsimpleType(row) {
  const activity = String(row.activity_type || '').trim();
  const subType = String(row.activity_sub_type || '').trim().toUpperCase();
  const amount = parseNum(row.net_cash_amount);
  const quantity = parseNum(row.quantity);

  if (activity === 'Trade') {
    if (subType === 'BUY') return 'Buy';
    if (subType === 'SELL') return 'Sell';
  }
  if (activity === 'SecurityTransfer') return 'Position Transfer';
  if (activity === 'Dividend') return 'Dividend';
  if (activity === 'Interest') return 'Interest';
  if (activity === 'MoneyMovement') {
    if (subType.includes('TRF') || subType.includes('TRANSFER')) return amount < 0 || quantity < 0 ? 'Transfer Out' : 'Transfer In';
    if (subType.includes('EFT')) return amount < 0 || quantity < 0 ? 'Withdrawal' : 'Deposit';
    return amount < 0 || quantity < 0 ? 'Withdrawal' : 'Deposit';
  }
  return txnType(activity || subType || 'Other');
}

function cleanWsValue(value) {
  const v = String(value ?? '').trim();
  return v.toLowerCase() === 'null' ? '' : v;
}

function inferWealthsimpleAccountCurrency(accountId, rows) {
  if (String(accountId || '').toUpperCase().endsWith('CAD')) return 'CAD';
  if (String(accountId || '').toUpperCase().endsWith('USD')) return 'USD';
  const row = rows.find(r => r.account_id === accountId && String(r.currency || '').toUpperCase() === 'CAD')
    || rows.find(r => r.account_id === accountId && r.currency);
  return String(row?.currency || 'CAD').toUpperCase();
}

function parseWealthsimpleDate(value) {
  const v = cleanWsValue(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return parseDate(v);
}

function buildWealthsimpleTransaction(row, index) {
  const type = inferWealthsimpleType(row);
  const ticker = cleanWsValue(row.symbol).toUpperCase() || null;
  const quantityRaw = parseNum(row.quantity);
  const netAmount = parseNum(row.net_cash_amount);
  const commission = Math.abs(parseNum(row.commission));
  const isSecurityRow = Boolean(ticker);
  const unitPrice = parseNum(row.unit_price);
  const inferredTransferPrice = type === 'Position Transfer' && !unitPrice && quantityRaw
    ? Math.abs(netAmount) / Math.abs(quantityRaw)
    : unitPrice;
  const quantity = ['Dividend', 'Interest', 'Deposit', 'Withdrawal', 'Transfer In', 'Transfer Out'].includes(type) && !isSecurityRow
    ? 0
    : Math.abs(quantityRaw);
  const date = parseWealthsimpleDate(row.transaction_date);
  // Wealthsimple's activity-export `currency` column is the ACCOUNT currency
  // (CAD for everything bought from a CAD account), NOT the security's native
  // currency. `resolveSecurityIdentity` (below) re-derives a security row's
  // native currency from its name/identity and overwrites this field, so for a
  // security row we must never hard-default to the account's 'CAD' — pass the
  // raw value (may be empty) and let the resolver decide. Cash rows have no
  // security, so their currency legitimately IS the account currency (WS
  // retail accounts default to CAD).
  const rowCurrency = String(cleanWsValue(row.currency) || '').toUpperCase();
  const currency = isSecurityRow
    ? rowCurrency
    : (rowCurrency || 'CAD');

  return resolveSecurityIdentity({
    id: `wealthsimple-${cleanWsValue(row.account_id) || 'account'}-${date || 'date'}-${index}`,
    date,
    settlementDate: parseWealthsimpleDate(row.settlement_date),
    type,
    ticker,
    name: cleanWsValue(row.name) || ticker || type,
    assetClass: isSecurityRow ? inferAssetClass(ticker, row.name) : 'Cash',
    asset_class: isSecurityRow ? inferAssetClass(ticker, row.name) : 'Cash',
    quantity,
    price: inferredTransferPrice,
    grossAmount: netAmount,
    fees: commission,
    netAmount,
    currency,
    account: cleanWsValue(row.account_id) || 'wealthsimple-account',
    account_id: cleanWsValue(row.account_id) || 'wealthsimple-account',
    accountType: cleanWsValue(row.account_type) || 'Brokerage',
    institution: 'Wealthsimple',
    costBasis: type === 'Buy' || type === 'Position Transfer' ? Math.abs(netAmount) : 0,
    proceeds: type === 'Sell' ? Math.abs(netAmount) : 0,
    realizedGL: 0,
    notes: [cleanWsValue(row.activity_type), cleanWsValue(row.activity_sub_type), cleanWsValue(row.direction)].filter(Boolean).join(' · '),
    sourceSection: 'WEALTHSIMPLE_ACTIVITY',
    tradeId: `ws-${row.account_id || 'account'}-${date || 'date'}-${index}`,
    transferDirection: type === 'Position Transfer'
      ? (quantityRaw < 0 || netAmount < 0 ? 'out' : 'in')
      : transferDirection(type),
    sourceAccount: '',
    destinationAccount: '',
    rawActivityType: cleanWsValue(row.activity_type),
    rawActivitySubType: cleanWsValue(row.activity_sub_type),
  });
}

function parseWealthsimpleActivityReport(dataRows, headers, filename) {
  const rawObjects = rowsToObjects(dataRows, headers)
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, cleanWsValue(value)])))
    .filter(row => Object.values(row).some(value => String(value || '').trim()));
  const transactions = rawObjects
    .map(buildWealthsimpleTransaction)
    .filter(row => row.date);
  const accountIds = [...new Set(transactions.map(row => row.account).filter(Boolean))];
  const first = transactions[0] || {};
  const account = {
    clientAccountId: accountIds[0] || 'wealthsimple-account',
    currency: inferWealthsimpleAccountCurrency(accountIds[0], rawObjects),
    name: 'Wealthsimple',
    accountType: first.accountType || 'Brokerage',
    country: 'CA',
  };
  const accounts = accountIds.map(id => {
    const row = transactions.find(t => t.account === id) || {};
    return {
      clientAccountId: id,
      currency: inferWealthsimpleAccountCurrency(id, rawObjects),
      name: 'Wealthsimple',
      accountType: row.accountType || 'Brokerage',
      country: 'CA',
    };
  });

  const lotsByKey = {};
  const purchaseHistoryByKey = {};
  const realizedPositions = [];
  const sorted = [...transactions]
    .filter(row => row.ticker)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id)));

  const consumeLots = (key, quantity) => {
    let remaining = Math.abs(quantity);
    const matchedLots = [];
    while (remaining > 0.000001 && lotsByKey[key].length > 0) {
      const lot = lotsByKey[key][0];
      const originalQty = lot.quantity;
      const closedQty = Math.min(remaining, lot.quantity);
      const lotCost = lot.price ? closedQty * lot.price : (lot.cost * (closedQty / Math.max(originalQty, closedQty)));
      matchedLots.push({
        openDate: lot.date,
        quantity: closedQty,
        buyPrice: lot.price,
        cost: lotCost,
      });
      lot.quantity -= closedQty;
      lot.cost -= lotCost;
      remaining -= closedQty;
      if (lot.quantity <= 0.000001) lotsByKey[key].shift();
    }
    return { matchedLots, remaining };
  };

  sorted.forEach(row => {
    const key = `${row.account}::${securityKey(row)}`;
    lotsByKey[key] = lotsByKey[key] || [];
    purchaseHistoryByKey[key] = purchaseHistoryByKey[key] || [];

    if (['Buy', 'Position Transfer'].includes(row.type) && row.transferDirection !== 'out' && row.quantity > 0) {
      const price = row.price || (row.quantity ? Math.abs(row.netAmount) / row.quantity : 0);
      const cost = Math.abs(row.netAmount || row.costBasis || row.quantity * price);
      const lot = {
        date: row.date,
        quantity: row.quantity,
        originalQuantity: row.quantity,
        price,
        cost,
        originalCost: cost,
        fees: row.fees,
        currency: row.currency,
        tradeId: row.tradeId,
        sourceType: row.type,
        security_key: securityKey(row),
        display_ticker: row.display_ticker || row.ticker,
        quote_symbol: row.quote_symbol,
        sourceAccount: row.account,
      };
      lotsByKey[key].push(lot);
      purchaseHistoryByKey[key].push(lot);
      return;
    }

    if (row.type === 'Position Transfer' && row.transferDirection === 'out' && row.quantity > 0) {
      consumeLots(key, row.quantity);
      const remainingQuantity = lotsByKey[key].reduce((sum, lot) => sum + lot.quantity, 0);
      if (remainingQuantity > 0 && remainingQuantity <= 0.01) {
        lotsByKey[key] = [];
      }
      return;
    }

    if (row.type !== 'Sell' || row.quantity <= 0) return;

    const { matchedLots } = consumeLots(key, row.quantity);

    const quantityClosed = matchedLots.reduce((sum, lot) => sum + lot.quantity, 0) || row.quantity;
    const totalCostBasis = matchedLots.reduce((sum, lot) => sum + lot.cost, 0);
    const totalSaleValue = Math.abs(row.netAmount || row.proceeds || row.quantity * row.price);
    const realizedGL = totalSaleValue - totalCostBasis - Math.abs(row.fees || 0);
    const openDate = matchedLots[0]?.openDate || row.date;

    realizedPositions.push({
      id: `wealthsimple-realized-${row.account}-${row.ticker}-${row.date}-${realizedPositions.length}`,
      account_id: row.account,
      account: row.account,
      accountType: row.accountType,
      institution: 'Wealthsimple',
      ticker: row.ticker,
      raw_ticker: row.raw_ticker || row.ticker,
      security_key: securityKey(row),
      display_ticker: row.display_ticker || row.ticker,
      quote_symbol: row.quote_symbol || row.ticker,
      listing_exchange: row.listing_exchange || '',
      listing_currency: row.listing_currency || row.currency,
      security_identity: row.security_identity || '',
      identity_confidence: row.identity_confidence || '',
      underlying_ticker: row.underlying_ticker || row.ticker,
      name: row.name || row.ticker,
      asset_class: row.assetClass,
      assetClass: row.assetClass,
      sector: 'Unknown',
      country: 'CA',
      exchange: '',
      currency: row.currency,
      quantity: quantityClosed,
      average_buy_price: quantityClosed ? totalCostBasis / quantityClosed : 0,
      average_sell_price: quantityClosed ? totalSaleValue / quantityClosed : row.price,
      total_cost_basis: totalCostBasis,
      total_sale_value: totalSaleValue,
      realized_gain_loss_amount: realizedGL,
      realizedGain: realizedGL,
      realized_gain_loss_percent: totalCostBasis ? (realizedGL / totalCostBasis) * 100 : 0,
      open_date: openDate,
      close_date: row.date,
      holding_period_days: daysBetweenDates(openDate, row.date),
      position_status: 'Realized',
      sourceSection: 'WEALTHSIMPLE_ACTIVITY',
      tradeId: row.tradeId,
    });
  });

  const positions = Object.entries(lotsByKey)
    .map(([key, lots]) => {
      const [accountId, securityKeyValue] = key.split('::');
      const quantity = lots.reduce((sum, lot) => sum + lot.quantity, 0);
      if (Math.abs(quantity) <= 0.000001) return null;
      const costBasis = lots.reduce((sum, lot) => sum + Math.max(lot.cost || lot.quantity * lot.price, 0), 0);
      const avgPrice = quantity ? costBasis / quantity : 0;
      const source = transactions.find(row => row.account === accountId && securityKey(row) === securityKeyValue) || {};
      // The security currency comes from the resolved source transaction (its
      // identity-derived currency) or the listing exchange — never the account.
      // The security_key encodes `underlying@exchange:currency`; use its
      // currency component as a last resort before a neutral default.
      const keyCurrency = String(securityKeyValue || '').split(':').pop();
      const securityCurrency = deriveSecurityCurrency({
        securityCurrency: source.listing_currency || source.currency
          || (/^(USD|CAD)$/i.test(keyCurrency) ? keyCurrency : ''),
        exchange: source.listing_exchange,
      });
      return {
        id: `holding-${accountId}-${securityKeyValue}`,
        ticker: source.display_ticker || source.ticker || securityKeyValue,
        raw_ticker: source.raw_ticker || source.ticker || '',
        security_key: securityKeyValue,
        display_ticker: source.display_ticker || source.ticker || securityKeyValue,
        quote_symbol: source.quote_symbol || source.ticker || securityKeyValue,
        listing_exchange: source.listing_exchange || '',
        listing_currency: securityCurrency,
        security_identity: source.security_identity || '',
        identity_confidence: source.identity_confidence || '',
        underlying_ticker: source.underlying_ticker || source.ticker || '',
        name: source.name || source.display_ticker || source.ticker || securityKeyValue,
        assetClass: source.assetClass || inferAssetClass(source.ticker, source.name),
        asset_class: source.assetClass || inferAssetClass(source.ticker, source.name),
        subCategory: '',
        quantity,
        position: quantity,
        price: avgPrice,
        current_price: avgPrice,
        lastPrice: avgPrice,
        avgPrice,
        average_price: avgPrice,
        marketValue: costBasis,
        market_value: costBasis,
        costBasis,
        cost_basis: costBasis,
        unrealizedGL: 0,
        unrealized_gain_loss_amount: 0,
        unrealizedAmt: 0,
        unrealized_gain_loss_percent: 0,
        unrealizedPct: 0,
        realizedGL: 0,
        realized_gain_loss_amount: 0,
        realizedGain: 0,
        daily_pnl_amount: 0,
        dailyPnl: 0,
        daily_pnl_percent: 0,
        dailyPct: 0,
        currency: securityCurrency,
        account: accountId,
        account_id: accountId,
        accountId: accountId,
        accountType: source.accountType || 'Brokerage',
        institution: 'Wealthsimple',
        country: 'CA',
        sector: 'Unknown',
        reportDate: transactions.map(row => row.date).filter(Boolean).sort().slice(-1)[0] || null,
        sourceSection: 'WEALTHSIMPLE_ACTIVITY_RECONSTRUCTED',
        valuation_status: 'activity_reconstructed_cost_basis',
        price_source: 'activity_cost_basis',
        purchase_history: (purchaseHistoryByKey[key] || []).map(lot => ({
          date: lot.date,
          quantity: lot.originalQuantity ?? lot.quantity,
          price: lot.price,
          fees: lot.fees,
          currency: lot.currency,
          tradeId: lot.tradeId,
          sourceType: lot.sourceType,
          sourceAccount: lot.sourceAccount,
          security_key: lot.security_key,
          display_ticker: lot.display_ticker,
          quote_symbol: lot.quote_symbol,
        })),
      };
    })
    .filter(Boolean);

  const sectionSummary = [
    { code: 'WS_ACTIVITY', name: 'Wealthsimple Activity Export', rowCount: transactions.length },
    { code: 'WS_OPEN', name: 'Reconstructed Open Holdings', rowCount: positions.length },
    { code: 'WS_REALIZED', name: 'FIFO Realized Positions', rowCount: realizedPositions.length },
  ];

  return {
    broker: 'wealthsimple_activity',
    headers: ['Account', 'Ticker', 'Quantity', 'Average Price', 'Cost Basis', 'Currency'],
    rawRows: dataRows,
    columnMap: {},
    valid: positions,
    transactions,
    errors: [],
    isHoldings: true,
    isSectioned: true,
    importBundle: {
      report: {
        name: filename || 'Wealthsimple Activity Export',
        fromDate: transactions.map(row => row.date).filter(Boolean).sort()[0] || null,
        toDate: transactions.map(row => row.date).filter(Boolean).sort().slice(-1)[0] || null,
      },
      account,
      accounts,
      positions,
      openHoldings: positions,
      realizedPositions,
      transactions,
      securityAmbiguities: buildSecurityAmbiguities([...positions, ...transactions, ...realizedPositions]),
      sectionSummary,
      securities: [],
    },
    headerRowIndex: 0,
  };
}

function parseWealthsimpleHoldingsReport(dataRows, headers, filename) {
  const columnMap = autoMapColumns(headers, 'wealthsimple_holdings');
  const { valid, errors } = parseHoldingsRows(dataRows, headers, columnMap);
  const positions = valid.map(row => {
    // The WS holdings export gives us the actual exchange (TSX/NYSE/etc.) and
    // the security's native currency. Pass them through to the resolver so it
    // takes the high-confidence "broker provided full identity" path instead
    // of guessing from the name.
    const enrichedRow = {
      ...row,
      listing_exchange: row.exchange || row.listingExchange || row.mic || row.listing_exchange,
      listing_currency: row.currency || row.listing_currency,
    };
    const resolved = resolveSecurityIdentity(enrichedRow);
    const accountId = row.account || 'wealthsimple-account';
    return {
      ...resolved,
      id: `holding-${accountId}-${securityKey(resolved)}`,
      account: accountId,
      account_id: accountId,
      accountId,
      accountType: row.accountType || 'Brokerage',
      institution: 'Wealthsimple',
      asset_class: row.assetClass || 'Stock',
      position: row.quantity,
      current_price: row.price,
      lastPrice: row.price,
      average_price: row.avgPrice,
      market_value: row.marketValue,
      cost_basis: row.costBasis,
      exchange: enrichedRow.listing_exchange,
      sourceSection: 'WEALTHSIMPLE_HOLDINGS',
      valuation_status: 'holdings_snapshot',
      price_source: 'broker_snapshot',
    };
  });
  const accountIds = [...new Set(positions.map(row => row.account).filter(Boolean))];
  const accounts = accountIds.map(id => {
    const row = positions.find(position => position.account === id) || {};
    return {
      clientAccountId: id,
      currency: row.currency || inferWealthsimpleAccountCurrency(id, []),
      name: 'Wealthsimple',
      accountType: row.accountType || 'Brokerage',
      country: 'CA',
    };
  });
  const account = accounts[0] || {
    clientAccountId: 'wealthsimple-account',
    currency: 'CAD',
    name: 'Wealthsimple',
    accountType: 'Brokerage',
    country: 'CA',
  };

  return {
    broker: 'wealthsimple_holdings',
    headers,
    rawRows: dataRows,
    columnMap,
    valid: positions,
    transactions: [],
    errors,
    isHoldings: true,
    isSectioned: true,
    importBundle: {
      report: { name: filename || 'Wealthsimple Holdings Report' },
      account,
      accounts,
      positions,
      openHoldings: positions,
      realizedPositions: [],
      transactions: [],
      securityAmbiguities: buildSecurityAmbiguities(positions),
      sectionSummary: [{ code: 'WS_HOLDINGS', name: 'Wealthsimple Holdings Report', rowCount: positions.length }],
      securities: [],
    },
    headerRowIndex: 0,
  };
}

function parseIBKRSectionedReport(allRows, filename) {
  const sections = {};
  const report = {
    accountId: allRows[0]?.[1] || '',
    name: allRows[0]?.[2] || filename || 'IBKR Flex Report',
    fromDate: allRows[0]?.[4] || null,
    toDate: allRows[0]?.[5] || null,
    generatedAt: allRows[0]?.[6] || null,
  };

  let currentCode = null;
  for (const row of allRows) {
    const marker = row[0];
    const code = row[1];
    if (marker === 'BOS') {
      currentCode = code;
      sections[currentCode] = sections[currentCode] || {
        code: currentCode,
        name: row[2] || currentCode,
        headers: [],
        rows: [],
      };
    } else if (marker === 'HEADER' && code) {
      sections[code] = sections[code] || { code, name: code, headers: [], rows: [] };
      sections[code].headers = row.slice(2);
    } else if (marker === 'DATA' && code && sections[code]?.headers?.length) {
      const obj = {};
      sections[code].headers.forEach((header, index) => {
        obj[header] = row[index + 2] ?? '';
      });
      obj._section = code;
      obj._row = row;
      sections[code].rows.push(obj);
    } else if (marker === 'EOS') {
      currentCode = null;
    }
  }

  // IBKR account-type resolution.
  //   AccountType  → broad classification (Individual, Joint, Org, ...)
  //   CustomerType → registration status (Tax-Free Savings Account, RRSP, ...)
  // CustomerType is what users actually care about (TFSA vs RRSP vs Cash) and
  // is included only when the user enables it in their Flex Query config. We
  // prefer CustomerType when present and map common labels to short names.
  const CUSTOMER_TYPE_MAP = {
    'tax-free savings account':           'TFSA',
    'registered retirement savings plan': 'RRSP',
    'registered education savings plan':  'RESP',
    'registered disability savings plan': 'RDSP',
    'first home savings account':         'FHSA',
    'locked-in retirement account':       'LIRA',
    'tax-free first home savings account':'FHSA',
    'roth ira':                           'Roth IRA',
    'traditional ira':                    'IRA',
    '401(k)':                             '401(k)',
  };
  function resolveAccountType(row) {
    const ct = String(row.CustomerType || '').trim().toLowerCase();
    if (ct && CUSTOMER_TYPE_MAP[ct]) return CUSTOMER_TYPE_MAP[ct];
    if (ct) {
      // Unknown customer type — preserve the original casing
      return String(row.CustomerType).trim();
    }
    return row.AccountType || 'Brokerage';
  }

  const accountRows = getSectionRows(sections, 'ACCT');
  const accountRow = accountRows[0] || {};
  const account = {
    clientAccountId: accountRow.ClientAccountID || report.accountId,
    currency: accountRow.CurrencyPrimary || 'USD',
    name: accountRow.Name || 'Interactive Brokers',
    accountType: resolveAccountType(accountRow),
    dateOpened: accountRow.DateOpened || null,
    country: accountRow.Country || null,
    email: accountRow.PrimaryEmail || null,
  };
  const discoveredAccountIds = [...new Set([
    ...accountRows.map(row => row.ClientAccountID),
    ...getSectionRows(sections, 'POST').map(row => row.ClientAccountID),
    ...getSectionRows(sections, 'TRNT').map(row => row.ClientAccountID),
    ...getSectionRows(sections, 'CTRN').map(row => row.ClientAccountID),
    report.accountId,
  ].filter(id => id && id !== '-'))];
  const accounts = discoveredAccountIds.map(id => {
    const row = accountRows.find(accountRow => accountRow.ClientAccountID === id) || {};
    return {
      clientAccountId: id,
      currency: row.CurrencyPrimary || account.currency || 'USD',
      name: row.Name || 'Interactive Brokers',
      accountType: resolveAccountType(row) || account.accountType || 'Brokerage',
      dateOpened: row.DateOpened || null,
      country: row.Country || account.country || null,
      email: row.PrimaryEmail || account.email || null,
    };
  });
  const accountById = Object.fromEntries(accounts.map(row => [row.clientAccountId, row]));

  const fifoBySymbol = mapBySymbol(getSectionRows(sections, 'FIFO'));
  const securityBySymbol = mapBySymbol(getSectionRows(sections, 'SECU'));

  const positions = getSectionRows(sections, 'POST')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-' && !String(row.Symbol || '').includes('Total'))
    .filter(row => (row.LevelOfDetail || '').toUpperCase() === 'SUMMARY')
    .map(row => {
      const ticker = (row.Symbol || '').toUpperCase();
      const fifo = fifoBySymbol[ticker] || {};
      const security = securityBySymbol[ticker] || {};
      const quantity = parseNum(row.Quantity);
      const price = parseNum(row.MarkPrice);
      const avgPrice = parseNum(row.CostBasisPrice || row.OpenPrice);
      const marketValue = parseNum(row.PositionValue || row.PositionValueInBase) || quantity * price;
      const costBasis = parseNum(row.CostBasisMoney) || quantity * avgPrice;
      const realizedGL = parseNum(fifo.TotalRealizedPnl);
      // Security currency from IBKR CurrencyPrimary, else the listing exchange.
      // Never the account's base currency — a USD stock in a CAD account is USD.
      const listingExchange = row.ListingExchange || security.ListingExchange || '';
      const securityCurrency = deriveSecurityCurrency({
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: listingExchange,
      });
      return resolveSecurityIdentity({
        id: `holding-${row.ClientAccountID || account.clientAccountId}-${ticker}`,
        ticker,
        name: row.Description || security.Description || ticker,
        assetClass: normalizedAssetClass(row.AssetClass || security.AssetClass),
        asset_class: normalizedAssetClass(row.AssetClass || security.AssetClass),
        subCategory: row.SubCategory || security.SubCategory || '',
        quantity,
        position: quantity,
        price,
        current_price: price,
        lastPrice: price,
        avgPrice,
        average_price: avgPrice,
        marketValue,
        market_value: marketValue,
        costBasis,
        cost_basis: costBasis,
        unrealizedGL: parseNum(row.FifoPnlUnrealized || row.UnrealizedCapitalGainsPnl),
        unrealized_gain_loss_amount: parseNum(row.FifoPnlUnrealized || row.UnrealizedCapitalGainsPnl),
        unrealizedAmt: parseNum(row.FifoPnlUnrealized || row.UnrealizedCapitalGainsPnl),
        unrealized_gain_loss_percent: costBasis ? (parseNum(row.FifoPnlUnrealized || row.UnrealizedCapitalGainsPnl) / costBasis) * 100 : 0,
        unrealizedPct: costBasis ? (parseNum(row.FifoPnlUnrealized || row.UnrealizedCapitalGainsPnl) / costBasis) * 100 : 0,
        realizedGL,
        realized_gain_loss_amount: realizedGL,
        realizedGain: realizedGL,
        daily_pnl_amount: 0,
        dailyPnl: 0,
        daily_pnl_percent: 0,
        dailyPct: 0,
        currency: securityCurrency,
        account: row.ClientAccountID || account.clientAccountId,
        account_id: row.ClientAccountID || account.clientAccountId,
        accountId: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        conid: row.Conid || security.Conid || '',
        listingExchange: listingExchange,
        exchange: listingExchange,
        country: row.IssuerCountryCode || security.IssuerCountryCode || '',
        sector: 'Unknown',
        reportDate: compactDate(row.ReportDate),
        sourceSection: 'POST',
      });
    });

  const tradeRows = getSectionRows(sections, 'TRNT')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-' && detailRow(row))
    .filter(row => (row.LevelOfDetail || '').toUpperCase() === 'EXECUTION');

  const tradeTransactions = tradeRows.map(row => {
    const side = (row['Buy/Sell'] || '').toUpperCase();
    const ticker = (row.Symbol || '').toUpperCase();
    const isFx = (row.AssetClass || '').toUpperCase() === 'CASH';
    const rawTxnType = row.TransactionType || row.ActivityCode || row['Notes/Codes'] || '';
    const inferredType = txnType(rawTxnType);
    const qty = parseNum(row.Quantity);
    const type = inferredType === 'Position Transfer'
      ? 'Position Transfer'
      : isFx ? 'Currency Conversion' : side === 'SELL' || qty < 0 ? 'Sell' : side === 'BUY' ? 'Buy' : inferredType;
    const securityFromSecu = securityBySymbol[ticker] || {};
    const tradeListingExchange = row.ListingExchange || securityFromSecu.ListingExchange || '';
    // The traded security's native currency is IBKR `CurrencyPrimary`, else the
    // listing exchange. `IBCommissionCurrency` is the commission's currency and
    // the account's base currency are both irrelevant to security identity.
    const securityCurrency = deriveSecurityCurrency({
      securityCurrency: row.CurrencyPrimary || securityFromSecu.CurrencyPrimary,
      exchange: tradeListingExchange,
    });
    return resolveSecurityIdentity({
      id: row.TransactionID || row.TradeID || row.IBExecID || '',
      date: compactDate(row.TradeDate || row.DateTime || row.ReportDate),
      settlementDate: compactDate(row.SettleDateTarget),
      type,
      ticker: isFx ? ticker : ticker || null,
      name: row.Description || ticker,
      assetClass: normalizedAssetClass(row.AssetClass),
      quantity: qty,
      price: parseNum(row.TradePrice),
      grossAmount: parseNum(row.TradeMoney || row.Proceeds),
      fees: Math.abs(parseNum(row.IBCommission || row.Taxes)),
      netAmount: parseNum(row.NetCash || row.NetCashInBase),
      currency: securityCurrency,
      listingExchange: tradeListingExchange,
      exchange: tradeListingExchange,
      account: row.ClientAccountID || account.clientAccountId,
      accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
      institution: 'Interactive Brokers',
      costBasis: parseNum(row.CostBasis),
      proceeds: parseNum(row.Proceeds),
      realizedGL: parseNum(row.FifoPnlRealized || row.CapitalGainsPnl),
      notes: row['Notes/Codes'] || row.TransactionType || '',
      sourceSection: 'TRNT',
      tradeId: row.TradeID || '',
      transferDirection: transferDirection(type),
      sourceAccount: row.FromAccount || row.SourceAccount || '',
      destinationAccount: row.ToAccount || row.DestinationAccount || '',
    });
  });

  const cashTransactions = getSectionRows(sections, 'CTRN')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-' && (row.LevelOfDetail || '').toUpperCase() === 'DETAIL')
    .map(row => {
      const rawType = row.Type || '';
      const amount = parseNum(row.Amount);
      let type = txnType(rawType);
      if (/dividend/i.test(rawType)) type = 'Dividend';
      else if (/withholding|tax|fee/i.test(rawType)) type = 'Fee';
      else if (/transfer/i.test(rawType) && amount >= 0) type = 'Transfer In';
      else if (/transfer/i.test(rawType) && amount < 0) type = 'Transfer Out';
      else if (/deposit/i.test(rawType) && amount >= 0) type = 'Deposit';
      else if (/withdraw/i.test(rawType) && amount < 0) type = 'Withdrawal';
      const symbol = (row.Symbol || '').toUpperCase() || null;
      const security = securityBySymbol[symbol] || {};
      // Dividend / withholding rows tied to a security carry that SECURITY's
      // currency; pure cash rows (deposits, fees) carry the account's currency.
      const currency = deriveTransactionCurrency({
        symbol,
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: row.ListingExchange || security.ListingExchange,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.TransactionID || row.TradeID || '',
        date: compactDate(row['Date/Time'] || row.ReportDate),
        settlementDate: compactDate(row.SettleDate),
        type,
        ticker: symbol,
        name: row.Description || rawType,
        assetClass: normalizedAssetClass(row.AssetClass),
        quantity: 0,
        price: 0,
        grossAmount: amount,
        fees: type === 'Fee' ? Math.abs(amount) : 0,
        netAmount: amount,
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: 0,
        proceeds: 0,
        realizedGL: 0,
        notes: row.DividendType || row.ClientReference || rawType,
        sourceSection: 'CTRN',
        transferDirection: transferDirection(type),
        sourceAccount: row.FromAccount || row.SourceAccount || '',
        destinationAccount: row.ToAccount || row.DestinationAccount || '',
      });
    });

  // ─── TRFR (Transfers) — security in/out without a trade. Cost basis travels
  //     with the security; we book one Position Transfer row so the engine can
  //     adjust quantity (and treat the lot price as the broker-reported value
  //     per share, preserving cost basis).
  const transferRows = getSectionRows(sections, 'TRFR')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-')
    .map(row => {
      const qty = parseNum(row.Quantity || row.PositionAmount);
      const direction = qty >= 0 ? 'Transfer In' : 'Transfer Out';
      const value = Math.abs(parseNum(row.PositionValue || row.CashValue || row.Value || (qty * parseNum(row.TransferPrice || row.Price))));
      const symbol = (row.Symbol || '').toUpperCase() || null;
      const security = securityBySymbol[symbol] || {};
      // A security transfer carries the transferred SECURITY's native currency;
      // a cash transfer carries the account's cash currency.
      const currency = deriveTransactionCurrency({
        symbol,
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: row.ListingExchange || security.ListingExchange,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.TransactionID || row.TransferID || '',
        date: compactDate(row.Date || row['Date/Time'] || row.SettleDate || row.ReportDate),
        type: direction,
        ticker: symbol,
        name: row.Description || row.Symbol || direction,
        assetClass: normalizedAssetClass(row.AssetClass),
        quantity: qty,
        price: parseNum(row.TransferPrice || row.Price),
        grossAmount: value,
        fees: 0,
        netAmount: value,
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: parseNum(row.CostBasis),
        proceeds: 0,
        realizedGL: 0,
        notes: `${row.Type || 'Transfer'} ${row.Direction || ''}`.trim(),
        sourceSection: 'TRFR',
        transferDirection: transferDirection(direction),
        sourceAccount: row.FromAccount || row.BrokerAccountFrom || '',
        destinationAccount: row.ToAccount || row.BrokerAccountTo || '',
      });
    });

  // ─── CORP (Corporate Actions) — splits, spinoffs, mergers. Splits change
  //     quantity but not cost basis; emit a Split row the engine can apply.
  const corporateActions = getSectionRows(sections, 'CORP')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-')
    .map(row => {
      const actionType = (row.Type || row.ActionDescription || '').toUpperCase();
      const isSplit = /SPLIT|FORWARD\s*SPLIT|REVERSE\s*SPLIT/.test(actionType);
      const ratio = parseNum(row.Quantity || row.Ratio || row.SplitRatio) || 1;
      const symbol = (row.Symbol || '').toUpperCase() || null;
      const security = securityBySymbol[symbol] || {};
      // A corporate action belongs to a security — currency follows the
      // security's listing, never the account's base currency.
      const currency = deriveTransactionCurrency({
        symbol,
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: row.ListingExchange || security.ListingExchange,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.TransactionID || row.ActionID || '',
        date: compactDate(row.Date || row.ReportDate || row['Date/Time']),
        type: isSplit ? 'Split' : 'Corporate Action',
        ticker: symbol,
        name: row.Description || row.ActionDescription || actionType,
        assetClass: normalizedAssetClass(row.AssetClass),
        quantity: isSplit ? ratio : parseNum(row.Quantity),
        price: parseNum(row.Price),
        grossAmount: 0,
        fees: 0,
        netAmount: parseNum(row.Proceeds || row.Value),
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: 0,
        proceeds: parseNum(row.Proceeds),
        realizedGL: 0,
        notes: row.Description || actionType,
        sourceSection: 'CORP',
      });
    });

  // ─── OPTT (Option exercises/assignments) — option-related cost-basis events.
  //     Surface as Option transactions so the engine doesn't see orphan trades.
  const optionEvents = getSectionRows(sections, 'OPTT')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-')
    .map(row => {
      const qty = parseNum(row.Quantity);
      const isAssign = /ASSIGN/i.test(row.TransactionType || row.Description || '');
      const isExercise = /EXERCISE/i.test(row.TransactionType || row.Description || '');
      const symbol = (row.UnderlyingSymbol || row.Symbol || '').toUpperCase() || null;
      const security = securityBySymbol[symbol] || securityBySymbol[(row.Symbol || '').toUpperCase()] || {};
      // An option event belongs to its underlying security — currency follows
      // that security's listing, never the account's base currency.
      const currency = deriveTransactionCurrency({
        symbol,
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: row.ListingExchange || security.ListingExchange,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.TransactionID || '',
        date: compactDate(row.Date || row['Date/Time'] || row.ReportDate),
        type: isAssign ? 'Option Assignment' : isExercise ? 'Option Exercise' : 'Option',
        ticker: symbol,
        name: row.Description || row.Symbol,
        assetClass: 'Option',
        quantity: qty,
        price: parseNum(row.Price || row.StrikePrice),
        grossAmount: parseNum(row.Proceeds),
        fees: Math.abs(parseNum(row.IBCommission || row.Commission)),
        netAmount: parseNum(row.NetCash || row.Proceeds),
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: parseNum(row.CostBasis),
        proceeds: parseNum(row.Proceeds),
        realizedGL: parseNum(row.RealizedPnl || row.FifoPnlRealized),
        notes: row.Description || row.TransactionType,
        sourceSection: 'OPTT',
      });
    });

  // ─── TRTX (Transaction tax / withholding) — surface as Tax fee rows so
  //     after-tax dividend totals are accurate. Attach to symbol when present.
  const taxRows = getSectionRows(sections, 'TRTX')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-')
    .map(row => {
      const amount = Math.abs(parseNum(row.TaxAmount || row.Amount));
      const symbol = (row.Symbol || '').toUpperCase() || null;
      const security = securityBySymbol[symbol] || {};
      // Withholding tax tied to a security inherits that security's currency;
      // an account-level tax row inherits the account's cash currency.
      const currency = deriveTransactionCurrency({
        symbol,
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: row.ListingExchange || security.ListingExchange,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.TransactionID || '',
        date: compactDate(row.Date || row['Date/Time'] || row.ReportDate),
        type: 'Withholding Tax',
        ticker: symbol,
        name: row.Description || 'Withholding tax',
        assetClass: normalizedAssetClass(row.AssetClass),
        quantity: 0,
        price: 0,
        grossAmount: -amount,
        fees: amount,
        netAmount: -amount,
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: 0,
        proceeds: 0,
        realizedGL: 0,
        notes: row.TaxDescription || row.Description || 'Withholding tax',
        sourceSection: 'TRTX',
      });
    });

  // ─── IACC (Interest accruals) — affect cash drag. Surface as Interest rows.
  const interestRows = getSectionRows(sections, 'IACC')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-')
    .map(row => {
      const amount = parseNum(row.InterestAmount || row.Amount);
      // Interest is a pure cash movement (no security) — its currency is the
      // account's cash-balance currency, which is a legitimate fallback here.
      const currency = deriveTransactionCurrency({
        symbol: null,
        securityCurrency: row.CurrencyPrimary,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.TransactionID || '',
        date: compactDate(row.Date || row['Date/Time'] || row.ReportDate),
        type: amount >= 0 ? 'Interest' : 'Interest Charge',
        ticker: null,
        name: row.Description || (amount >= 0 ? 'Interest credited' : 'Interest charged'),
        assetClass: 'Cash',
        quantity: 0,
        price: 0,
        grossAmount: amount,
        fees: amount < 0 ? Math.abs(amount) : 0,
        netAmount: amount,
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: 0,
        proceeds: 0,
        realizedGL: 0,
        notes: row.Description || '',
        sourceSection: 'IACC',
      });
    });

  // ─── STFU (Statement of Funds) — the canonical cash-flow source. We don't
  //     duplicate every row into the txn ledger (CTRN already covers most),
  //     but we use it to backfill anything missing from CTRN. Heuristic: only
  //     emit STFU rows whose ActivityID isn't already present from CTRN.
  const stfuExistingIds = new Set([...cashTransactions, ...transferRows].map(r => r.id).filter(Boolean));
  const stfuRows = getSectionRows(sections, 'STFU')
    .filter(row => row.ClientAccountID && row.ClientAccountID !== '-')
    .filter(row => row.ActivityID && !stfuExistingIds.has(row.ActivityID))
    .map(row => {
      const rawType = row.ActivityCode || row.ActivityDescription || '';
      const amount = parseNum(row.Amount);
      let type = txnType(rawType);
      if (/dividend/i.test(rawType)) type = 'Dividend';
      else if (/interest/i.test(rawType)) type = amount >= 0 ? 'Interest' : 'Interest Charge';
      else if (/transfer/i.test(rawType)) type = amount >= 0 ? 'Transfer In' : 'Transfer Out';
      else if (/deposit/i.test(rawType)) type = 'Deposit';
      else if (/withdraw/i.test(rawType)) type = 'Withdrawal';
      const symbol = (row.Symbol || '').toUpperCase() || null;
      const security = securityBySymbol[symbol] || {};
      // Security-linked funds rows (e.g. dividends) carry the security's
      // currency; pure cash flows carry the account's cash currency.
      const currency = deriveTransactionCurrency({
        symbol,
        securityCurrency: row.CurrencyPrimary || security.CurrencyPrimary,
        exchange: row.ListingExchange || security.ListingExchange,
        accountCurrency: account.currency,
      });
      return resolveSecurityIdentity({
        id: row.ActivityID || '',
        date: compactDate(row.Date || row.ReportDate),
        type,
        ticker: symbol,
        name: row.ActivityDescription || rawType,
        assetClass: normalizedAssetClass(row.AssetClass),
        quantity: 0,
        price: 0,
        grossAmount: amount,
        fees: 0,
        netAmount: amount,
        currency,
        account: row.ClientAccountID || account.clientAccountId,
        accountType: accountById[row.ClientAccountID]?.accountType || account.accountType,
        institution: 'Interactive Brokers',
        costBasis: 0,
        proceeds: 0,
        realizedGL: 0,
        notes: row.ActivityDescription || rawType,
        sourceSection: 'STFU',
      });
    });

  const transactions = [
    ...tradeTransactions,
    ...cashTransactions,
    ...transferRows,
    ...corporateActions,
    ...optionEvents,
    ...taxRows,
    ...interestRows,
    ...stfuRows,
  ].filter(row => row.date);
  const purchaseHistoryByTicker = {};
  // Include both Buys AND inbound transfers so the lot strip on the Holdings
  // page reflects every share that contributes to the position. Transfer-in
  // rows get flagged `isTransfer: true` so the UI can render an XFR pill.
  const inboundTransfers = transferRows.filter(row => row.type === 'Transfer In' && row.ticker && row.quantity > 0);
  const buys = tradeTransactions.filter(row => row.type === 'Buy' && row.ticker && row.quantity > 0);
  [...buys, ...inboundTransfers].forEach(row => {
    const isTransfer = row.sourceSection === 'TRFR' || row.type === 'Transfer In';
    const impliedPrice = row.price
      || (row.grossAmount && row.quantity ? Math.abs(row.grossAmount / row.quantity) : 0)
      || (row.costBasis && row.quantity ? Math.abs(row.costBasis / row.quantity) : 0);
    purchaseHistoryByTicker[row.ticker] = purchaseHistoryByTicker[row.ticker] || [];
    purchaseHistoryByTicker[row.ticker].push({
      date: row.date,
      quantity: row.quantity,
      price: impliedPrice,
      fees: row.fees || 0,
      currency: row.currency,
      tradeId: row.tradeId || row.id,
      isTransfer,
    });
  });

  positions.forEach(position => {
    position.purchase_history = purchaseHistoryByTicker[position.ticker] || [];
    position.purchaseHistory = position.purchase_history;
  });

  const realizedPositions = buildRealizedPositionsFromTrades(tradeTransactions, account, securityBySymbol);

  const sectionSummary = Object.values(sections).map(section => ({
    code: section.code,
    name: section.name,
    rowCount: section.rows.length,
  }));

  return {
    broker: 'ibkr_activity_flex',
    headers: ['Section', 'Account', 'Ticker', 'Quantity', 'Price', 'Market Value', 'Currency'],
    rawRows: allRows,
    columnMap: {},
    valid: positions,
    transactions,
    errors: [],
    isHoldings: true,
    isSectioned: true,
    importBundle: {
      report,
      account,
      accounts,
      positions,
      openHoldings: positions,
      realizedPositions,
      transactions,
      securityAmbiguities: buildSecurityAmbiguities([...positions, ...transactions, ...realizedPositions]),
      fxBalances: getSectionRows(sections, 'FXPO'),
      conversionRates: getSectionRows(sections, 'RATE'),
      securities: getSectionRows(sections, 'SECU'),
      sectionSummary,
    },
    headerRowIndex: 0,
  };
}

// ─── MULTI-FILE IMPORT COMPOSITION ───────────────────────────

function isWealthsimpleParsed(parsed) {
  return ['wealthsimple', 'wealthsimple_activity', 'wealthsimple_holdings'].includes(parsed?.broker);
}

function uniqueBy(rows, keyFn) {
  const map = new Map();
  rows.filter(Boolean).forEach(row => {
    const key = keyFn(row);
    if (!key) return;
    map.set(key, { ...(map.get(key) || {}), ...row });
  });
  return [...map.values()];
}

function bundleRows(parsed, key) {
  const bundle = parsed?.importBundle || {};
  if (Array.isArray(bundle[key])) return bundle[key];
  if (key === 'positions') return parsed?.isHoldings ? parsed?.valid || [] : [];
  if (key === 'transactions') return !parsed?.isHoldings ? parsed?.valid || [] : [];
  return [];
}

function composeWealthsimpleFiles(files) {
  const holdingsFiles = files.filter(parsed => parsed.broker === 'wealthsimple_holdings' || (parsed.isHoldings && parsed.broker === 'wealthsimple'));
  const activityFiles = files.filter(parsed => parsed.broker === 'wealthsimple_activity');
  const sourceFiles = files.map(parsed => ({
    filename: parsed.filename,
    broker: parsed.broker,
    rowCount: parsed.valid?.length || 0,
    errorCount: parsed.errors?.length || 0,
  }));

  const accounts = uniqueBy(
    files.flatMap(parsed => parsed.importBundle?.accounts || []),
    account => account.clientAccountId || account.account_id || account.accountId || account.id,
  );
  const transactions = activityFiles.flatMap(parsed => bundleRows(parsed, 'transactions'));
  const realizedPositions = activityFiles.flatMap(parsed => bundleRows(parsed, 'realizedPositions'));
  const activityPositions = activityFiles.flatMap(parsed => bundleRows(parsed, 'positions'));
  const snapshotPositions = holdingsFiles.flatMap(parsed => bundleRows(parsed, 'positions'));
  const reconciliationWarnings = [];
  const activityByKey = Object.fromEntries(activityPositions.map(row => [`${row.account || row.account_id || row.accountId}::${securityKey(row)}`, row]));

  const positions = snapshotPositions.length
    ? snapshotPositions.map(position => {
      const key = `${position.account || position.account_id || position.accountId}::${securityKey(position)}`;
      const activityPosition = activityByKey[key];
      const snapshotQty = Number(position.quantity || 0);
      const activityQty = Number(activityPosition?.quantity || 0);
      if (activityPosition && Math.abs(snapshotQty - activityQty) > 0.0001) {
        reconciliationWarnings.push({
          account: position.account || position.account_id || position.accountId,
          ticker: position.ticker,
          message: `Holdings snapshot quantity ${snapshotQty} differs from activity reconstruction ${activityQty}; using holdings snapshot.`,
        });
      }
      return {
        ...activityPosition,
        ...position,
        purchase_history: activityPosition?.purchase_history || position.purchase_history || [],
        purchaseHistory: activityPosition?.purchase_history || activityPosition?.purchaseHistory || position.purchase_history || position.purchaseHistory || [],
        valuation_status: position.valuation_status || 'holdings_snapshot',
        price_source: position.price_source || 'broker_snapshot',
      };
    })
    : activityPositions;

  const sectionSummary = [
    ...files.flatMap(parsed => parsed.importBundle?.sectionSummary || []),
    { code: 'MULTI_FILE', name: 'Composed Wealthsimple import bundle', rowCount: files.length },
  ];
  const first = files[0] || {};
  const account = accounts[0] || first.importBundle?.account || {
    clientAccountId: positions[0]?.account || transactions[0]?.account || 'wealthsimple-account',
    currency: positions[0]?.currency || transactions[0]?.currency || 'CAD',
    name: 'Wealthsimple',
    accountType: positions[0]?.accountType || transactions[0]?.accountType || 'Brokerage',
    country: 'CA',
  };

  return {
    broker: 'wealthsimple',
    filename: `Wealthsimple import bundle (${files.length} files)`,
    headers: ['Account', 'Ticker', 'Quantity', 'Price', 'Market Value', 'Currency'],
    rawRows: files.flatMap(parsed => parsed.rawRows || []),
    columnMap: {},
    valid: positions,
    transactions,
    errors: files.flatMap(parsed => parsed.errors || []),
    isHoldings: true,
    isSectioned: true,
    sourceFiles,
    reconciliationWarnings,
    importBundle: {
      report: {
        name: `Wealthsimple import bundle (${files.length} files)`,
        sourceFiles,
      },
      account,
      accounts,
      positions,
      openHoldings: positions,
      realizedPositions,
      transactions,
      securityAmbiguities: buildSecurityAmbiguities([...positions, ...transactions, ...realizedPositions]),
      sectionSummary,
      securities: [],
      sourceFiles,
      reconciliationWarnings,
    },
    headerRowIndex: 0,
  };
}

export function composeParsedImports(parsedFiles) {
  const files = (parsedFiles || []).filter(Boolean);
  if (files.length <= 1) {
    return files.map(parsed => ({
      ...parsed,
      sourceFiles: [{ filename: parsed.filename, broker: parsed.broker, rowCount: parsed.valid?.length || 0, errorCount: parsed.errors?.length || 0 }],
      importBundle: {
        ...(parsed.importBundle || {}),
        sourceFiles: [{ filename: parsed.filename, broker: parsed.broker, rowCount: parsed.valid?.length || 0, errorCount: parsed.errors?.length || 0 }],
      },
    }));
  }

  const wealthsimpleFiles = files.filter(isWealthsimpleParsed);
  const otherFiles = files.filter(parsed => !isWealthsimpleParsed(parsed));
  return [
    ...(wealthsimpleFiles.length ? [composeWealthsimpleFiles(wealthsimpleFiles)] : []),
    ...otherFiles.map(parsed => ({
      ...parsed,
      sourceFiles: [{ filename: parsed.filename, broker: parsed.broker, rowCount: parsed.valid?.length || 0, errorCount: parsed.errors?.length || 0 }],
      importBundle: {
        ...(parsed.importBundle || {}),
        sourceFiles: [{ filename: parsed.filename, broker: parsed.broker, rowCount: parsed.valid?.length || 0, errorCount: parsed.errors?.length || 0 }],
      },
    })),
  ];
}

// ─── PHASE 2: LIVE LISTING VERIFICATION ──────────────────────
//
// After Phase 1 (per-row sync `resolveSecurityIdentity`), some rows are tagged
// `_needs_verification: true` (typically Wealthsimple bare tickers where the
// exchange isn't given). This walks every row collection in a parsed bundle
// and replaces those rows with verified identities from Finnhub.
//
// Caller pattern:
//   const parsed = await composeParsedImports(files.map(parseFile));
//   const verified = await Promise.all(parsed.map(verifyParsedSecurities));
//
// After this runs, `importBundle.securityAmbiguities` reflects only the rows
// that genuinely need user input (Finnhub returned no listing, or the
// resolver was offline). The Securities Review step is empty otherwise.

export async function verifyParsedSecurities(parsed) {
  if (!parsed || parsed.error) return parsed;

  const bundle = parsed.importBundle || {};
  const sliceKeys = ['positions', 'openHoldings', 'transactions', 'realizedPositions'];
  const slices = {};
  sliceKeys.forEach(key => { if (Array.isArray(bundle[key])) slices[key] = bundle[key]; });
  if (Array.isArray(parsed.valid)) slices.valid = parsed.valid;

  const allRows = Object.values(slices).flat();
  if (allRows.length === 0) return parsed;

  // Single batched verification — listingResolver caches per-underlying so
  // duplicate underlyings across slices only hit Finnhub once.
  const verifiedAll = await verifyIdentities(allRows);

  // Silent auto-resolution: rows still flagged `_unresolvable` get a
  // deterministic auto-pick so the wizard never surfaces a review step. The
  // user can always fix mis-classifications via the inline Edit-security
  // panel on the Holdings page.
  const autoResolved = verifiedAll.map(row => {
    if (!row?._unresolvable) return row;
    const underlying = String(row.underlying_ticker || row.ticker || '').toUpperCase().replace(/\s+CDR$/i, '');
    const currency = String(row.listing_currency || row.currency || '').toUpperCase();
    const v = row._verification || {};
    const text = `${row.name || ''} ${row.notes || ''} ${row.description || ''}`;
    const cdrText = /\bCDR\b|CANADIAN DEPOSITARY RECEIPT|CIBC\s+(CANADIAN\s+)?DEPOSITARY|\(CAD\s*HEDGED\)|HEDGED\s*CDR/i.test(text);

    let pick = null;
    let identity = 'us';
    if (currency === 'USD') {
      pick = v.us;
      identity = 'us';
    } else if (currency === 'CAD') {
      if (cdrText) {
        pick = v.cdr || v.tsx;
        identity = pick === v.cdr ? 'cdr' : 'tsx';
      } else {
        pick = v.tsx || v.cdr;
        identity = pick === v.cdr ? 'cdr' : 'tsx';
      }
    } else {
      pick = v.us || v.tsx || v.cdr;
      identity = pick === v.cdr ? 'cdr' : pick === v.tsx ? 'tsx' : 'us';
    }

    if (pick) {
      const display = identity === 'cdr' ? `${underlying} CDR` : (pick.displaySymbol || pick.symbol);
      return {
        ...row,
        security_key: `${underlying}@${pick.exchange || 'UNKNOWN'}:${currency || pick.currency || 'USD'}`,
        display_ticker: display,
        ticker: display,
        quote_symbol: pick.symbol,
        listing_exchange: pick.exchange,
        listing_currency: currency || pick.currency,
        underlying_ticker: underlying,
        security_identity: identity,
        identity_confidence: 'auto_resolved',
        identity_reason: 'Auto-picked from Finnhub by currency + CDR signal',
        _needs_verification: false,
        _unresolvable: false,
      };
    }

    // No Finnhub match at all — synthetic fallback to the underlying as US listing.
    return {
      ...row,
      security_key: `${underlying}@NASDAQ/NYSE:${currency || 'USD'}`,
      display_ticker: underlying,
      ticker: underlying,
      quote_symbol: underlying,
      listing_exchange: 'NASDAQ/NYSE',
      listing_currency: currency || 'USD',
      underlying_ticker: underlying,
      security_identity: 'us',
      identity_confidence: 'auto_fallback',
      identity_reason: 'No Finnhub match — defaulted to US listing (editable from Holdings)',
      _needs_verification: false,
      _unresolvable: false,
    };
  });

  // Map original-row identity → verified row, then re-distribute back into
  // each named slice. Use object identity to match (verifyIdentities preserves
  // input order and either returns the same row or a spread copy).
  const indexMap = new Map();
  let cursor = 0;
  Object.entries(slices).forEach(([key, rows]) => {
    indexMap.set(key, rows.map(() => autoResolved[cursor++]));
  });

  const newBundle = { ...bundle };
  sliceKeys.forEach(key => { if (slices[key]) newBundle[key] = indexMap.get(key); });
  // securityAmbiguities is now always empty — auto-resolution handles every row.
  newBundle.securityAmbiguities = [];

  return {
    ...parsed,
    valid: slices.valid ? indexMap.get('valid') : parsed.valid,
    importBundle: newBundle,
  };
}

// ─── FULL PARSE PIPELINE ──────────────────────────────────────

export function parseFile(text, filename) {
  const allRows = parseCSVText(text);
  if (allRows.length < 2) return { error: 'File appears empty or has only one row.', broker: 'unknown', headers: [], columnMap: {}, valid: [], errors: [], isHoldings: false };

  if (isIBKRSectionedReport(allRows)) {
    return parseIBKRSectionedReport(allRows, filename);
  }

  // Find the actual header row (IBKR flex queries may have metadata rows at top)
  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(10, allRows.length); i++) {
    const row = allRows[i];
    if (row.some(cell => /date|symbol|ticker|account|quantity/i.test(cell))) {
      headerRowIndex = i;
      break;
    }
  }

  const headers = allRows[headerRowIndex];
  let dataRows = allRows.slice(headerRowIndex + 1);

  // Cap at 20,000 data rows to prevent main-thread blocking on huge files.
  // Files from all major brokers are well under this limit (typically < 5,000 rows).
  const ROW_LIMIT = 20000;
  let rowsOmitted = 0;
  if (dataRows.length > ROW_LIMIT) {
    rowsOmitted = dataRows.length - ROW_LIMIT;
    dataRows = dataRows.slice(0, ROW_LIMIT);
  }

  if (isWealthsimpleActivityReport(headers)) {
    return { ...parseWealthsimpleActivityReport(dataRows, headers, filename), rowsOmitted };
  }
  if (isWealthsimpleHoldingsReport(headers)) {
    return { ...parseWealthsimpleHoldingsReport(dataRows, headers, filename), rowsOmitted };
  }

  const broker = detectBroker(headers);
  const columnMap = autoMapColumns(headers, broker);
  const isHoldings = broker === 'unifolio_holdings' || (filename || '').toLowerCase().includes('holding') || (filename || '').toLowerCase().includes('position');

  let valid, errors, warnings;
  if (isHoldings) {
    ({ valid, errors, warnings } = parseHoldingsRows(dataRows, headers, columnMap));
  } else {
    ({ valid, errors, warnings } = parseRows(dataRows, headers, columnMap));
  }

  return { broker, headers, rawRows: dataRows, columnMap, valid, errors, warnings: warnings || [], rowsOmitted, isHoldings, headerRowIndex };
}

// ─── BROKER DISPLAY NAMES ─────────────────────────────────────

export const BROKER_LABELS = {
  wealthsimple: { name: 'Wealthsimple', logo: 'wealthsimple' },
  wealthsimple_holdings: { name: 'Wealthsimple Holdings Report', logo: 'wealthsimple' },
  wealthsimple_activity: { name: 'Wealthsimple Activity Export', logo: 'wealthsimple' },
  ibkr: { name: 'Interactive Brokers', logo: 'interactive-brokers' },
  ibkr_flex: { name: 'Interactive Brokers (Flex Query)', logo: 'interactive-brokers' },
  ibkr_activity_flex: { name: 'Interactive Brokers Activity Flex Report', logo: 'interactive-brokers' },
  questrade: { name: 'Questrade', logo: 'questrade' },
  unifolio: { name: 'Unifolio Transaction Template', logo: 'unifolio' },
  unifolio_holdings: { name: 'Unifolio Holdings Template', logo: 'unifolio' },
  td: { name: 'TD Direct Investing', logo: 'td' },
  generic: { name: 'Generic CSV', logo: 'generic' },
};

// ─── UNIFOLIO FIELD LABELS ────────────────────────────────────

export const FIELD_LABELS = {
  date: 'Date',
  settlementDate: 'Settlement Date',
  type: 'Transaction Type',
  ticker: 'Ticker',
  name: 'Asset Name',
  assetClass: 'Asset Class',
  quantity: 'Quantity',
  price: 'Price',
  grossAmount: 'Gross Amount',
  fees: 'Fees',
  netAmount: 'Net Amount',
  currency: 'Currency',
  account: 'Account',
  accountType: 'Account Type',
  institution: 'Institution',
  costBasis: 'Cost Basis',
  proceeds: 'Proceeds',
  realizedGL: 'Realized G/L',
  notes: 'Notes',
  avgPrice: 'Avg Price',
  marketValue: 'Market Value',
};
