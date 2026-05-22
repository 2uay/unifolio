import { lazy, Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { SidebarProvider } from '@/lib/SidebarContext';
import { CurrencyProvider } from '@/lib/CurrencyContext';
import { PrivacyProvider } from '@/lib/PrivacyContext.jsx';
import { ResearchWindowProvider } from '@/lib/ResearchWindowContext';
import { ThemeProvider } from '@/lib/ThemeContext';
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
import MfaGate from '@/components/auth/MfaGate';

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Holdings = lazy(() => import('@/pages/Holdings'));
const Accounts = lazy(() => import('@/pages/Accounts'));
const Performance = lazy(() => import('@/pages/Performance'));
const Transactions = lazy(() => import('@/pages/Transactions'));
const Insights = lazy(() => import('@/pages/Insights'));
const Instructions = lazy(() => import('@/pages/Instructions'));
const PrivacyAndData = lazy(() => import('@/pages/PrivacyAndData'));
const ImportCenter = lazy(() => import('@/pages/ImportCenter'));
const TaxReport = lazy(() => import('@/pages/TaxReport'));
const Settings = lazy(() => import('@/pages/Settings'));
const Profile = lazy(() => import('@/pages/Profile'));
const ProLanding = lazy(() => import('@/pages/ProLanding'));
const Plans = lazy(() => import('@/pages/Plans'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const Welcome = lazy(() => import('@/pages/Welcome'));
const Community = lazy(() => import('@/pages/Community'));
const Learn = lazy(() => import('@/pages/Learn'));
const Checkout = lazy(() => import('@/pages/Checkout'));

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
    return (
      <ErrorBoundary key={location.pathname}>
        <Suspense fallback={<PageSpinner />}>
          {location.pathname === '/checkout' ? <Checkout /> : <Plans />}
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Password reset link — must be reachable without auth
  if (location.pathname === '/reset-password') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<PageSpinner />}>
          <ResetPassword />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (isLoadingAuth) {
    return <PageSpinner />;
  }

  // Not authenticated and not in demo mode → show Welcome page
  if (!isAuthenticated && !isDemoMode) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<PageSpinner />}>
          <Welcome />
        </Suspense>
      </ErrorBoundary>
    );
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
          <Route path="/" element={<Dashboard />} />
          <Route path="/holdings" element={<Holdings />} />
          <Route path="/accounts" element={<Accounts />} />
          {/* <Route path="/debts" element={<DebtsAndBalances />} /> */}
          <Route path="/performance" element={<Performance />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/insights" element={<Insights />} />
          {/* /institutions removed — use /import for connection management */}
          <Route path="/instructions" element={<Instructions />} />
          <Route path="/privacy" element={<PrivacyAndData />} />
          <Route path="/community" element={<Community />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/plans" element={<Plans />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/import" element={<ImportCenter />} />
          <Route path="/tax" element={<TaxReport />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<ErrorBoundary><PageNotFound /></ErrorBoundary>} />
      </Routes>
    </Suspense>
  );
};

function App() {
  return (
    <ErrorBoundary>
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
    </ErrorBoundary>
  );
}

export default App;
