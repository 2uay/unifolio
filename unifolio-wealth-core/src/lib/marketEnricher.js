import { safeNumber, safeDivide } from '@/lib/safeNum';
import { fetchValidatedPrices, fetchManyProfiles } from '@/lib/stockApi';

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Enriches an array of holdings with live market data (quotes and company
 * profiles). Fetches prices and profiles in parallel; falls back to
 * broker-provided values when the live data is unavailable or times out.
 *
 * @param {Array<Object>} holdings - Raw holding rows (already passed through
 *   withAliases / normalizeTransaction). Each row should have at minimum:
 *   `ticker`, `quantity`, `current_price`/`lastPrice`, `cost_basis`,
 *   `daily_pnl_amount`, `underlying_ticker`, `quote_symbol`.
 * @param {Object} [opts]
 * @param {Function} [opts.fetchQuotes] - Override for quote fetcher (used in tests).
 * @param {Function} [opts.fetchProfiles] - Override for profile fetcher (used in tests).
 * @returns {Promise<Array<Object>>} Holdings with added/updated fields:
 *   `current_price`, `lastPrice`, `market_value`, `marketValue`,
 *   `cost_basis`, `costBasis`, `unrealized_gain_loss_amount`, `unrealizedAmt`,
 *   `unrealized_gain_loss_percent`, `unrealizedPct`, `daily_pnl_amount`,
 *   `dailyPnl`, `daily_pnl_percent`, `dailyPct`, `price_source`,
 *   `valuation_status`, `quote_rejected`, `sector`, `industry`, `country`,
 *   `exchange`, `logo`, `market_cap`.
 */
export async function enrichHoldingsWithMarketData(
  holdings,
  { fetchQuotes = fetchValidatedPrices, fetchProfiles = fetchManyProfiles } = {}
) {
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
      withTimeout(fetchQuotes(activeTickers, holdings), 9000, 'Quote enrichment'),
      withTimeout(fetchProfiles(profileTickers), 9000, 'Profile enrichment').catch(err => {
        console.warn('[marketEnricher] Profile enrichment unavailable:', err?.message || err);
        return {};
      }),
    ]);
  } catch (error) {
    console.warn('[marketEnricher] Quote enrichment unavailable:', error?.message || error);
  }

  // Only apply profile fields when the broker didn't supply real data.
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
    const hasBrokerDaily = holding.daily_pnl_amount != null || holding.dailyPnl != null;
    const dailyPnl = quote?.previous_close
      ? (currentPrice - previousClose) * qty
      : hasBrokerDaily
        ? safeNumber(holding.daily_pnl_amount ?? holding.dailyPnl)
        : null;
    // Daily % is relative to yesterday's market value (HOLDINGS_MATH §10), not
    // cost basis — using cost basis distorts the % for any position whose price
    // has moved materially from cost.
    const prevDayValue = qty * previousClose;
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
      daily_pnl_percent: dailyPnl === null ? null : safeDivide(dailyPnl, prevDayValue) * 100,
      dailyPct: dailyPnl === null ? null : safeDivide(dailyPnl, prevDayValue) * 100,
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
