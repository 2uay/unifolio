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
