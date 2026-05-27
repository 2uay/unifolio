import React, { useMemo, useState } from 'react';
import {
  TrendingUp, AlertTriangle, Download,
  DollarSign, Receipt, FileText, ChevronDown, ChevronUp,
  Shield, Info, Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import PageBenefitsDialog from '@/components/shared/PageBenefitsDialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { calcTaxSummary, calcACBByTicker, exportT5008CSV } from '@/lib/taxEngine';
import { formatCurrency } from '@/components/shared/ValueDisplay';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';
import { useCurrency } from '@/lib/CurrencyContext';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import PortfolioLoadErrorState from '@/components/shared/PortfolioLoadErrorState';
import { Skeleton } from '@/components/ui/skeleton';

const CURRENT_YEAR = new Date().getFullYear();

const TAX_REPORT_BENEFITS = {
  title: 'Tax Report — what it does for you',
  benefits: [
    'A complete capital gains summary grouped by tax year, with net taxable gain, 50% inclusion amount, and dividend income all in one place.',
    'Adjusted Cost Base (ACB) tracking per ticker — every buy averaged in, every sell taken out, so you always know your real cost for CRA.',
    'T5008 CSV export pre-formatted for your accountant or for importing into tax software.',
    'Superficial-loss detection: flags positions where you sold at a loss and rebought within 30 days (CRA denies these losses).',
  ],
  howToUse: [
    'Check the summary cards at the top — net gain, dividends, sheltered amounts, and any superficial-loss flags.',
    'Expand the year sections to see individual positions and their gain/loss breakdown.',
    'Download the T5008 CSV for each year and share with your accountant.',
    'Review the ACB table to confirm your cost basis before filing.',
  ],
  whatItsFor: 'Giving you (and your accountant) a clear, structured view of the tax events in your portfolio — capital gains, dividends, and ACB — so filing takes minutes, not hours.',
  whoItsFor: 'Anyone with taxable (non-registered) accounts who has sold securities or received dividends. If everything you own is in a TFSA or RRSP, there is nothing to report here.',
};

function InfoBadge({ children }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-[hsl(var(--semantic-info)/0.28)] bg-[hsl(var(--semantic-info)/0.08)] px-3.5 py-2.5">
      <Info className="h-3.5 w-3.5 mt-0.5 text-[hsl(var(--semantic-info))] flex-shrink-0" />
      <p className="text-[11px] text-[hsl(var(--semantic-info))] leading-relaxed">{children}</p>
    </div>
  );
}

