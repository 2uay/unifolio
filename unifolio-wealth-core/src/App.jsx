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
import PageErrorBoundary from '@/components/shared/PageErrorBoundary';
import CustomCursor from '@/components/shared/CustomCursor';
import MfaGate from '@/components/auth/MfaGate';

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

const isProDomain = typeof window !== 'undefined' &&
  (window.location.hostname === 'unifolio.pro' || window.location.hostname === 'www.unifolio.pro');

const PageSpinner = () => (
  <div className="fixed inset-0 flex items-center justify-center bg-background">
    <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
  </div>
);

const AuthenticatedApp = () => {
  const { isLoadingAuth, isAuthenticated, isDemoMode, mfaRequired, mfaChecked } = useAuth();
  const location = useLocation();

  // unifolio.pro shows the Plans/pricing page (or the Checkout flow when
  // the CTA was clicked) regardless of auth state.
  if (isProDomain) {
    if (location.pathname === '/checkout') return <Suspense fallback={<PageSpinner />}><Checkout /></Suspense>;
    if (location.pathname === '/checkout/success') return <Suspense fallback={<PageSpinner />}><CheckoutSuccess /></Suspense>;
    return <Suspense fallback={<PageSpinner />}><Plans /></Suspense>;
  }

  // Password reset link — must be reachable without auth
  if (location.pathname === '/reset-password') {
    return <Suspense fallback={<PageSpinner />}><ResetPassword /></Suspense>;
  }

  if (isLoadingAuth) {
    return <PageSpinner />;
  }

  // Not authenticated and not in demo mode → show Welcome page
  if (!isAuthenticated && !isDemoMode) {
    return <Suspense fallback={<PageSpinner />}><Welcome /></Suspense>;
  }

  // AAL2 gate. A signed-in user with a verified TOTP factor whose session is
  // still at aal1 must complete the MFA challenge before the protected app
  // renders. Demo mode is never gated (no real session). Until the AAL probe
  // for the current session resolves, hold a loading state instead of
  // flashing the protected app — this is the fix for the MFA bypass where
  // `isAuthenticated` flipping true rendered the app before the second factor
  // could be enforced.
  if (isAuthenticated && !isDemoMode) {
    if (!mfaChecked) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-background">
          <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
        </div>
      );
    }
    if (mfaRequired) {
      return <MfaGate />;
    }
  }

  return (
    <Suspense fallback={<PageSpinner />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<PageErrorBoundary><Dashboard /></PageErrorBoundary>} />
          <Route path="/holdings" element={<PageErrorBoundary><Holdings /></PageErrorBoundary>} />
          <Route path="/accounts" element={<PageErrorBoundary><Accounts /></PageErrorBoundary>} />
          <Route path="/performance" element={<PageErrorBoundary><Performance /></PageErrorBoundary>} />
          <Route path="/transactions" element={<PageErrorBoundary><Transactions /></PageErrorBoundary>} />
          <Route path="/insights" element={<PageErrorBoundary><InsightsHub /></PageErrorBoundary>} />
          <Route path="/behavioral" element={<PageErrorBoundary><InsightsHub /></PageErrorBoundary>} />
          <Route path="/notes" element={<PageErrorBoundary><Notes /></PageErrorBoundary>} />
          {/* /institutions removed — use /import for connection management */}
          <Route path="/instructions" element={<PageErrorBoundary><Instructions /></PageErrorBoundary>} />
          <Route path="/privacy" element={<PageErrorBoundary><PrivacyAndData /></PageErrorBoundary>} />
          <Route path="/community" element={<PageErrorBoundary><Community /></PageErrorBoundary>} />
          <Route path="/learn" element={<PageErrorBoundary><Learn /></PageErrorBoundary>} />
          <Route path="/plans" element={<PageErrorBoundary><Plans /></PageErrorBoundary>} />
          <Route path="/checkout" element={<PageErrorBoundary><Checkout /></PageErrorBoundary>} />
          <Route path="/checkout/success" element={<PageErrorBoundary><CheckoutSuccess /></PageErrorBoundary>} />
          <Route path="/household/accept" element={<PageErrorBoundary><HouseholdAccept /></PageErrorBoundary>} />
          {/* /import was the standalone Import Center; it now lives as a tab
              inside /accounts. Redirect with `replace` so the back button
              doesn't bounce the user into a 404. */}
          <Route path="/import" element={<Navigate to="/accounts?tab=add" replace />} />
          <Route path="/tax" element={<PageErrorBoundary><TaxHub /></PageErrorBoundary>} />
          <Route path="/optimize" element={<PageErrorBoundary><TaxHub /></PageErrorBoundary>} />
          <Route path="/harvest" element={<PageErrorBoundary><TaxHub /></PageErrorBoundary>} />
          <Route path="/settings" element={<PageErrorBoundary><Settings /></PageErrorBoundary>} />
          <Route path="/profile" element={<PageErrorBoundary><Profile /></PageErrorBoundary>} />
        </Route>
        <Route path="*" element={<ErrorBoundary><PageNotFound /></ErrorBoundary>} />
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
