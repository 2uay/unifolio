import React, { createContext, useContext, useState, useCallback, useEffect, useRef, useReducer } from 'react';
import { simulatePriceMovement, simulateProbabilityMovement, isMarketOpen } from '@/lib/globalSimulationEngine';
import { safeNumber } from '@/lib/safeNum';
import { supabase } from '@/lib/supabaseClient';
import { fetchValidatedPrices, getCacheAge } from '@/lib/stockApi';
import { rawHoldings, watchlist, assets } from '@/lib/sampleData';
import { useAuth } from '@/lib/AuthContext';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import { reportError } from '@/lib/reportError';
import { toast } from '@/components/ui/use-toast';

const LiveDataContext = createContext(null);

const initialLiveState = {
  liveHoldings: {},
  livePredictionMarkets: {},
  lastUpdateTime: Date.now(),
};

function liveStateReducer(state, action) {
  switch (action.type) {
    case 'UPDATE_ALL':
      return {
        liveHoldings: action.computeHoldings(state.liveHoldings),
        livePredictionMarkets: action.computeMarkets(state.livePredictionMarkets),
        lastUpdateTime: Date.now(),
      };
    case 'PRICES_BATCH':
      return {
        ...state,
        liveHoldings: action.compute(state.liveHoldings),
      };
    case 'PRUNE_TICKERS':
      return {
        ...state,
        liveHoldings: Object.fromEntries(
          Object.entries(state.liveHoldings).filter(([t]) => action.keep.has(t))
        ),
      };
    default:
      return state;
  }
}

