import React, { useMemo } from 'react';
import { formatCurrency, PnlValue, StatCard } from '@/components/shared/ValueDisplay';
import { safeNumber, safeDivide, safeArray } from '@/lib/safeNum';
import PageHeader from '@/components/shared/PageHeader';
import PortfolioChart from '@/components/performance/PortfolioChart';
import MonthlyReturnsTable from '@/components/performance/MonthlyReturnsTable';
import { TrendingUp, BarChart3, Calendar } from 'lucide-react';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';
import { useCurrency } from '@/lib/CurrencyContext';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import { Skeleton } from '@/components/ui/skeleton';
import PortfolioLoadErrorState from '@/components/shared/PortfolioLoadErrorState';
import { computeTwrSeries } from '@/lib/portfolioEngine';

export default function Performance() {
  const { convert, displayCurrency } = useCurrency();
  const { privacyMode } = usePrivacy();
  const { holdings, accounts, portfolioSnapshots, getInstitutionForAccount, isEmptyPortfolio, isLoadingPortfolio, loadError, refreshPortfolioData } = usePortfolioData();
  const PM = '••••••';

  const snapshots = safeArray(portfolioSnapshots);
  const startValue = safeNumber(snapshots[0]?.value, 0);
  const endValue = safeNumber(snapshots[snapshots.length - 1]?.value, 0);
  // Time-weighted return — strips deposits/withdrawals so this is the
  // investment-only return, directly comparable to S&P over the window.
  const totalReturn = useMemo(() => {
    const twr = computeTwrSeries(snapshots);
    return safeNumber(twr[twr.length - 1]?.twr_pct, 0);
  }, [snapshots]);

  // Portfolio totals converted to display currency
  const totals = useMemo(() => {
    const activeHoldings = holdings.filter(h => h.quantity > 0);
    let totalRealizedGain = 0, totalUnrealizedGain = 0;
    activeHoldings.forEach(h => {
      const cur = h.currency || 'USD';
      totalRealizedGain += convert(safeNumber(h.realized_gain_loss_amount), cur);
      totalUnrealizedGain += convert(safeNumber(h.unrealized_gain_loss_amount), cur);
    });
    return { totalRealizedGain, totalUnrealizedGain };
  }, [holdings, convert, displayCurrency]);

  const accountPerf = useMemo(() => accounts.map(acc => {
    const nativeCurrency = acc.base_currency || 'CAD';
    const accHoldings = holdings.filter(h => (h.account_id ?? h.accountId) === acc.id && h.quantity > 0);
    const nativeValue = accHoldings.reduce((sum, h) => sum + safeNumber(h.market_value), 0) + safeNumber(acc.cash_balance);
    const unrealized  = accHoldings.reduce((sum, h) => sum + convert(safeNumber(h.unrealized_gain_loss_amount), h.currency || 'USD'), 0);
    const costBasis   = accHoldings.reduce((sum, h) => sum + safeNumber(h.cost_basis), 0);
    const inst = getInstitutionForAccount(acc.id);
    return {
      type: acc.account_type ?? acc.type,
      instName: inst?.name || '',
      value: convert(nativeValue, nativeCurrency),
      unrealized,
      returnPct: safeDivide(unrealized, convert(costBasis, 'USD')) * 100,
    };
  }).filter(a => a.value > 0).sort((a, b) => b.value - a.value), [accounts, holdings, getInstitutionForAccount, convert, displayCurrency]);

  if (isLoadingPortfolio) {
    return (
      <div className="space-y-6">
        <PageHeader title="Performance" description="Track your portfolio returns over time" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-card rounded-xl border border-border p-4 space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-32" />
            </div>
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
        <div className="grid lg:grid-cols-2 gap-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Performance" description="Track your portfolio returns over time" />
        <PortfolioLoadErrorState onRetry={refreshPortfolioData} />
      </div>
    );
  }

  if (isEmptyPortfolio) {
    return (
      <div className="space-y-6">
        <PageHeader title="Performance" description="Track your portfolio returns over time" />
        <div className="glass-panel rounded-2xl p-12 text-center">
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <BarChart3 className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-foreground">No closed positions yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground leading-relaxed">
            Realized P&amp;L and performance metrics appear once you have sell transactions recorded.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Performance" description="Track your portfolio returns over time" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard title="Total Return" value={<PnlValue value={totalReturn} isCurrency={false} className="text-xl md:text-2xl font-bold" />} icon={TrendingUp} sensitive={false} />
        <StatCard title={`Realized Gains (${displayCurrency})`} value={<PnlValue value={totals.totalRealizedGain} className="text-xl md:text-2xl font-bold" />} icon={BarChart3} />
        <StatCard title={`Unrealized Gains (${displayCurrency})`} value={<PnlValue value={totals.totalUnrealizedGain} className="text-xl md:text-2xl font-bold" />} icon={TrendingUp} />
        <StatCard title="Period Start" value={privacyMode ? PM : formatCurrency(startValue)} icon={Calendar} subtitle={privacyMode ? undefined : `→ ${formatCurrency(endValue)}`} sensitive={false} />
      </div>

      {/* Advanced Portfolio Chart */}
      <PortfolioChart />

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {/* Monthly Returns Table */}
        <MonthlyReturnsTable />

        {/* Performance by Account */}
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="px-4 py-3 hairline-b">
            <h2 className="text-[11px] font-semibold text-muted-foreground/80 uppercase tracking-wider">Performance by Account</h2>
          </div>
          {accountPerf.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-xs text-muted-foreground/60">No account performance to show yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/40">
              {accountPerf.map((acc, i) => (
                <div key={i} className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-accent/8 transition-colors">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">{acc.type}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{acc.instName}</p>
                    <p className="text-[11px] text-muted-foreground/60 mt-0.5 font-mono tabular-nums">{privacyMode ? PM : formatCurrency(acc.value)}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <PnlValue value={acc.unrealized} className="text-sm" />
                    <PnlValue value={acc.returnPct} isCurrency={false} className="text-xs block mt-0.5" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
