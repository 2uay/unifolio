import React, { useState, useMemo, useEffect } from 'react';
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid
} from 'recharts';
import { safeNumber, safeArray, safeDivide } from '@/lib/safeNum';
import { formatCurrency } from '@/components/shared/ValueDisplay';
import { cn } from '@/lib/utils';
import { AlertTriangle, Calendar } from 'lucide-react';
import { useCurrency } from '@/lib/CurrencyContext';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';
import { useTheme } from '@/lib/ThemeContext';
import { CustomLineTooltip } from '@/lib/chartTooltip';
import { usePortfolioData } from '@/lib/PortfolioDataContext';

// The Dashboard chart shows the user's own portfolio only — benchmark
// comparison lives exclusively on the Performance page (shown there as
// % return, never raw $).

const PERIODS = ['1W', '1M', '3M', '6M', 'YTD', '1Y', 'ALL', 'Custom'];

// Return filtered snapshot array for a given period + custom date range
function filterSnapshots(allSnaps, period, customFrom, customTo) {
  if (!allSnaps.length) return allSnaps;
  if (period === 'ALL') return allSnaps;
  if (period === 'Custom') {
    return allSnaps.filter(s =>
      (!customFrom || s.date >= customFrom) && (!customTo || s.date <= customTo)
    );
  }
  if (period === 'YTD') {
    const ytd = `${new Date().getFullYear()}-01-01`;
    const filtered = allSnaps.filter(s => s.date >= ytd);
    return filtered.length ? filtered : allSnaps.slice(-30);
  }
  const days = { '1W': 7, '1M': 30, '3M': 90, '6M': 180, '1Y': 365 }[period] || 365;
  return allSnaps.slice(-days);
}

// Minimal styled date input for dark theme
function DateInput({ label, value, onChange, min, max }) {
  return (
    <label className="flex items-center gap-1.5">
      <span className="text-[10px] text-muted-foreground whitespace-nowrap">{label}</span>
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={e => onChange(e.target.value)}
        className="text-xs bg-secondary border border-border rounded-md px-2 py-1 text-foreground focus:outline-none focus:border-primary/60 [color-scheme:dark] cursor-pointer"
      />
    </label>
  );
}

export default function DashboardPortfolioChart() {
  const { displayCurrency, isSample, convert } = useCurrency();
  const { privacyMode } = usePrivacy();
  const { chartColors } = useTheme();
  const { portfolioSnapshots } = usePortfolioData();
  const [period, setPeriod] = useState('1Y');
  const [viewMode, setViewMode] = useState('dollar');

  const allSnapshots = useMemo(() => safeArray(portfolioSnapshots), [portfolioSnapshots]);
  const dataMin = allSnapshots[0]?.date || '';
  const dataMax = allSnapshots[allSnapshots.length - 1]?.date || '';

  // Custom date range state — seed from data bounds; update when snapshots arrive
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  useEffect(() => {
    if (dataMin) setCustomFrom(prev => prev || dataMin);
    if (dataMax) setCustomTo(prev => prev || dataMax);
  }, [dataMin, dataMax]);

  const baseSnapshots = useMemo(
    () => filterSnapshots(allSnapshots, period, customFrom, customTo),
    [allSnapshots, period, customFrom, customTo]
  );

  const chartData = useMemo(() => (
    baseSnapshots.map(snap => ({
      date: snap.date,
      portfolio: viewMode === 'dollar' ? convert(snap.value, 'CAD') : snap.value,
    }))
  ), [baseSnapshots, convert, displayCurrency, viewMode]);

  // % mode: rebase every point to the first point's value.
  const displayData = useMemo(() => {
    if (viewMode === 'dollar') return chartData;
    const base = safeNumber(chartData[0]?.portfolio, 1) || 1;
    return chartData.map(row => ({
      date: row.date,
      portfolio: parseFloat((safeDivide(safeNumber(row.portfolio) - base, base) * 100).toFixed(3)),
    }));
  }, [chartData, viewMode]);

  const tickFormatter = privacyMode
    ? () => '••••'
    : (viewMode === 'pct' ? v => v.toFixed(1) + '%' : v => '$' + (v / 1000).toFixed(0) + 'K');
  const tooltipFormatter = (val) => {
    if (privacyMode) return ['••••••', 'Portfolio'];
    return viewMode === 'pct' ? [val.toFixed(2) + '%', 'Portfolio'] : [formatCurrency(val), 'Portfolio'];
  };

  const portfolioColor = chartColors[0] || '#3b82f6';
  const xInterval = Math.max(0, Math.floor(displayData.length / 6));

  return (
    <div className="bg-card rounded-xl border border-border p-4 md:p-6 space-y-3">
      {/* Title row */}
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Portfolio Value</h2>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">{displayCurrency}</span>
          {viewMode === 'dollar' && isSample && (
            <span className="flex items-center gap-1 text-[10px] text-amber-400/70">
              <AlertTriangle className="w-2.5 h-2.5" />
              <span className="hidden sm:inline">Sample FX rate</span>
            </span>
          )}
        </div>

        {/* View mode toggle */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-lg border border-border overflow-hidden text-xs">
            <button
              onClick={() => setViewMode('dollar')}
              className={cn('px-3 py-1.5 transition-colors', viewMode === 'dollar' ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground')}
            >$ Value</button>
            <button
              onClick={() => setViewMode('pct')}
              className={cn('px-3 py-1.5 transition-colors', viewMode === 'pct' ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground')}
            >% Return</button>
          </div>
        </div>
      </div>

      {/* Date / Period controls */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Period quick-select pills */}
        <div className="flex items-center bg-secondary rounded-lg p-0.5 gap-0.5 flex-wrap">
          {PERIODS.map(p => (
            <button
              key={p}
              onClick={() => {
                setPeriod(p);
                if (p === 'Custom' && baseSnapshots.length) {
                  setCustomFrom(baseSnapshots[0].date);
                  setCustomTo(baseSnapshots[baseSnapshots.length - 1].date);
                }
              }}
              className={cn(
                'flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all duration-150',
                period === p
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {p === 'Custom' && <Calendar className="w-2.5 h-2.5" />}
              {p}
            </button>
          ))}
        </div>

        {/* Custom date inputs — shown only when Custom is selected */}
        {period === 'Custom' && (
          <div className="flex items-center gap-2 flex-wrap">
            <DateInput
              label="From"
              value={customFrom}
              min={dataMin}
              max={customTo || dataMax}
              onChange={setCustomFrom}
            />
            <span className="text-muted-foreground/40 text-xs">→</span>
            <DateInput
              label="To"
              value={customTo}
              min={customFrom || dataMin}
              max={dataMax}
              onChange={setCustomTo}
            />
            {baseSnapshots.length > 0 && (
              <span className="text-[10px] text-muted-foreground/60">
                {baseSnapshots.length} day{baseSnapshots.length !== 1 ? 's' : ''}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Chart */}
      <div className="w-full" style={{ height: 'clamp(180px, 50vh, 380px)' }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={displayData}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="date"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
              interval={xInterval}
              tickFormatter={(val) => new Date(val).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
              width={64}
              tickFormatter={tickFormatter}
            />
            <Tooltip
              content={<CustomLineTooltip privacyMode={privacyMode} formatter={tooltipFormatter} />}
            />
            <Line
              type="monotone"
              dataKey="portfolio"
              stroke={portfolioColor}
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 text-xs">
        <div className="flex items-center gap-1.5">
          <div className="w-4 h-0.5 rounded" style={{ backgroundColor: portfolioColor }} />
          <span className="text-muted-foreground">Portfolio</span>
        </div>
      </div>
    </div>
  );
}
