import React, { useMemo } from 'react';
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

  return (
    <div className="space-y-4">
      <PageHeader title="Tax" description={active.description} />

      <div className="flex items-center gap-1 border-b border-border/40 overflow-x-auto">
        {TABS.map(tab => {
          const isActive = tab.id === active.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(tab.path)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors -mb-px',
                isActive
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border/60',
              )}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <ActiveTab embedded />
    </div>
  );
}