export function LiveDataProvider({ children }) {
  const { isDemoMode } = useAuth();
  const { holdings: portfolioHoldings, isSample, source } = usePortfolioData();
  const [liveDataEnabled, setLiveDataEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [liveState, dispatch] = useReducer(liveStateReducer, initialLiveState);
  const { liveHoldings, livePredictionMarkets, lastUpdateTime } = liveState;
  const [refreshCounter, setRefreshCounter] = useState(0);

  const timerRef = useRef(null);
  const tickersRef = useRef(new Map()); // ticker -> { assetClass, basePrice }
  const marketsRef = useRef(new Map()); // market_id -> { assetType, baseProb }
  const marketOpenRef = useRef(isMarketOpen());
  const realPricesRef = useRef({}); // ticker -> { current_price, previous_close, ... }
  const [apiPricesLoaded, setApiPricesLoaded] = useState(false);
  const [apiLastFetched, setApiLastFetched] = useState(getCacheAge());

  // Tickers registered after the main portfolioHoldings fetch that need their own price fetch
  const pendingTickersRef = useRef(new Set());
  const pendingDebounceRef = useRef(null);
  const [pendingVersion, setPendingVersion] = useState(0);

  // Register a stock/ETF/crypto holding
  const registerTicker = useCallback((ticker, assetClass = 'stock') => {
    if (!ticker) return;
    if (!tickersRef.current.has(ticker)) {
      tickersRef.current.set(ticker, { assetClass });
      // Ticker is genuinely new — if not yet fetched, queue a late price fetch
      if (!realPricesRef.current[ticker]) {
        pendingTickersRef.current.add(ticker);
        if (pendingDebounceRef.current) clearTimeout(pendingDebounceRef.current);
        pendingDebounceRef.current = setTimeout(() => setPendingVersion(v => v + 1), 200);
      }
    }
  }, []);

  // Register a prediction market
  const registerPredictionMarket = useCallback((marketId, assetType = 'prediction_market') => {
    if (!marketId) return;
    if (!marketsRef.current.has(marketId)) {
      marketsRef.current.set(marketId, { assetType });
    }
  }, []);

  // Get live price for a ticker (with fallback)
  const getLivePrice = useCallback((ticker, fallbackPrice = 0) => {
    if (!liveDataEnabled) return fallbackPrice;
    return liveHoldings[ticker]?.price ?? fallbackPrice;
  }, [liveDataEnabled, liveHoldings]);

  // Get live probability for a prediction market
  const getLiveProbability = useCallback((marketId, fallbackProb = 0.5) => {
    if (!liveDataEnabled) return fallbackProb;
    return livePredictionMarkets[marketId]?.probability ?? fallbackProb;
  }, [liveDataEnabled, livePredictionMarkets]);

  // Update all holdings and markets — one dispatch, one re-render
  const updateAllLiveData = useCallback(() => {
    const marketNowOpen = isMarketOpen();
    marketOpenRef.current = marketNowOpen;
    const shouldSimulate = isSample || isDemoMode || source === 'sample';

    dispatch({
      type: 'UPDATE_ALL',
      computeHoldings: (prev) => {
        const next = { ...prev };
        tickersRef.current.forEach((config, ticker) => {
          const current = prev[ticker];
          const currentPrice = current?.price
            || realPricesRef.current[ticker]?.current_price
            || assets[ticker]?.current_price
            || 100;
          const assetClass = config.assetClass || 'stock';

          if (!shouldSimulate) {
            const apiPrice = realPricesRef.current[ticker]?.current_price;
            const stablePrice = apiPrice || current?.price || currentPrice;
            next[ticker] = {
              price: stablePrice,
              sparkline: apiPrice ? [...(current?.sparkline || []).slice(-99), stablePrice] : (current?.sparkline || []),
              lastUpdate: Date.now(),
              previousClose: realPricesRef.current[ticker]?.previous_close,
              priceSource: realPricesRef.current[ticker]?.price_source || (apiPrice ? 'api' : 'broker'),
              valuationStatus: realPricesRef.current[ticker]?.valuation_status,
            };
            return;
          }

          // Keep exchange-traded assets fixed while markets are closed. Imported
          // portfolios should reflect trusted broker/API closes, not movement.
          if (!marketNowOpen && ['stock', 'etf'].includes(assetClass)) {
            next[ticker] = {
              price: currentPrice,
              sparkline: (current?.sparkline || []).slice(-99),
              lastUpdate: Date.now(),
              priceSource: current?.priceSource || realPricesRef.current[ticker]?.price_source || 'market_closed',
            };
            return;
          }

          const newPrice = simulatePriceMovement(currentPrice, ticker, assetClass);
          const sparkline = current?.sparkline || [];
          next[ticker] = {
            price: newPrice,
            sparkline: [...sparkline.slice(-99), newPrice],
            lastUpdate: Date.now(),
          };
        });
        return next;
      },
      computeMarkets: (prev) => {
        const next = { ...prev };
        marketsRef.current.forEach((config, marketId) => {
          const current = prev[marketId];
          const currentProb = current?.probability || 0.5;
          const newProb = simulateProbabilityMovement(currentProb, marketId);
          next[marketId] = {
            probability: newProb,
            price: newProb,
            lastUpdate: Date.now(),
          };
        });
        return next;
      },
    });
  }, [isDemoMode, isSample, source]);

  // Load live data preference from profile
  useEffect(() => {
    const loadLiveDataFromProfile = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data } = await supabase.from('user_profiles').select('simulated_live_data_enabled').eq('user_id', user.id).single();
          setLiveDataEnabled(data?.simulated_live_data_enabled !== false);
        }
      } catch (err) { reportError('LiveDataContext.loadProfile', err); }
      setIsLoading(false);
    };
    loadLiveDataFromProfile();
  }, []);

  // Fetch real prices from Finnhub/Yahoo-backed data source and seed liveHoldings immediately.
  useEffect(() => {
    const importedRows = (portfolioHoldings || [])
      .filter(h => safeNumber(h.quantity ?? h.position) > 0)
      .filter(h => h.ticker);
    const importedTickers = importedRows.map(h => h.quote_symbol || h.quoteSymbol || h.ticker);
    const allTickers = (isSample || isDemoMode || source === 'sample')
      ? [
          ...(rawHoldings || []).map(h => h.ticker),
          ...(watchlist || []).map(w => w.ticker),
        ]
      : importedTickers;
    const unique = [...new Set(allTickers.filter(Boolean))];
    tickersRef.current = new Map(unique.map(ticker => {
      const imported = importedRows.find(h => h.ticker === ticker);
      const importedByQuote = importedRows.find(h => (h.quote_symbol || h.quoteSymbol || h.ticker) === ticker);
      return [ticker, { assetClass: importedByQuote?.asset_class ?? importedByQuote?.assetClass ?? imported?.asset_class ?? imported?.assetClass ?? 'stock' }];
    }));
    realPricesRef.current = {};
    setApiPricesLoaded(false);
    const keepSet = new Set(unique);
    dispatch({ type: 'PRUNE_TICKERS', keep: keepSet });
    if (unique.length === 0) return;

    const pricePromise = (isSample || isDemoMode || source === 'sample')
      ? fetchValidatedPrices(unique)
      : fetchValidatedPrices(unique, importedRows);

    pricePromise.then(prices => {
      if (Object.keys(prices).length === 0) return;
      realPricesRef.current = prices;

      // Seed liveHoldings with all real prices in a single dispatch — one re-render
      dispatch({
        type: 'PRICES_BATCH',
        compute: (prev) => {
          const next = { ...prev };
          Object.entries(prices).forEach(([ticker, data]) => {
            const existing = next[ticker];
            if (!existing || source !== 'sample') {
              next[ticker] = {
                price: data.current_price,
                sparkline: existing?.sparkline || [],
                lastUpdate: Date.now(),
                previousClose: data.previous_close,
                priceSource: data.price_source,
                valuationStatus: data.valuation_status,
              };
            }
          });
          return next;
        },
      });

      setApiPricesLoaded(Object.values(prices).some(data => ['yahoo', 'finnhub'].includes(data.price_source)));
      setApiLastFetched(Date.now());
    }).catch(err => {
      reportError('LiveDataContext.stockApiFetch', err);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portfolioHoldings, isDemoMode, isSample, source, refreshCounter]);

  // Fetch real prices for tickers registered via registerTicker after the main portfolioHoldings fetch
  useEffect(() => {
    if (pendingTickersRef.current.size === 0) return;
    if (isSample || isDemoMode || source === 'sample') {
      pendingTickersRef.current.clear();
      return;
    }
    const tickers = [...pendingTickersRef.current];
    pendingTickersRef.current.clear();

    fetchValidatedPrices(tickers).then(prices => {
      if (Object.keys(prices).length === 0) return;
      Object.assign(realPricesRef.current, prices);
      dispatch({
        type: 'PRICES_BATCH',
        compute: (prev) => {
          const next = { ...prev };
          Object.entries(prices).forEach(([ticker, data]) => {
            next[ticker] = {
              price: data.current_price,
              sparkline: prev[ticker]?.sparkline || [],
              lastUpdate: Date.now(),
              previousClose: data.previous_close,
              priceSource: data.price_source,
              valuationStatus: data.valuation_status,
            };
          });
          return next;
        },
      });
      setApiLastFetched(Date.now());
    }).catch(err => {
      reportError('LiveDataContext.lateTicker', err);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVersion, isDemoMode, isSample, source]);

  // Handle setLiveDataEnabled with profile update
  const setLiveDataEnabledWithSync = useCallback(async (enabled) => {
    setLiveDataEnabled(enabled);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('user_profiles').upsert({ user_id: user.id, simulated_live_data_enabled: enabled, updated_at: new Date().toISOString() });
      }
    } catch (err) {
      reportError('LiveDataContext.profileSync', err);
      toast({ title: 'Live data preference not saved', description: 'Your setting was applied locally but could not be persisted.', variant: 'destructive' });
    }
  }, []);

   // Main update loop
  useEffect(() => {
    if (!liveDataEnabled) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const scheduleNextUpdate = () => {
      if (tickersRef.current.size > 0 || marketsRef.current.size > 0) {
        updateAllLiveData();
      }
      // Vary update interval for organic feel: 500-1500ms
      const interval = 500 + Math.random() * 1000;
      timerRef.current = setTimeout(scheduleNextUpdate, interval);
    };

    scheduleNextUpdate();

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [liveDataEnabled, updateAllLiveData]);

  const refreshLiveData = useCallback(() => setRefreshCounter(c => c + 1), []);

  const value = {
    liveDataEnabled,
    setLiveDataEnabled: setLiveDataEnabledWithSync,
    getLivePrice,
    getLiveProbability,
    registerTicker,
    registerPredictionMarket,
    liveHoldings,
    livePredictionMarkets,
    lastUpdateTime,
    isMarketOpen: marketOpenRef.current,
    apiPricesLoaded,
    apiLastFetched,
    realPrices: realPricesRef.current,
    refreshLiveData,
  };

  return (
    <LiveDataContext.Provider value={value}>
      {children}
    </LiveDataContext.Provider>
  );
}

export function useLiveData() {
  const ctx = useContext(LiveDataContext);
  if (!ctx) throw new Error('useLiveData must be used inside LiveDataProvider');
  return ctx;
}
