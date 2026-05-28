import React, { useState, useEffect, useCallback } from 'react';
import { Link2, CheckCircle, AlertCircle, Circle, RefreshCw, Trash2, Loader2, Zap, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/components/shared/ValueDisplay';
import PageHeader from '@/components/shared/PageHeader';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import PortfolioLoadErrorState from '@/components/shared/PortfolioLoadErrorState';
import { Link } from 'react-router-dom';
import InstitutionLogo from '@/components/shared/InstitutionLogo';
import { supabase } from '@/lib/supabaseClient';
import { IMPORT_PORTFOLIO_KEY } from '@/lib/importPersistence';
import PlaidConnectButton from '@/components/plaid/PlaidConnectButton';
import { useAuth } from '@/lib/AuthContext';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const statusConfig = {
  connected:     { icon: CheckCircle, color: 'text-emerald-400', label: 'Connected',     bg: 'bg-emerald-400/10 border-emerald-400/20' },
  disconnected:  { icon: AlertCircle, color: 'text-amber-400',   label: 'Disconnected',  bg: 'bg-amber-400/10 border-amber-400/20' },
  not_connected: { icon: Circle,      color: 'text-muted-foreground', label: 'Not Connected', bg: 'bg-secondary border-border' },
};

export default function Institutions() {
  const { institutions, accounts, holdings, calcAccountValue, isEmptyPortfolio, isLoadingPortfolio, loadError, refreshPortfolioData } = usePortfolioData();
  const { user } = useAuth();
  const [pendingDelete, setPendingDelete] = useState(null); // inst object
  const [deleting, setDeleting] = useState(false);

  // Plaid connections state
  const [plaidItems, setPlaidItems] = useState([]);
  const [plaidLoading, setPlaidLoading] = useState(false);
  const [syncingItemId, setSyncingItemId] = useState(null);
  const [disconnectingItemId, setDisconnectingItemId] = useState(null);

  const loadPlaidItems = useCallback(async () => {
    if (!user) return;
    try {
      const { data } = await supabase
        .from('plaid_items')
        .select('id, item_id, institution_name, institution_logo, accounts, last_synced_at, status, error_code')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      setPlaidItems(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('[Institutions] plaid_items unavailable:', err?.message || err);
      setPlaidItems([]);
    }
  }, [user?.id]);

  useEffect(() => { loadPlaidItems(); }, [loadPlaidItems]);

  const handlePlaidSync = async (itemId) => {
    setSyncingItemId(itemId);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      await fetch('/api/plaid/action?action=sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ itemId }),
      });
      await loadPlaidItems();
      await refreshPortfolioData?.();
    } finally {
      setSyncingItemId(null);
    }
  };

  const handlePlaidDisconnect = async (item) => {
    if (!window.confirm(`Disconnect ${item.institution_name || 'this brokerage'}? Holdings data will remain.`)) return;
    setDisconnectingItemId(item.item_id);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      await fetch('/api/plaid/action?action=disconnect', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ itemId: item.item_id }),
      });
      await loadPlaidItems();
    } finally {
      setDisconnectingItemId(null);
    }
  };

  const connected  = institutions.filter(i => (i.connection_status ?? i.status) === 'connected');
  const available  = institutions.filter(i => (i.connection_status ?? i.status) !== 'connected');

  const handleDisconnect = (inst) => setPendingDelete(inst);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const inst = pendingDelete;
      const instAccounts = accounts.filter(a => (a.institution_id ?? a.institutionId) === inst.id);
      const accountIds = instAccounts.map(a => a.id);

      // Cascade delete in dependency order. Every delete explicitly filters
      // on user_id as belt-and-braces against an RLS misconfiguration. The
      // accountIds list is derived from already-RLS-scoped accounts so the
      // practical risk is low, but a destructive DELETE without an owner
      // check is a fragile pattern to leave in production.
      const ownerId = user?.id;
      if (!ownerId) {
        console.warn('[Institutions] Refusing to cascade-delete without an authenticated user id');
        return;
      }
      if (accountIds.length > 0) {
        await supabase.from('holdings').delete().eq('user_id', ownerId).in('account_id', accountIds);
        await supabase.from('transactions').delete().eq('user_id', ownerId).in('account_id', accountIds);
        await supabase.from('realized_positions').delete().eq('user_id', ownerId).in('account_id', accountIds);
        await supabase.from('import_batches').delete().eq('user_id', ownerId).in('account_id', accountIds);
      }
      await supabase.from('import_batches').delete().eq('user_id', ownerId).eq('institution_id', inst.id);
      await supabase.from('accounts').delete().eq('user_id', ownerId).eq('institution_id', inst.id);
      await supabase.from('institutions').delete().eq('user_id', ownerId).eq('id', inst.id);

      // Prune localStorage
      try {
        const raw = localStorage.getItem(IMPORT_PORTFOLIO_KEY);
        if (raw) {
          const bundle = JSON.parse(raw);
          bundle.accounts  = (bundle.accounts  || []).filter(a => (a.institution_id ?? a.institutionId) !== inst.id);
          bundle.holdings  = (bundle.holdings  || []).filter(h => !accountIds.includes(h.account_id ?? h.accountId));
          bundle.transactions = (bundle.transactions || []).filter(t => !accountIds.includes(t.account_id ?? t.accountId));
          localStorage.setItem(IMPORT_PORTFOLIO_KEY, JSON.stringify(bundle));
        }
      } catch { /* ignore */ }

      await refreshPortfolioData?.();
    } catch (err) {
      console.error('[Institutions] delete failed:', err);
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  if (isLoadingPortfolio) {
    return (
      <div className="space-y-6">
        <PageHeader title="Connected Institutions" description="Manage your brokerage and bank connections" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-3">
                <Skeleton className="w-10 h-10 rounded-lg" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-8 flex-1 rounded-lg" />
                <Skeleton className="h-8 flex-1 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Connected Institutions" description="Manage your brokerage and bank connections" />
        <PortfolioLoadErrorState onRetry={refreshPortfolioData} />
      </div>
    );
  }

  if (isEmptyPortfolio) {
    return (
      <div className="space-y-6">
        <PageHeader title="Connected Institutions" description="Manage your brokerage and bank connections" />
        <div className="glass-panel rounded-2xl p-10 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
            <Link2 className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold text-lg">No institutions found</h3>
            <p className="text-sm text-muted-foreground mt-1 max-w-sm">
              Connect a brokerage via Plaid or import a CSV to see your accounts grouped by institution.
            </p>
          </div>
          <div className="flex gap-3 flex-wrap justify-center">
            <Link to="/import">
              <Button variant="outline" size="sm" className="gap-1.5">
                <Upload className="w-3.5 h-3.5" /> Import CSV
              </Button>
            </Link>
            <Link to="/import?tab=plaid">
              <Button size="sm" className="gap-1.5">
                <Link2 className="w-3.5 h-3.5" /> Connect Plaid
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Connected Institutions" description="Manage your brokerage and bank connections" />

      {/* Plaid API connections */}
      {user && (
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold flex items-center gap-2">
                <Zap className="w-4 h-4 text-primary" />
                Live Brokerage Sync
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">Connect your broker directly via Plaid for automatic holdings sync</p>
            </div>
            <PlaidConnectButton onSuccess={async () => { await loadPlaidItems(); await refreshPortfolioData?.(); }} />
          </div>

          {plaidItems.length > 0 && (
            <div className="space-y-2">
              {plaidItems.map(item => {
                const isError = item.status === 'error';
                const isSyncing = syncingItemId === item.item_id;
                const isDisconnecting = disconnectingItemId === item.item_id;
                return (
                  <div key={item.id} className={cn(
                    'flex items-center justify-between rounded-lg border px-4 py-3',
                    isError ? 'border-red-400/30 bg-red-500/5' : 'border-border/50 bg-secondary/30'
                  )}>
                    <div className="flex items-center gap-3">
                      {item.institution_logo
                        ? <img src={`data:image/png;base64,${item.institution_logo}`} alt="" className="w-8 h-8 rounded object-contain bg-white" />
                        : <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center"><Link2 className="w-4 h-4 text-primary" /></div>
                      }
                      <div>
                        <p className="text-sm font-medium">{item.institution_name || 'Connected Brokerage'}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {isError
                            ? <span className="text-red-400">Error: {item.error_code || 'Sync failed'}</span>
                            : item.last_synced_at
                              ? `Synced ${new Date(item.last_synced_at).toLocaleString()}`
                              : 'Never synced'
                          }
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline" size="sm"
                        className="text-xs gap-1"
                        onClick={() => handlePlaidSync(item.item_id)}
                        disabled={isSyncing || isDisconnecting}
                      >
                        {isSyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        {isSyncing ? 'Syncing…' : 'Sync'}
                      </Button>
                      <Button
                        variant="outline" size="sm"
                        className="text-xs gap-1 text-red-400 hover:text-red-300 hover:border-red-400/40"
                        onClick={() => handlePlaidDisconnect(item)}
                        disabled={isSyncing || isDisconnecting}
                      >
                        {isDisconnecting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                        {isDisconnecting ? 'Removing…' : 'Disconnect'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Connected */}
      <div>
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">Active Connections</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {connected.map(inst => {
            const instAccounts = accounts.filter(a => (a.institution_id ?? a.institutionId) === inst.id);
            const instHoldings = holdings.filter(h => instAccounts.some(a => a.id === (h.account_id ?? h.accountId)) && h.quantity > 0);
            const totalValue   = instAccounts.reduce((sum, a) => sum + calcAccountValue(a.id), 0);
            const status = inst.connection_status ?? inst.status;
            const cfg = statusConfig[status] ?? statusConfig['not_connected'];
            const Icon = cfg.icon;

            return (
              <div key={inst.id} className={cn('rounded-xl border p-5', cfg.bg)}>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <InstitutionLogo institution={inst} size="lg" />
                    <div>
                      <h3 className="font-semibold">{inst.name}</h3>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Icon className={cn('w-3 h-3', cfg.color)} />
                        <span className={cn('text-xs', cfg.color)}>{cfg.label}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Value</span>
                    <span className="font-mono font-semibold">{formatCurrency(totalValue)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Accounts</span>
                    <span className="font-mono">{instAccounts.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Positions</span>
                    <span className="font-mono">{instHoldings.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Last Sync</span>
                    <span className="text-xs text-muted-foreground">
                      {(inst.last_sync_time ?? inst.lastSync) ? new Date(inst.last_sync_time ?? inst.lastSync).toLocaleString() : 'Never'}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 mt-4">
                  <Button variant="outline" size="sm" className="flex-1 text-xs gap-1">
                    <RefreshCw className="w-3 h-3" /> Sync
                  </Button>
                  <Button
                    variant="outline" size="sm"
                    className="flex-1 text-xs gap-1 text-red-400 hover:text-red-300 hover:border-red-400/40"
                    onClick={() => handleDisconnect(inst)}
                  >
                    <Trash2 className="w-3 h-3" /> Disconnect
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Available */}
      <div>
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">Available Institutions</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {available.map(inst => {
            const status = inst.connection_status ?? inst.status;
            const cfg = statusConfig[status] ?? statusConfig['not_connected'];
            const Icon = cfg.icon;
            return (
              <div key={inst.id} className="glass-panel card-hover rounded-2xl p-5 opacity-70 hover:opacity-100 transition-opacity">
                <div className="flex items-center gap-3">
                  <InstitutionLogo institution={inst} size="lg" />
                  <div>
                    <h3 className="font-semibold">{inst.name}</h3>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <Icon className={cn('w-3 h-3', cfg.color)} />
                      <span className={cn('text-xs', cfg.color)}>{cfg.label}</span>
                    </div>
                  </div>
                </div>
                <Button className="w-full mt-4" size="sm" variant="outline">
                  <Link2 className="w-3 h-3 mr-1" /> Connect
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Confirm delete dialog */}
      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => { if (!open && !deleting) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {pendingDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete all accounts, holdings, transactions, and import history for
              <strong className="text-foreground"> {pendingDelete?.name}</strong>. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deleting ? <><Loader2 className="w-3 h-3 mr-1.5 animate-spin" />Deleting…</> : 'Yes, disconnect'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
