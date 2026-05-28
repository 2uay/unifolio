import { useState, useMemo, useCallback } from 'react';
import { safeNumber, safeDivide } from '@/lib/safeNum';

// Exported for unit testing.

// Filters to active (qty > 0) holdings, and optionally by a date snapshot.
// When a date is provided, only holdings with a purchase on or before that date
// are shown (historical snapshot mode).
export function filterHoldingsByDate(allHoldings, dateFilter) {
  const activeHoldings = allHoldings.filter(h => h.quantity > 0);
  if (!dateFilter?.start || dateFilter.preset === 'current') return activeHoldings;
  const asOf = new Date(dateFilter.end || dateFilter.start);
  return activeHoldings.filter(h => {
    if (!h.purchase_history?.length) return false;
    return h.purchase_history.some(p => new Date(p.date) <= asOf);
  });
}

// Sort comparator for all fields that do NOT require heatmap enrichment or
// context functions (institution/account). Those fields are handled by
// filteredCurrent in Holdings.jsx after enrichment.
export function sortHoldings(holdings, sortField, sortDir) {
  return [...holdings].sort((a, b) => {
    let aVal, bVal;
    switch (sortField) {
      case 'ticker': aVal = a.ticker ?? ''; bVal = b.ticker ?? ''; break;
      case 'company': aVal = a.name ?? ''; bVal = b.name ?? ''; break;
      case 'price': case 'lastPrice': aVal = safeNumber(a.lastPrice); bVal = safeNumber(b.lastPrice); break;
      case 'quantity': case 'position': aVal = safeNumber(a.position); bVal = safeNumber(b.position); break;
      case 'marketValue': aVal = safeNumber(a.lastPrice) * safeNumber(a.position); bVal = safeNumber(b.lastPrice) * safeNumber(b.position); break;
      case 'nativeMarketValue': aVal = safeNumber(a.market_value ?? a.marketValue); bVal = safeNumber(b.market_value ?? b.marketValue); break;
      case 'avgPrice': aVal = safeNumber(a.average_price ?? a.avgPrice); bVal = safeNumber(b.average_price ?? b.avgPrice); break;
      case 'costBasis': aVal = safeNumber(a.average_price ?? a.avgPrice) * safeNumber(a.position); bVal = safeNumber(b.average_price ?? b.avgPrice) * safeNumber(b.position); break;
      case 'dailyPnl': aVal = safeNumber(a.dailyPnl); bVal = safeNumber(b.dailyPnl); break;
      case 'dailyPnlPct': aVal = safeNumber(a.daily_pnl_percent ?? a.dailyPct); bVal = safeNumber(b.daily_pnl_percent ?? b.dailyPct); break;
      case 'unrealizedGain': case 'unrealized': aVal = safeNumber(a.unrealized_gain_loss_amount ?? a.unrealizedAmt); bVal = safeNumber(b.unrealized_gain_loss_amount ?? b.unrealizedAmt); break;
      case 'unrealizedGainPct': aVal = safeNumber(a.unrealized_gain_loss_percent ?? a.unrealizedPct); bVal = safeNumber(b.unrealized_gain_loss_percent ?? b.unrealizedPct); break;
      case 'realizedGain': aVal = safeNumber(a.realized_gain_loss_amount); bVal = safeNumber(b.realized_gain_loss_amount); break;
      case 'currency': aVal = a.currency ?? ''; bVal = b.currency ?? ''; break;
      case 'assetClass': aVal = (a.asset_class ?? a.assetClass ?? ''); bVal = (b.asset_class ?? b.assetClass ?? ''); break;
      case 'sector': aVal = a.sector ?? ''; bVal = b.sector ?? ''; break;
      case 'country': aVal = a.country ?? ''; bVal = b.country ?? ''; break;
      case 'exchange': aVal = a.exchange ?? ''; bVal = b.exchange ?? ''; break;
      // Fields that need enrichment/context fall through to ticker — handled by
      // filteredCurrent in Holdings.jsx after heatmap enrichment.
      default: aVal = a.ticker ?? ''; bVal = b.ticker ?? '';
    }
    if (typeof aVal === 'string') return sortDir === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    return sortDir === 'asc' ? (aVal ?? 0) - (bVal ?? 0) : (bVal ?? 0) - (aVal ?? 0);
  });
}

