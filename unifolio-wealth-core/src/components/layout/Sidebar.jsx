import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Briefcase, Building2, TrendingUp,
  ArrowLeftRight, Lightbulb, Zap, Settings, X,
  LogOut, UserCircle, LogIn, ChevronUp, BookOpen, Shield, Receipt, Gem, Users, GraduationCap,
  Sparkles, Scissors, Brain, RefreshCw, StickyNote,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/AuthContext';
import { useSidebar } from '@/lib/SidebarContext';
import CurrencySelector from '@/components/layout/CurrencySelector';
import PrivacyToggle from '@/components/layout/PrivacyToggle';
import DemoModeButton from '@/components/layout/DemoModeButton';
import DemoModeIndicator from '@/components/layout/DemoModeIndicator';
import Avatar from '@/components/shared/Avatar';
import UnifolioLogo from '@/components/shared/UnifolioLogo';
import UnifolioWheelLogo from '@/components/shared/UnifolioWheelLogo';
import { useTopbarLogo } from '@/lib/TopbarLogoContext';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import { useLiveData } from '@/lib/LiveDataContext';

const navItems = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/holdings', label: 'Holdings', icon: Briefcase },
  // Import Center used to be a separate top-level nav entry — it's now
  // a tab inside /accounts (?tab=add) so users have one place to
  // connect/upload/manage everything related to their accounts.
  { path: '/accounts', label: 'Accounts', icon: Building2 },
  { path: '/performance', label: 'Performance', icon: TrendingUp },
  { path: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { path: '/insights', label: 'Insights', icon: Lightbulb },
  { path: '/tax', label: 'Tax', icon: Receipt },
  { path: '/notes', label: 'Notes', icon: StickyNote },
];

// Some nav entries (Insights / Tax) front a multi-tab hub. The hub
// owns several routes (e.g. /tax, /optimize, /harvest) and we still
// want the parent nav item to read "active" no matter which sub-tab
// the user is on.
const NAV_PATH_GROUPS = {
  '/insights': ['/insights', '/behavioral'],
  '/tax':      ['/tax', '/optimize', '/harvest'],
};
function isNavActive(itemPath, currentPath) {
  const group = NAV_PATH_GROUPS[itemPath];
  return group ? group.includes(currentPath) : itemPath === currentPath;
}

// Plans & Pricing is pinned (always visible). Everything below it
// (Learn / Community / Instructions / Privacy & Data) is allowed to
// scroll independently when the sidebar runs out of vertical space —
// the main nav above stays fixed.
const pinnedUtilityItems = [
  { path: '/plans', label: 'Plans & Pricing', icon: Gem },
];
const scrollableUtilityItems = [
  { path: '/learn', label: 'Learn', icon: GraduationCap },
  { path: '/community', label: 'Community', icon: Users },
  { path: '/instructions', label: 'Import Instructions', icon: BookOpen },
  { path: '/privacy', label: 'Privacy & Data', icon: Shield },
];

function useMarketStatus() {
  const isOpen = () => {
    const now = new Date();
    const etStr = now.toLocaleString('en-US', { timeZone: 'America/New_York' });
    const et = new Date(etStr);
    const day = et.getDay();
    const totalMinutes = et.getHours() * 60 + et.getMinutes();
    return day >= 1 && day <= 5 && totalMinutes >= 570 && totalMinutes < 960;
  };
  const [marketOpen, setMarketOpen] = useState(isOpen);
  useEffect(() => {
    const id = setInterval(() => setMarketOpen(isOpen()), 30000);
    return () => clearInterval(id);
  }, []);
  return marketOpen;
}

function useFreshnessLabel(apiLastFetched) {
  const [label, setLabel] = useState('');
  useEffect(() => {
    const update = () => {
      if (!apiLastFetched) { setLabel(''); return; }
      const mins = Math.floor((Date.now() - apiLastFetched) / 60000);
      setLabel(mins === 0 ? 'just now' : `${mins}m ago`);
    };
    update();
    const id = setInterval(update, 60000);
    return () => clearInterval(id);
  }, [apiLastFetched]);
  return label;
}

