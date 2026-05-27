import React, { useId } from 'react';
import { cn } from '@/lib/utils';
import { safeNumber, safeCurrency, safeArray } from '@/lib/safeNum';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';

const CURRENCY_MASK = '••••••';
const PERCENT_MASK = '••••';

export function formatCurrency(value, compact = false) {
  return safeCurrency(value, compact);
}

export function formatPercent(value) {
  const n = safeNumber(value, null);
  if (n === null) return 'N/A';
  const sign = n >= 0 ? '+' : '';
  return sign + n.toFixed(2) + '%';
}

// Hook-free helper for use outside components — consumers should use usePrivacy().mask() directly
export function maskIfPrivate(value, privacyMode, maskStr = CURRENCY_MASK) {
  return privacyMode ? maskStr : value;
}

export function PnlValue({ value, className, showSign = true, isCurrency = true }) {
  const { privacyMode } = usePrivacy();
  const n = safeNumber(value, null);

  if (n === null) {
    return <span className={cn('font-mono text-sm tabular-nums text-muted-foreground', className)}>N/A</span>;
  }

  if (privacyMode) {
    return (
      <span className={cn('font-mono text-sm tabular-nums text-muted-foreground/50 tracking-widest', className)}>
        {isCurrency ? CURRENCY_MASK : PERCENT_MASK}
      </span>
    );
  }

  const isPositive = n >= 0;
  const display = isCurrency
    ? (n > 0 ? '+' : '') + safeCurrency(n)
    : (n >= 0 ? '+' : '') + n.toFixed(2) + '%';

  return (
    <span className={cn(
      'font-mono text-sm tabular-nums',
      n === 0 && 'text-muted-foreground',
      className
    )}
    style={n === 0 ? undefined : { color: isPositive ? 'hsl(var(--gain))' : 'hsl(var(--loss))' }}
    >
      {display}
    </span>
  );
}

export function MiniSparkline({ data, width = 80, height = 24, className }) {
  const uid = useId();
  const arr = safeArray(data).filter(v => safeNumber(v, null) !== null);
  if (arr.length < 2) return null;
  const min = Math.min(...arr);
  const max = Math.max(...arr);
  const range = max - min || 1;
  const isUp = arr[arr.length - 1] >= arr[0];
  const color = isUp ? 'hsl(var(--gain))' : 'hsl(var(--loss))';
  const gradId = `sg${uid.replace(/:/g, '')}`;

  const pts = arr.map((v, i) => {
    const x = (i / (arr.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 2) - 1;
    return [x, y];
  });

  const linePath = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${width},${height} L0,${height} Z`;

  return (
    <svg width={width} height={height} className={cn('inline-block', className)}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StatCard({ title, value, subtitle, icon: Icon, trend, trendLabel, sensitive = true, sparkline }) {
  const { privacyMode } = usePrivacy();
  const displayValue = (sensitive && privacyMode) ? <span className="tracking-widest text-muted-foreground/50">{CURRENCY_MASK}</span> : value;

  return (
    <div className="stat-card-hover glass-panel rounded-xl p-3.5 sm:p-4 overflow-hidden relative">
      {sparkline && !privacyMode && (
        <div className="absolute bottom-0 right-0 opacity-20 pointer-events-none">
          <MiniSparkline data={sparkline} width={80} height={32} />
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <p className="text-[9px] sm:text-[10px] font-semibold text-muted-foreground/70 uppercase tracking-wider">{title}</p>
          <p className="text-lg sm:text-xl md:text-2xl font-semibold font-mono tabular-nums truncate text-foreground leading-tight">{displayValue}</p>
          {subtitle && <p className="text-[9px] sm:text-xs text-muted-foreground/60">{subtitle}</p>}
        </div>
        {Icon && (
          <div className="p-1.5 rounded-lg flex-shrink-0 bg-secondary/50 text-muted-foreground/70">
            <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
        )}
      </div>
      {trend !== undefined && trend !== null && (
        <div className="mt-2 flex items-center gap-1">
          <PnlValue value={trend} isCurrency={false} className="text-[9px] sm:text-xs" />
          {trendLabel && <span className="text-[9px] sm:text-xs text-muted-foreground/60">{trendLabel}</span>}
        </div>
      )}
    </div>
  );
}
