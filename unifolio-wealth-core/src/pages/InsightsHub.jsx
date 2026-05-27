import React, { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Lightbulb, Brain } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { cn } from '@/lib/utils';
import Insights from '@/pages/Insights';
import BehavioralInsights from '@/pages/BehavioralInsights';

// Two-tab wrapper that replaces /insights and /behavioral. The old
// routes point at this hub; the second tab is selected by URL path
// so back/forward navigation keeps the user in the right view.
const TABS = [
  { id: 'insights',   path: '/insights',   label: 'Insights',   icon: Lightbulb, component: Insights,   description: 'Portfolio health, true exposure via ETF look-through, and benchmark sector drift.' },
  { id: 'behavioral', path: '/behavioral', label: 'Behavioral', icon: Brain,     component: BehavioralInsights, description: 'Trading patterns hidden in your own history — pure observation, never prescriptive.' },
];

export default function InsightsHub() {
  const location = useLocation();
  const navigate = useNavigate();
  const active = useMemo(
    () => TABS.find(t => t.path === location.pathname) || TABS[0],
    [location.pathname],
  );
  const ActiveTab = active.component;

  return (
    <div className="space-y-4">
      <PageHeader title="Insights" description={active.description} />

      {/* Tab strip */}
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