// Profile popover — shown above the account button when clicked
function ProfilePopover({ user, onClose, onSignOut, onNavigate, position = 'above' }) {
  const ref = useRef(null);
  const displayName = user?.user_metadata?.full_name || user?.full_name || user?.email || 'Account';
  const email = user?.email || '';

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener('mousedown', handler);
    const esc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', esc);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className={cn(
        'absolute glass-overlay rounded-xl overflow-hidden z-50 w-56',
        position === 'above' ? 'bottom-full left-0 right-0 mb-2' : 'top-full right-0 mt-2'
      )}
    >
      {/* User info header */}
      <div className="flex items-center gap-3 px-4 py-3 hairline-b bg-secondary/20">
        <Avatar user={user} size="sm" showRing={true} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground truncate">{displayName}</p>
          {email && displayName !== email && (
            <p className="text-[11px] text-muted-foreground truncate">{email}</p>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="p-1.5 space-y-0.5">
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => { onNavigate('/profile'); onClose(); }}
          className="flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm text-foreground hover:bg-accent/50 transition-colors text-left"
        >
          <UserCircle className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          My Profile
        </button>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => { onNavigate('/settings'); onClose(); }}
          className="flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm text-foreground hover:bg-accent/50 transition-colors text-left"
        >
          <Settings className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          Settings
        </button>
      </div>

      <div className="hairline-t p-1.5">
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => { onSignOut(); onClose(); }}
          className="flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm text-[hsl(var(--semantic-danger))] hover:bg-[hsl(var(--semantic-danger)/0.1)] transition-colors text-left"
        >
          <LogOut className="w-4 h-4 flex-shrink-0" />
          Sign Out
        </button>
      </div>
    </div>
  );
}