/**
 * Manages Holdings page filter/sort state and computes the pre-filtered,
 * pre-sorted holding list that Holdings.jsx further enriches for display.
 *
 * @param {Array} holdings - Raw holdings from PortfolioDataContext
 * @param {Object} liveHoldings - Live price map from LiveDataContext (ticker → data)
 * @returns {{
 *   baseHoldings: Array,
 *   liveUpdatedBaseHoldings: Array,
 *   filteredHoldings: Array,
 *   sortField: string,
 *   sortDir: string,
 *   setSort: (field: string) => void,
 *   dateFilter: Object,
 *   setDateFilter: Function,
 *   searchQuery: string,
 *   setSearchQuery: Function,
 *   showZeroPositions: boolean,
 *   setShowZeroPositions: Function,
 * }}
 */
export function useHoldingsFilter(holdings, liveHoldings) {
  const [sortField, setSortField] = useState('marketValue');
  const [sortDir, setSortDir] = useState('desc');
  const [dateFilter, setDateFilter] = useState({ preset: 'current', start: null, end: null, label: 'Current' });
  const [searchQuery, setSearchQuery] = useState('');
  const [showZeroPositions, setShowZeroPositions] = useState(false);

  const setSort = useCallback((field) => {
    setSortField(prev => {
      if (prev === field) {
        setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        return prev;
      }
      setSortDir('asc');
      return field;
    });
  }, []);

  const baseHoldings = useMemo(
    () => filterHoldingsByDate(holdings, dateFilter),
    [holdings, dateFilter],
  );

  const liveUpdatedBaseHoldings = useMemo(() => {
    return baseHoldings.map(holding => {
      const ticker = holding.quote_symbol || holding.ticker;
      const liveData = liveHoldings[ticker];
      const livePrice = liveData?.price;

      if (!livePrice) return holding;

      const quantity = safeNumber(holding.quantity ?? holding.position ?? 0);
      const avgPrice = safeNumber(holding.average_price ?? holding.avgPrice ?? livePrice);
      const costBasis = safeNumber(holding.cost_basis ?? holding.costBasis ?? (quantity * avgPrice));
      const oldPrice = safeNumber(holding.current_price ?? holding.lastPrice ?? 0);

      const newMarketValue = quantity * livePrice;
      const newUnrealizedGainLoss = newMarketValue - costBasis;
      const newUnrealizedGainLossPercent = safeDivide(newUnrealizedGainLoss, costBasis) * 100;
      const previousClose = safeNumber(liveData?.previousClose ?? liveData?.previous_close, oldPrice);
      const priceChange = livePrice - previousClose;
      const newDailyPnl = priceChange * quantity;
      const newDailyPnlPercent = safeDivide(newDailyPnl, quantity * previousClose) * 100;

      return {
        ...holding,
        current_price: livePrice,
        lastPrice: livePrice,
        market_value: newMarketValue,
        marketValue: newMarketValue,
        unrealized_gain_loss_amount: newUnrealizedGainLoss,
        unrealizedAmt: newUnrealizedGainLoss,
        unrealized_gain_loss_percent: newUnrealizedGainLossPercent,
        unrealizedPct: newUnrealizedGainLossPercent,
        daily_pnl_amount: newDailyPnl,
        dailyPnl: newDailyPnl,
        daily_pnl_percent: newDailyPnlPercent,
        dailyPct: newDailyPnlPercent,
        sparkline: liveData?.sparkline || holding.sparkline,
        price_source: liveData?.priceSource ?? holding.price_source,
        valuation_status: liveData?.valuationStatus ?? holding.valuation_status,
      };
    });
  }, [baseHoldings, liveHoldings]);

  const filteredHoldings = useMemo(() => {
    let result = liveUpdatedBaseHoldings;

    if (!showZeroPositions) {
      result = result.filter(h => (h.quantity ?? 0) > 0);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter(h =>
        (h.ticker ?? '').toLowerCase().includes(q) ||
        (h.name ?? '').toLowerCase().includes(q),
      );
    }

    return sortHoldings(result, sortField, sortDir);
  }, [liveUpdatedBaseHoldings, showZeroPositions, searchQuery, sortField, sortDir]);

  return {
    baseHoldings,
    liveUpdatedBaseHoldings,
    filteredHoldings,
    sortField,
    sortDir,
    setSort,
    dateFilter,
    setDateFilter,
    searchQuery,
    setSearchQuery,
    showZeroPositions,
    setShowZeroPositions,
  };
}
