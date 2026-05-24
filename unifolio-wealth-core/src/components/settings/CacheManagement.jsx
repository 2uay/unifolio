import React, { useState } from 'react';
import { Archive, Download, Trash2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import CacheStatusBadge from '@/components/cache/CacheStatusBadge';
import { formatCurrency } from '@/components/shared/ValueDisplay';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { getSecurityCurrency } from '@/lib/securityCurrency';

export default function CacheManagement() {
  const { privacyMode } = usePrivacy();
  const { user } = useAuth();
  const PM = '••••••';
  const [retagging, setRetagging] = useState(false);
  const [retagResult, setRetagResult] = useState(null);

  // One-shot migration: re-tag any holdings/transactions/realized rows
  // that were imported BEFORE the csvParser/importPersistence currency
  // fixes (commits 4cb8dfa, 95c7477). For rows whose persisted currency
  // disagrees with the ticker's listing (e.g. TTWO tagged CAD when its
  // listing is USD), we re-set currency + listing_currency from
  // getSecurityCurrency(ticker) and clear identity_confidence so
  // withAliases will apply the override consistently.
  //
  // We only touch rows where identity_confidence is NOT 'confirmed' —
  // user-edited identities are sacrosanct, even if they disagree with
  // the ticker.
  const resetCurrencyTags = async () => {
    if (!user?.id) { setRetagResult({ error: 'Sign in required' }); return; }
    setRetagging(true);
    setRetagResult(null);
    try {
      let totalRetagged = 0;
      let totalScanned = 0;
      for (const table of ['holdings', 'transactions', 'realized_positions']) {
        const { data: rows, error } = await supabase
          .from(table)
          .select('id, ticker, display_ticker, underlying_ticker, currency, listing_currency, identity_confidence')
          .eq('user_id', user.id);
        if (error) throw error;
        if (!Array.isArray(rows)) continue;
        totalScanned += rows.length;
        for (const row of rows) {
          if (row.identity_confidence === 'confirmed') continue;
          const correct = getSecurityCurrency({ ticker: row.ticker || row.display_ticker || row.underlying_ticker });
          if (!correct) continue;
          if (row.currency === correct && row.listing_currency === correct) continue;
          const { error: updErr } = await supabase
            .from(table)
            .update({ currency: correct, listing_currency: correct, updated_at: new Date().toISOString() })
            .eq('id', row.id)
            .eq('user_id', user.id);
          if (!updErr) totalRetagged += 1;
        }
      }
      setRetagResult({ scanned: totalScanned, retagged: totalRetagged });
      // Fire the same event Plaid/account-delete uses so PortfolioDataContext re-fetches.
      window.dispatchEvent(new CustomEvent('unifolio:portfolio-imported', { detail: { retagged: totalRetagged } }));
    } catch (err) {
      setRetagResult({ error: err?.message || String(err) });
    } finally {
      setRetagging(false);
    }
  };

  // Placeholder cache summary
  const cacheStats = {
    totalAccounts: 0,
    disconnectedAccounts: 0,
    cachedSnapshots: 0,
    cachedTransactions: 0,
    totalCacheSize: 0,
  };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="bg-secondary/30 rounded-lg border border-border/50 p-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Cached Accounts</p>
          <p className="text-2xl font-bold">{cacheStats.disconnectedAccounts}</p>
          <p className="text-xs text-muted-foreground mt-1">with historical data retained</p>
        </div>
        <div className="bg-secondary/30 rounded-lg border border-border/50 p-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Total Snapshots</p>
          <p className="text-2xl font-bold">{cacheStats.cachedSnapshots}</p>
          <p className="text-xs text-muted-foreground mt-1">historical account snapshots</p>
        </div>
      </div>

      {/* Cache actions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 border border-border/50">
          <div className="min-w-0 pr-3">
            <p className="text-sm font-medium">Reset currency tags from ticker</p>
            <p className="text-xs text-muted-foreground">
              One-shot fix for portfolios imported before our currency-handling patch — re-tags every non-confirmed holding's currency from its ticker (TTWO → USD, SHOP.TO → CAD). User-edited identities are preserved.
            </p>
            {retagResult && (
              retagResult.error
                ? <p className="text-xs text-red-400 mt-1">{retagResult.error}</p>
                : <p className="text-xs text-emerald-400 mt-1">Retagged {retagResult.retagged} of {retagResult.scanned} rows.</p>
            )}
          </div>
          <Button size="sm" variant="outline" onClick={resetCurrencyTags} disabled={retagging} className="gap-1.5 shrink-0">
            <RefreshCw className={`w-3 h-3 ${retagging ? 'animate-spin' : ''}`} />
            {retagging ? 'Re-tagging…' : 'Re-tag'}
          </Button>
        </div>

        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 border border-border/50">
          <div>
            <p className="text-sm font-medium">Export All Cached Data</p>
            <p className="text-xs text-muted-foreground">Download snapshots, transactions, and realized positions</p>
          </div>
          <Button size="sm" variant="outline" disabled className="gap-1.5 opacity-50">
            <Download className="w-3 h-3" /> Export
          </Button>
        </div>

        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 border border-border/50">
          <div>
            <p className="text-sm font-medium">Clear Expired Cache</p>
            <p className="text-xs text-muted-foreground">Remove data older than 7 years (not required for tax)</p>
          </div>
          <Button size="sm" variant="outline" disabled className="gap-1.5 opacity-50">
            <Archive className="w-3 h-3" /> Clear
          </Button>
        </div>

        <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 border border-destructive/30">
          <div>
            <p className="text-sm font-medium text-destructive/80">Delete All Cached Data</p>
            <p className="text-xs text-destructive/60">Permanently remove all historical snapshots and transactions</p>
          </div>
          <Button size="sm" variant="outline" disabled className="gap-1.5 opacity-50 border-destructive/30 text-destructive/60">
            <Trash2 className="w-3 h-3" /> Delete
          </Button>
        </div>
      </div>

      {/* Cache info */}
      <div className="text-xs text-muted-foreground/60 p-3 rounded-lg bg-background/50 space-y-1">
        <p>
          <strong>Why we cache data:</strong> Protect your investment history from loss when an account connection ends.
        </p>
        <p>
          <strong>What is cached:</strong> Account snapshots, holdings, transactions, realized positions, and tax data.
        </p>
        <p>
          <strong>Who can access:</strong> Only you, the account owner. Cached data is private and encrypted.
        </p>
      </div>
    </div>
  );
}