export default function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout, isDemoMode, exitDemoMode } = useAuth();
  const { isSample } = usePortfolioData();
  const { collapsed, desktopOpen, setDesktopOpen } = useSidebar();
  const { logoVisible } = useTopbarLogo();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [topbarProfileOpen, setTopbarProfileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const marketOpen = useMarketStatus();
  const { apiLastFetched, liveDataEnabled, refreshLiveData } = useLiveData();
  const freshnessLabel = useFreshnessLabel(apiLastFetched);
  const isStale = apiLastFetched && (Date.now() - apiLastFetched) > 15 * 60 * 1000;

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await Promise.all([
        logout(),
        new Promise(resolve => setTimeout(resolve, 450)),
      ]);
      navigate('/');
    } finally {
      setSigningOut(false);
    }
  };

  const handleSignIn = async () => {
    if (isDemoMode) {
      exitDemoMode();
      navigate('/');
      return;
    }
    await logout(); // clears any stale session / demo state
    navigate('/');
  };

  return (
    <>
      {signingOut && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/70 backdrop-blur-md">
          <div className="rounded-2xl glass-overlay px-6 py-5 flex items-center gap-3">
            <div className="h-5 w-5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
            <div>
              <p className="text-sm font-semibold text-foreground">Signing out...</p>
              <p className="text-xs text-muted-foreground">Clearing your local session</p>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Top Bar - Desktop */}
      <div className="hidden lg:grid fixed left-0 top-0 right-0 h-14 glass-chrome hairline-b z-50 items-center px-6" style={{ gridTemplateColumns: '1fr auto 1fr' }}>
        {/* Left: sidebar toggle + status indicator */}
        <button
          onClick={() => setDesktopOpen(!desktopOpen)}
          className="group cursor-pointer flex items-center gap-1.5 justify-self-start hover:!translate-y-0 hover:!text-inherit"
        >
          <UnifolioWheelLogo />
          <Zap className={cn('w-3 h-3 flex-shrink-0 animate-pulse', marketOpen ? 'text-[hsl(var(--semantic-success))]' : 'text-[hsl(var(--semantic-danger))]')} />
        </button>

        {/* Center: Unifolio wordmark (togglable) */}
        {logoVisible ? (
          <Link to="/" className="group font-bold text-lg tracking-tight flex items-center justify-center">
            <UnifolioLogo />
          </Link>
        ) : (
          <div />
        )}

        {/* Right: controls */}
        <div className="flex items-center gap-2 justify-self-end">
          {liveDataEnabled && freshnessLabel && (
            <div className={cn(
              'hidden xl:flex items-center gap-1 text-xs px-2 py-0.5 rounded-full transition-colors',
              isStale
                ? 'text-amber-500 bg-amber-500/10'
                : 'text-muted-foreground bg-muted/40',
            )}>
              <span>{freshnessLabel}</span>
              <button
                onClick={refreshLiveData}
                className="ml-0.5 hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
                aria-label="Refresh live data"
                title="Refresh prices"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
          )}
          <PrivacyToggle collapsed={false} />
          <CurrencySelector collapsed={false} />
          {user && (
            <div className="relative flex-shrink-0">
              {topbarProfileOpen && (
                <ProfilePopover
                  user={user}
                  position="below"
                  onClose={() => setTopbarProfileOpen(false)}
                  onSignOut={handleSignOut}
                  onNavigate={navigate}
                />
              )}
              <button
                onClick={() => setTopbarProfileOpen(o => !o)}
                className="rounded-full hover:ring-2 hover:ring-primary/50 transition-all"
                title="Account"
              >
                <Avatar user={user} size="xs" showRing={false} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 z-50 h-14 glass-chrome hairline-b flex items-center px-4">
        <button
          onClick={() => setMobileOpen(true)}
          className="group cursor-pointer flex items-center gap-1.5 p-1.5 rounded-lg icon-hover icon-hover-bg hover:!translate-y-0 hover:!text-inherit"
          aria-label="Open navigation"
        >
          <UnifolioWheelLogo />
          <Zap className={cn('w-3 h-3 flex-shrink-0 animate-pulse', marketOpen ? 'text-[hsl(var(--semantic-success))]' : 'text-[hsl(var(--semantic-danger))]')} />
        </button>
        <div className="flex items-center gap-1.5 ml-auto">
          {liveDataEnabled && freshnessLabel && (
            <button
              onClick={refreshLiveData}
              className={cn(
                'flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                isStale ? 'text-amber-500' : 'text-muted-foreground',
              )}
              aria-label="Refresh live data"
              title="Refresh prices"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          )}
          <PrivacyToggle />
          <CurrencySelector />
          <DemoModeButton collapsed={false} />
          {user && (
            <div className="relative flex-shrink-0">
              {topbarProfileOpen && (
                <ProfilePopover
                  user={user}
                  position="below"
                  onClose={() => setTopbarProfileOpen(false)}
                  onSignOut={handleSignOut}
                  onNavigate={navigate}
                />
              )}
              <button
                onClick={() => setTopbarProfileOpen(o => !o)}
                className="rounded-full hover:ring-2 hover:ring-primary/50 transition-all"
                title="Account"
              >
                <Avatar user={user} size="xs" showRing={false} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-background/70 backdrop-blur-md" onClick={() => setMobileOpen(false)}>
          <div className="w-64 h-full glass-chrome hairline-r flex flex-col elevation-3" onClick={e => e.stopPropagation()}>
            {/* Drawer header */}
            <div className="flex items-center justify-between h-14 hairline-b px-4 flex-shrink-0">
              <Link to="/" onClick={() => setMobileOpen(false)} className="group font-bold text-xl tracking-tight cursor-pointer flex items-center gap-1.5">
                <UnifolioWheelLogo />
                <Zap className={cn('w-3 h-3 flex-shrink-0 animate-pulse', marketOpen ? 'text-[hsl(var(--semantic-success))]' : 'text-[hsl(var(--semantic-danger))]')} />
              </Link>
              <button onClick={() => setMobileOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent/50 hover:text-foreground transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Primary nav — pinned, fixed. Always visible on mobile
                drawer so the main app pages are one tap away. */}
            <nav className="flex-shrink-0 p-3 space-y-0.5">
              {navItems.map(item => {
                const isActive = isNavActive(item.path, location.pathname);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150',
                      isActive
                        ? 'bg-primary/10 text-primary before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:h-5 before:w-0.5 before:rounded-full before:bg-primary'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                    )}
                  >
                    <item.icon className="w-4 h-4 flex-shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            {/* Pinned Plans & Pricing — always visible. */}
            <div className="flex-shrink-0 px-3 pb-1 space-y-0.5 border-t border-border/30 pt-2">
              {pinnedUtilityItems.map(item => {
                const isActive = location.pathname === item.path;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'text-primary/80 hover:text-primary hover:bg-primary/8 border border-primary/20 hover:border-primary/35',
                    )}
                  >
                    <item.icon className="w-4 h-4 flex-shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </div>

            {/* Scrollable secondary nav — Learn / Community / etc. */}
            <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-0.5">
              {scrollableUtilityItems.map(item => {
                const isActive = location.pathname === item.path;
                const cls = cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150',
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                );
                return item.href ? (
                  <a
                    key={item.path}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMobileOpen(false)}
                    className={cls}
                  >
                    <item.icon className="w-4 h-4 flex-shrink-0" />
                    {item.label}
                  </a>
                ) : (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileOpen(false)}
                    className={cls}
                  >
                    <item.icon className="w-4 h-4 flex-shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            {/* Drawer footer */}
            <div className="p-3 border-t border-border/30 flex-shrink-0 space-y-2">{/* footer-start */}
              {isSample && (
                <div className="text-[9px] px-2 py-1 rounded-md bg-[hsl(var(--semantic-warning)/0.1)] border border-[hsl(var(--semantic-warning)/0.25)] text-[hsl(var(--semantic-warning))] text-center font-medium tracking-wider uppercase">
                  Sample Data
                </div>
              )}
              {/* Utility controls */}
              <div className="flex items-center justify-between gap-2 px-1 pb-1">
                <PrivacyToggle collapsed={false} />
                <CurrencySelector collapsed={false} />
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <div className={cn('w-1.5 h-1.5 rounded-full', marketOpen ? 'bg-[hsl(var(--semantic-success))] animate-pulse' : 'bg-[hsl(var(--semantic-danger))]')} />
                  <span>{marketOpen ? 'Open' : 'Closed'}</span>
                </div>
              </div>

              {/* Settings */}
              <Link
                to="/settings"
                onClick={() => setMobileOpen(false)}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium w-full transition-all duration-150',
                  location.pathname === '/settings' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                )}
              >
                <Settings className="w-4 h-4 flex-shrink-0" />
                Settings
              </Link>

              {user ? (
                /* Logged in: user card with profile + sign out */
                <div className="rounded-xl border border-border/60 overflow-hidden bg-secondary/20">
                  <button
                    onClick={() => { navigate('/profile'); setMobileOpen(false); }}
                    className="flex items-center gap-3 px-3 py-2.5 w-full hover:bg-accent/50 transition-colors text-left"
                  >
                    <Avatar user={user} size="xs" showRing={false} />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {user?.user_metadata?.full_name || user?.email}
                      </p>
                      {user?.user_metadata?.full_name && (
                        <p className="text-[10px] text-muted-foreground truncate">{user?.email}</p>
                      )}
                    </div>
                    <UserCircle className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  </button>
                  <div className="hairline-t">
                    <button
                      onClick={() => { handleSignOut(); setMobileOpen(false); }}
                      className="flex items-center gap-3 px-3 py-2.5 w-full text-sm text-[hsl(var(--semantic-danger))] hover:bg-[hsl(var(--semantic-danger)/0.1)] transition-colors"
                    >
                      <LogOut className="w-4 h-4 flex-shrink-0" />
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                /* Logged out: sign in button */
                <button
                  onClick={() => { handleSignIn(); setMobileOpen(false); }}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 w-full rounded-lg text-sm font-medium bg-primary text-primary-foreground elevation-1 hover:bg-primary/90 transition-all active:scale-95"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In / Create Account
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Desktop sidebar */}
      {desktopOpen && (
        <div className="hidden lg:fixed lg:left-0 lg:top-0 lg:h-screen lg:w-56 lg:flex lg:flex-col glass-chrome hairline-r z-40"
          style={{ transition: 'width 300ms cubic-bezier(0.4, 0, 0.2, 1)' }}>

          {/* Sidebar header */}
          <div className="flex items-center justify-between h-14 hairline-b px-4 flex-shrink-0">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Menu</span>
            <div className="flex items-center gap-2">
              {user && <Avatar user={user} size="xs" showRing={false} />}
              <button
                onClick={() => setDesktopOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent/50 hover:text-foreground transition-colors duration-150"
                title="Close sidebar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Primary navigation — pinned (never scrolls).
              Older revision had this scrolling and the utility tabs
              fixed; that buried Learn/Community/Privacy under the
              fold on short screens. Inverted so the main app pages
              are always visible and the secondary tabs scroll. */}
          <nav className="flex-shrink-0 p-2 space-y-0.5">
            {navItems.map(item => {
              const isActive = isNavActive(item.path, location.pathname);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'relative flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-150',
                    collapsed && 'justify-center px-2',
                    isActive
                      ? 'bg-primary/10 text-primary before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:h-5 before:w-0.5 before:rounded-full before:bg-primary'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                  )}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          {/* Pinned utility item (Plans & Pricing) — stays visible
              even when the scrollable utility list below overflows. */}
          <div className="flex-shrink-0 px-2 pb-1 space-y-0.5 border-t border-border/30 pt-2">
            {pinnedUtilityItems.map(item => {
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-200',
                    collapsed && 'justify-center px-2',
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-primary/80 hover:text-primary hover:bg-primary/8 border border-primary/20 hover:border-primary/35',
                  )}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              );
            })}
          </div>

          {/* Scrollable utility nav — Learn / Community / Instructions
              / Privacy & Data. Takes the remaining vertical space and
              scrolls internally when there's not enough room. */}
          <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-0.5">
            {scrollableUtilityItems.map(item => {
              const isActive = location.pathname === item.path;
              const cls = cn(
                'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-150',
                collapsed && 'justify-center px-2',
                isActive
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
              );
              return item.href ? (
                <a
                  key={item.path}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={collapsed ? item.label : undefined}
                  className={cls}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </a>
              ) : (
                <Link
                  key={item.path}
                  to={item.path}
                  title={collapsed ? item.label : undefined}
                  className={cls}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          {/* Bottom controls — fixed footer (Sample badge, demo,
              market status, account button live below). */}
          <div className="p-3 border-t border-border/30 flex-shrink-0 flex flex-col gap-2">{/* footer-start */}

            {isSample && !collapsed && (
              <div className="text-[9px] px-2 py-1 rounded-md bg-[hsl(var(--semantic-warning)/0.1)] border border-[hsl(var(--semantic-warning)/0.25)] text-[hsl(var(--semantic-warning))] text-center font-medium tracking-wider uppercase">
                Sample Data
              </div>
            )}

            <DemoModeIndicator collapsed={collapsed} />

            {/* Market status */}
            <div
              className="flex items-center justify-center gap-2 text-xs text-muted-foreground"
              title={marketOpen ? 'US markets are open until 4:00 PM ET.' : 'US markets are closed. Mon–Fri 9:30 AM–4:00 PM ET.'}
            >
              <div className={cn('w-2 h-2 rounded-full flex-shrink-0', marketOpen ? 'bg-[hsl(var(--semantic-success))] animate-pulse' : 'bg-[hsl(var(--semantic-danger))]')} />
              {!collapsed && <span>{marketOpen ? 'Markets Open' : 'Markets Closed'}</span>}
            </div>

            {/* Privacy + Currency */}
            <div className="flex items-center justify-center gap-2">
              <PrivacyToggle collapsed={collapsed} />
              <CurrencySelector collapsed={collapsed} openUpward={true} />
            </div>

            {/* Account section */}
            <div className="relative">
              {profileOpen && user && (
                <ProfilePopover
                  user={user}
                  onClose={() => setProfileOpen(false)}
                  onSignOut={handleSignOut}
                  onNavigate={navigate}
                />
              )}

              {!user && (
                <Link
                  to="/settings"
                  title={collapsed ? 'Settings' : undefined}
                  className={cn(
                    'flex items-center justify-center gap-2.5 w-full px-2.5 py-2 rounded-lg text-sm font-medium transition-colors mb-1',
                    location.pathname === '/settings'
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                  )}
                >
                  <Settings className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && <span>Settings</span>}
                </Link>
              )}

              {user ? (
                /* Logged in: clickable account button */
                <button
                  onClick={() => setProfileOpen(p => !p)}
                  className={cn(
                    'flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg transition-colors',
                    'hover:bg-accent/50 border border-transparent hover:border-border/60',
                    profileOpen && 'bg-accent/50 border-border/60',
                    collapsed && 'justify-center'
                  )}
                >
                  <Avatar user={user} size="xs" showRing={false} />
                  {!collapsed && (
                    <>
                      <div className="flex-1 min-w-0 text-left">
                        <p className="text-xs font-semibold text-foreground truncate leading-tight">
                          {user?.user_metadata?.full_name || user?.email}
                        </p>
                        {user?.user_metadata?.full_name && (
                          <p className="text-[10px] text-muted-foreground/70 truncate">{user?.email}</p>
                        )}
                      </div>
                      <ChevronUp className={cn('w-3.5 h-3.5 text-muted-foreground flex-shrink-0 transition-transform duration-200', !profileOpen && 'rotate-180')} />
                    </>
                  )}
                </button>
              ) : (
                /* Logged out: sign in button */
                <button
                  onClick={handleSignIn}
                  className={cn(
                    'flex items-center justify-center gap-2 w-full px-3 py-2 rounded-lg text-sm font-medium transition-all',
                    'bg-primary text-primary-foreground elevation-1 hover:bg-primary/90 active:scale-95',
                    collapsed && 'px-2'
                  )}
                >
                  <LogIn className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && <span>Sign In</span>}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
