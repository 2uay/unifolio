import { lazy, Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation, Navigate } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { SidebarProvider } from '@/lib/SidebarContext';
import { CurrencyProvider } from '@/lib/CurrencyContext';
import { PrivacyProvider } from '@/lib/PrivacyContext.jsx';
import { ResearchWindowProvider } from '@/lib/ResearchWindowContext';
import { ThemeProvider } from '@/lib/ThemeContext';
import { MotionProvider } from '@/lib/MotionContext';
import { LargeTextProvider } from '@/lib/LargeTextContext';
import { LiveDataProvider } from '@/lib/LiveDataContext';
import { SecondaryColorsProvider } from '@/lib/SecondaryColorsContext';
import { AccentBarsProvider } from '@/lib/AccentBarsContext';
import { TopbarLogoProvider } from '@/lib/TopbarLogoContext';
import { StarredStocksProvider } from '@/lib/StarredStocksContext';
import { ProfilePictureProvider } from '@/lib/ProfilePictureContext';
import { FloatingHoldingsProvider } from '@/lib/FloatingHoldingsContext';
import { PortfolioDataProvider } from '@/lib/PortfolioDataContext';
import AppLayout from '@/components/layout/AppLayout';
import ErrorBoundary from '@/components/ErrorBoundary';
import CustomCursor from '@/components/shared/CustomCursor';

// Lazy-load all page components so each route is its own JS chunk
const Dashboard         = lazy(() => import('@/pages/Dashboard'));
const Holdings          = lazy(() => import('@/pages/Holdings'));
const Accounts          = lazy(() => import('@/pages/Accounts'));
const Performance       = lazy(() => import('@/pages/Performance'));
const Transactions      = lazy(() => import('@/pages/Transactions'));
// Insights, BehavioralInsights, TaxReport, TaxOptimizer, HarvestCenter
// are now consumed by their hub wrappers (InsightsHub, TaxHub) rather
// than being top-level routes — kept off this lazy list to avoid stale
// unused imports.
const Instructions      = lazy(() => import('@/pages/Instructions'));
const PrivacyAndData    = lazy(() => import('@/pages/PrivacyAndData'));
const Settings          = lazy(() => import('@/pages/Settings'));
const Profile           = lazy(() => import('@/pages/Profile'));
const Plans             = lazy(() => import('@/pages/Plans'));
const ResetPassword     = lazy(() => import('@/pages/ResetPassword'));
const Welcome           = lazy(() => import('@/pages/Welcome'));
const Community         = lazy(() => import('@/pages/Community'));
const Learn             = lazy(() => import('@/pages/Learn'));
const Checkout          = lazy(() => import('@/pages/Checkout'));
const CheckoutSuccess   = lazy(() => import('@/pages/CheckoutSuccess'));
const HouseholdAccept   = lazy(() => import('@/pages/HouseholdAccept'));
const Notes             = lazy(() => import('@/pages/Notes'));
const InsightsHub       = lazy(() => import('@/pages/InsightsHub'));
const TaxHub            = lazy(() => import('@/pages/TaxHub'));

const PageLoader = () => (
  <div className="fixed inset-0 flex items-center justify-center bg-background">
    <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
  </div>
);

const isProDomain = typeof window !== 'undefined' &&
  (window.location.hostname === 'unifolio.pro' || window.location.hostname === 'www.unifolio.pro');

const AuthenticatedApp = () => {
  const { isLoadingAuth, isAuthenticated, isDemoMode } = useAuth();
  const location = useLocation();

  // unifolio.pro shows the Plans/pricing page (or the Checkout flow when
  // the CTA was clicked) regardless of auth state.
  if (isProDomain) {
    if (location.pathname === '/checkout') return <Suspense fallback={<PageLoader />}><Checkout /></Suspense>;
    if (location.pathname === '/checkout/success') return <Suspense fallback={<PageLoader />}><CheckoutSuccess /></Suspense>;
    return <Suspense fallback={<PageLoader />}><Plans /></Suspense>;
  }

  // Password reset link — must be reachable without auth
  if (location.pathname === '/reset-password') {
    return <Suspense fallback={<PageLoader />}><ResetPassword /></Suspense>;
  }

  if (isLoadingAuth) {
    return <PageLoader />;
  }

  // Not authenticated and not in demo mode → show Welcome page
  if (!isAuthenticated && !isDemoMode) {
    return <Suspense fallback={<PageLoader />}><Welcome /></Suspense>;
  }

  return (
    <Suspense fallback={<PageLoader />}>
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/holdings" element={<Holdings />} />
        <Route path="/accounts" element={<Accounts />} />
        {/* <Route path="/debts" element={<DebtsAndBalances />} /> */}
        <Route path="/performance" element={<Performance />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/insights" element={<InsightsHub />} />
        <Route path="/behavioral" element={<InsightsHub />} />
        <Route path="/notes" element={<Notes />} />
        {/* /institutions removed — use /import for connection management */}
        <Route path="/instructions" element={<Instructions />} />
        <Route path="/privacy" element={<PrivacyAndData />} />
        <Route path="/community" element={<Community />} />
        <Route path="/learn" element={<Learn />} />
        <Route path="/plans" element={<Plans />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/checkout/success" element={<CheckoutSuccess />} />
        <Route path="/household/accept" element={<HouseholdAccept />} />
        {/* /import was the standalone Import Center; it now lives as a tab
            inside /accounts. Redirect with `replace` so the back button
            doesn't bounce the user into a 404. */}
        <Route path="/import" element={<Navigate to="/accounts?tab=add" replace />} />
        <Route path="/tax" element={<TaxHub />} />
        <Route path="/optimize" element={<TaxHub />} />
        <Route path="/harvest" element={<TaxHub />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </Suspense>
  );
};

function App() {
  return (
    <ErrorBoundary>
      <MotionProvider>
      <LargeTextProvider>
      <ThemeProvider>
        <SecondaryColorsProvider>
          <AccentBarsProvider>
            <TopbarLogoProvider>
            <StarredStocksProvider>
              <AuthProvider>
                <QueryClientProvider client={queryClientInstance}>
                  <PortfolioDataProvider>
                    <LiveDataProvider>
                    <Router>
                      <SidebarProvider>
                        <CurrencyProvider>
                          <PrivacyProvider>
                            <ResearchWindowProvider>
                              <ProfilePictureProvider>
                                <FloatingHoldingsProvider>
                                  <CustomCursor />
                                  <AuthenticatedApp />
                                </FloatingHoldingsProvider>
                              </ProfilePictureProvider>
                            </ResearchWindowProvider>
                          </PrivacyProvider>
                        </CurrencyProvider>
                      </SidebarProvider>
                    </Router>
                    </LiveDataProvider>
                  </PortfolioDataProvider>
                  <Toaster />
                </QueryClientProvider>
              </AuthProvider>
            </StarredStocksProvider>
            </TopbarLogoProvider>
          </AccentBarsProvider>
        </SecondaryColorsProvider>
      </ThemeProvider>
      </LargeTextProvider>
      </MotionProvider>
    </ErrorBoundary>
  );
}

export default App;