function StatCard({ label, value, sub, color, icon: Icon }) {
  return (
    <div className="glass-panel stat-card-hover rounded-xl p-4">
      <div className="flex items-center gap-2 mb-2">
        <Icon className={cn('h-4 w-4', color)} />
        <span className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium">{label}</span>
      </div>
      <p className={cn('text-2xl font-bold font-mono tabular-nums', color)}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

function YearSection({ data, privacyMode, realizedPositions, accounts }) {
  const [showGains, setShowGains] = useState(false);
  const [showDivs, setShowDivs] = useState(false);
  const PM = '••••••';

  const glColor = data.netTaxableGain >= 0 ? 'text-emerald-400' : 'text-red-400';

  return (
    <div className="glass-panel rounded-2xl overflow-hidden">
      <div className="px-5 py-4 hairline-b flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold text-foreground">{data.year}</span>
          {data.year === CURRENT_YEAR && (
            <span className="rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-semibold text-primary">Current Year</span>
          )}
        </div>
        <div className="flex flex-wrap gap-4 flex-1">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Net Capital G/L</p>
            <p className={cn('text-sm font-bold font-mono', glColor)}>
              {privacyMode ? PM : (data.netTaxableGain >= 0 ? '+' : '') + formatCurrency(data.netTaxableGain)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Taxable Inclusion (50%)</p>
            <p className="text-sm font-bold font-mono text-foreground">
              {privacyMode ? PM : formatCurrency(data.taxableInclusion)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Dividend Income</p>
            <p className="text-sm font-bold font-mono text-blue-400">
              {privacyMode ? PM : formatCurrency(data.dividendIncome)}
            </p>
          </div>
          {data.shelteredAmount > 0 && (
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Sheltered (TFSA/RRSP)</p>
              <p className="text-sm font-bold font-mono text-emerald-500">
                {privacyMode ? PM : formatCurrency(data.shelteredAmount)}
              </p>
            </div>
          )}
        </div>
        <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1.5" onClick={() => exportT5008CSV(realizedPositions, accounts)}>
          <Download className="h-3 w-3" /> T5008 CSV
        </Button>
      </div>

      <div className="divide-y divide-border/20">
        {/* Capital Gains/Losses */}
        {(data.taxableGains.length > 0 || data.taxableLosses.length > 0) && (
          <div>
            <button
              type="button"
              className="flex w-full items-center justify-between px-5 py-3 hover:bg-secondary/20 transition-colors"
              onClick={() => setShowGains(v => !v)}
            >
              <span className="text-xs font-semibold text-foreground">
                Capital Gains &amp; Losses ({data.taxableGains.length + data.taxableLosses.length} positions)
              </span>
              {showGains ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
            </button>
            {showGains && (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="bg-secondary/20 border-b border-border/20">
                      {['Ticker', 'Opened', 'Closed', 'Days', 'Cost Basis', 'Proceeds', 'Gain / Loss', 'Account'].map(h => (
                        <th key={h} className="px-4 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.taxableGains, ...data.taxableLosses].sort((a, b) => new Date(b.closeDate) - new Date(a.closeDate)).map((pos, i) => (
                      <tr key={i} className="border-b border-border/10 hover:bg-secondary/10">
                        <td className="px-4 py-2 font-mono font-semibold">{pos.ticker}</td>
                        <td className="px-4 py-2 text-muted-foreground">{pos.openDate}</td>
                        <td className="px-4 py-2 text-muted-foreground">{pos.closeDate}</td>
                        <td className="px-4 py-2 text-muted-foreground">{pos.holdingDays ?? '—'}</td>
                        <td className="px-4 py-2 font-mono">{privacyMode ? PM : formatCurrency(pos.costBasisBase ?? pos.costBasis)}</td>
                        <td className="px-4 py-2 font-mono">{privacyMode ? PM : formatCurrency(pos.proceedsBase ?? pos.proceeds)}</td>
                        <td className="px-4 py-2">
                          {(() => {
                            const gl = pos.realizedGLBase ?? pos.realizedGL;
                            return (
                              <span className={cn('font-mono font-bold', gl >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                                {privacyMode ? PM : (gl >= 0 ? '+' : '') + formatCurrency(gl)}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-2 text-muted-foreground">{pos.accountType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Dividends */}
        {data.dividendEntries.length > 0 && (
          <div>
            <button
              type="button"
              className="flex w-full items-center justify-between px-5 py-3 hover:bg-secondary/20 transition-colors"
              onClick={() => setShowDivs(v => !v)}
            >
              <span className="text-xs font-semibold text-foreground">
                Dividends &amp; Interest ({data.dividendEntries.length} entries)
              </span>
              {showDivs ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
            </button>
            {showDivs && (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="bg-secondary/20 border-b border-border/20">
                      {['Date', 'Type', 'Ticker', 'Amount', 'Currency', 'Account', 'Notes'].map(h => (
                        <th key={h} className="px-4 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.dividendEntries.sort((a, b) => new Date(b.date) - new Date(a.date)).map((d, i) => (
                      <tr key={i} className="border-b border-border/10 hover:bg-secondary/10">
                        <td className="px-4 py-2 text-muted-foreground">{d.date}</td>
                        <td className="px-4 py-2 text-blue-400">{d.type}</td>
                        <td className="px-4 py-2 font-mono">{d.ticker || '—'}</td>
                        <td className="px-4 py-2 font-mono font-semibold">{privacyMode ? PM : formatCurrency(d.amount)}</td>
                        <td className="px-4 py-2 text-muted-foreground">{d.currency}</td>
                        <td className="px-4 py-2 text-muted-foreground">{d.accountType}</td>
                        <td className="px-4 py-2 text-muted-foreground truncate max-w-[160px]">{d.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Superficial Loss Warnings */}
        {data.superficialWarnings.length > 0 && (
          <div className="px-5 py-3 bg-amber-500/5">
            {data.superficialWarnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                <p className="text-amber-400">{w.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ACBTable({ privacyMode, holdings, transactions }) {
  const [open, setOpen] = useState(false);
  const PM = '••••••';
  const acbData = useMemo(() => Object.values(calcACBByTicker(holdings, transactions)).filter(e => e.totalShares > 0 && e.acb > 0), [holdings, transactions]);

  return (
    <div className="glass-panel rounded-2xl overflow-hidden">
      <button
        type="button"
        className="flex w-full items-center gap-2.5 px-5 py-4 text-left hover:bg-secondary/20 transition-colors"
        onClick={() => setOpen(v => !v)}
      >
        <Receipt className="h-4 w-4 text-muted-foreground" />
        <span className="flex-1 text-sm font-semibold text-foreground">Adjusted Cost Base (ACB) by Ticker</span>
        {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>
      {open && (
        <div className="border-t border-border/30">
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="bg-secondary/20 border-b border-border/20">
                  {['Ticker', 'Total Shares', 'Total Cost', 'ACB / Share', 'Purchase Lots'].map(h => (
                    <th key={h} className="px-4 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {acbData.map(entry => (
                  <tr key={entry.ticker} className="border-b border-border/10 hover:bg-secondary/10">
                    <td className="px-4 py-2 font-mono font-semibold">{entry.ticker}</td>
                    <td className="px-4 py-2 font-mono">{entry.totalShares.toFixed(4)}</td>
                    <td className="px-4 py-2 font-mono">{privacyMode ? PM : formatCurrency(entry.totalCost)}</td>
                    <td className="px-4 py-2 font-mono font-semibold">{privacyMode ? PM : formatCurrency(entry.acb)}</td>
                    <td className="px-4 py-2 text-muted-foreground">{entry.lots.length} lots</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TaxReport({ embedded = false } = {}) {
  const { privacyMode } = usePrivacy();
  const { convert, displayCurrency } = useCurrency();
  const { accounts, transactions, holdings, realizedPositions, isEmptyPortfolio, isLoadingPortfolio, loadError, refreshPortfolioData } = usePortfolioData();
  const PM = '••••••';

  // Tax totals must be summed in a single currency. `convert` translates each
  // gain/dividend from its native currency to the user's display currency so
  // USD and CAD amounts are no longer added as if equal (see taxEngine.js).
  const taxSummary = useMemo(
    () => calcTaxSummary(realizedPositions, transactions, accounts, {
      fx: (amount, fromCurrency) => convert(amount, fromCurrency),
      baseCurrency: displayCurrency,
    }),
    [realizedPositions, transactions, accounts, convert, displayCurrency],
  );
  const currentYear = taxSummary.find(d => d.year === CURRENT_YEAR);

  const totalNetGL = taxSummary.reduce((s, d) => s + d.netTaxableGain, 0);
  const totalDivs = taxSummary.reduce((s, d) => s + d.dividendIncome, 0);
  const totalSheltered = taxSummary.reduce((s, d) => s + d.shelteredAmount, 0);
  const allWarnings = taxSummary.flatMap(d => d.superficialWarnings);

  if (isLoadingPortfolio) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Tax Report"
          description="Capital gains, dividend income, ACB tracking, and superficial loss detection."
        />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-card rounded-xl border border-border p-4 space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-32" />
            </div>
          ))}
        </div>
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Tax Report"
          description="Capital gains, dividend income, ACB tracking, and superficial loss detection."
        />
        <PortfolioLoadErrorState onRetry={refreshPortfolioData} />
      </div>
    );
  }

  if (isEmptyPortfolio) {
    return (
      <div className="space-y-4">
        {!embedded && <PageHeader
          title="Tax Report"
          description="Capital gains, dividend income, ACB tracking, and superficial loss detection."
          actions={<PageBenefitsDialog {...TAX_REPORT_BENEFITS} />}
        />}
        <div className="rounded-2xl border border-border/40 bg-card/40 backdrop-blur-sm p-10 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-muted/60 flex items-center justify-center">
            <Receipt className="w-6 h-6 text-muted-foreground" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">No transactions yet</h3>
            <p className="text-sm text-muted-foreground mt-1 max-w-sm">
              Import a CSV or connect Plaid to generate your T5008 and capital-gains summary.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 justify-center">
            <Button asChild size="sm">
              <Link to="/import"><Upload className="w-4 h-4 mr-1.5" />Import CSV</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/import?tab=plaid">Connect Plaid</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!embedded && <PageHeader
        title="Tax Report"
        description="Capital gains, dividend income, ACB tracking, and superficial loss detection."
        actions={<PageBenefitsDialog {...TAX_REPORT_BENEFITS} />}
      />}

      <InfoBadge>
        This report is for informational purposes only and is based on your portfolio data. Consult a tax professional for filing. Canadian tax rules are applied (50% capital gains inclusion, ACB, superficial loss rule).
      </InfoBadge>

      {/* Summary stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="All-Time Net Gain"
          value={privacyMode ? PM : (totalNetGL >= 0 ? '+' : '') + formatCurrency(totalNetGL)}
          sub={`${(totalNetGL * 0.5).toFixed(2)} taxable inclusion`}
          color={totalNetGL >= 0 ? 'text-emerald-400' : 'text-red-400'}
          icon={TrendingUp}
        />
        <StatCard
          label="Dividend Income"
          value={privacyMode ? PM : formatCurrency(totalDivs)}
          sub="Across all taxable accounts"
          color="text-blue-400"
          icon={DollarSign}
        />
        <StatCard
          label="TFSA/RRSP Sheltered"
          value={privacyMode ? PM : formatCurrency(totalSheltered)}
          sub="No tax reporting required"
          color="text-emerald-500"
          icon={Shield}
        />
        <StatCard
          label="Superficial Losses"
          value={allWarnings.length}
          sub={allWarnings.length > 0 ? 'Potential disallowed losses' : 'None detected'}
          color={allWarnings.length > 0 ? 'text-amber-400' : 'text-muted-foreground'}
          icon={AlertTriangle}
        />
      </div>

      {/* ACB Section */}
      <ACBTable privacyMode={privacyMode} holdings={holdings} transactions={transactions} />

      {/* Per-year sections */}
      {taxSummary.length === 0 ? (
        <div className="glass-panel rounded-2xl px-6 py-12 text-center">
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FileText className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-foreground">No realized positions yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground leading-relaxed">
            Import transactions or close positions to generate capital gains, dividend, and ACB reporting.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {taxSummary.map(data => (
            <YearSection key={data.year} data={data} privacyMode={privacyMode} realizedPositions={realizedPositions} accounts={accounts} />
          ))}
        </div>
      )}
    </div>
  );
}
