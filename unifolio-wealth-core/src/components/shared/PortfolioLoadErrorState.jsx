import React, { useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Shown when the portfolio data load *failed* (timeout, network, RLS, 404) —
// distinct from a genuinely empty account. A failed load must never be
// presented as "you have no portfolio"; it offers a retry instead.
export default function PortfolioLoadErrorState({ onRetry, className = '', compact = false }) {
  const [isRetrying, setIsRetrying] = useState(false);

  const handleRetry = async () => {
    if (!onRetry || isRetrying) return;
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <div className={cn('rounded-xl border border-destructive/40 bg-destructive/5 p-6 text-center', compact ? 'py-5' : 'py-10', className)}>
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h2 className="text-base font-semibold text-foreground">Couldn&apos;t load your portfolio</h2>
      <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
        We hit a problem loading your data — this is usually a temporary network or
        service issue, not lost data. Your portfolio is safe. Try again in a moment.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <Button size="sm" className="gap-1.5" onClick={handleRetry} disabled={isRetrying || !onRetry}>
          <RefreshCw className={cn('h-3.5 w-3.5', isRetrying && 'animate-spin')} />
          {isRetrying ? 'Retrying…' : 'Retry'}
        </Button>
      </div>
    </div>
  );
}
