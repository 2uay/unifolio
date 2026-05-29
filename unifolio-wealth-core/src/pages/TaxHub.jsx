import React, { useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Receipt, Sparkles, Scissors } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { cn } from '@/lib/utils';
import TaxReport from '@/pages/TaxReport';
import TaxOptimizer from '@/pages/TaxOptimizer';
import HarvestCenter from '@/pages/HarvestCenter';

// Three-tab wrapper for /tax, /optimize, /harvest. Old routes still
// resolve; URL → tab so back/forward navigation works.
const TABS = [
  { id: 'report',    path: '/tax',      label: 'Tax Report',    icon: Receipt,  component: TaxReport,    description: 'Capital gains, dividend income, ACB tracking, and superficial-loss detection — for your CRA filing.' },
  { id: 'optimizer', path: '/optimize', label: 'Tax Optimizer', icon: Sparkles, component: TaxOptimizer, description: 'Personalized recommendations to lower your annual tax bill — asset location, contribution sequencing, income-splitting.' },
  { id: 'harvest',   path: '/harvest',  label: 'Loss Harvest',  icon: Scissors, component: HarvestCenter,description: 'Year-end tax-loss harvesting with superficial-loss detection and safe replacement suggestions.' },
];

export default function TaxHub() {
  const location = useLocation();
  const navigate = useNavigate();
  const active = useMemo(
    () => TABS.find(t => t.path === location.pathname) || TABS[0],
    [location.pathname],
  );
  const ActiveTab = active.component;

  const handleTabListKeyDown = useCallback((e) => {
    const idx = TABS.findIndex(t => t.id === active.id);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      navigate(TABS[(idx + 1) % TABS.length].path);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      navigate(TABS[(idx - 1 + TABS.length) % TABS.length].path);
    } else if (e.key === 'Home') {
      e.preventDefault();
      navigate(TABS[0].path);
    } else if (e.key === 'End') {
      e.preventDefault();
      navigate(TABS[TABS.length - 1].path);
    }
  }, [active.id, navigate]);

  return (
    <div className="space-y-4">
      <PageHeader title="Tax" description={active.description} />

      {/* Tab strip — WAI-ARIA Tabs pattern */}
      <div
        role="tablist"
        aria-label="Tax sections"
        className="flex items-center gap-1 border-b border-border/40 overflow-x-auto"
        onKeyDown={handleTabListKeyDown}
      >
        {TABS.map(tab => {
          const isActive = tab.id === active.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`tabpanel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => navigate(tab.path)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors -mb-px',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-sm',
                isActive
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border/60',
              )}
            >
              <tab.icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`tabpanel-${active.id}`}
        aria-labelledby={`tab-${active.id}`}
        tabIndex={0}
        className="focus-visible:outline-none"
      >
        <ActiveTab embedded />
      </div>
    </div>
  );
}
