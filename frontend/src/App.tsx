import React, { Suspense, lazy, useEffect, useState } from "react";
import { endpoints } from "./api/endpoints";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { AppLayout, type NavPageId } from "./components/layout/AppLayout";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { LiveStreamProvider, useLiveStream } from "./context/LiveStreamContext";
import { ThemeProvider } from "./context/ThemeContext";
import { VoiceProvider } from "./context/VoiceContext";
import { LoginPage } from "./pages/LoginPage";

// Lazy-load workspace pages (splits Three.js Store3DCanvas out of the initial login bundle)
const OverviewPage = lazy(() => import("./pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const ScanningPage = lazy(() => import("./pages/ScanningPage").then((m) => ({ default: m.ScanningPage })));
const TagEncodingPage = lazy(() => import("./pages/TagEncodingPage").then((m) => ({ default: m.TagEncodingPage })));
const CatalogPage = lazy(() => import("./pages/CatalogPage").then((m) => ({ default: m.CatalogPage })));
const Zone3DPage = lazy(() => import("./pages/Zone3DPage").then((m) => ({ default: m.Zone3DPage })));
const PosPage = lazy(() => import("./pages/PosPage").then((m) => ({ default: m.PosPage })));
const AccuracyPage = lazy(() => import("./pages/AccuracyPage").then((m) => ({ default: m.AccuracyPage })));
const ReturnsPage = lazy(() => import("./pages/ReturnsPage").then((m) => ({ default: m.ReturnsPage })));
const OnlineOrdersPage = lazy(() => import("./pages/OnlineOrdersPage").then((m) => ({ default: m.OnlineOrdersPage })));
const ReportsPage = lazy(() => import("./pages/ReportsPage").then((m) => ({ default: m.ReportsPage })));
const WarehousePage = lazy(() => import("./pages/WarehousePage").then((m) => ({ default: m.WarehousePage })));
const AlertsPage = lazy(() => import("./pages/AlertsPage").then((m) => ({ default: m.AlertsPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));

const AuthenticatedShell: React.FC = () => {
  const [activePage, setActivePage] = useState<NavPageId>("overview");
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const { eventTick } = useLiveStream();

  useEffect(() => {
    endpoints
      .alerts(true)
      .then((res) => setUnreadAlerts(res.length))
      .catch(() => {});
  }, [eventTick, activePage]);

  const renderPage = () => {
    switch (activePage) {
      case "overview":
        return <OverviewPage onNavigate={setActivePage} />;
      case "scanning":
        return <ScanningPage />;
      case "encoding":
        return <TagEncodingPage onNavigate={(p) => setActivePage(p as NavPageId)} />;
      case "catalog":
        return <CatalogPage />;
      case "zone3d":
        return <Zone3DPage />;
      case "pos":
        return <PosPage />;
      case "accuracy":
        return <AccuracyPage />;
      case "returns":
        return <ReturnsPage />;
      case "online-orders":
        return <OnlineOrdersPage />;
      case "reports":
        return <ReportsPage />;
      case "warehouse":
        return <WarehousePage />;
      case "alerts":
        return <AlertsPage onNavigate={setActivePage} />;
      case "settings":
        return <SettingsPage />;
    }
  };

  return (
    <AppLayout
      activePage={activePage}
      onNavigate={setActivePage}
      unreadAlerts={unreadAlerts}
    >
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="p-8 text-sm text-slate-500 dark:text-slate-400">
              Loading module...
            </div>
          }
        >
          {renderPage()}
        </Suspense>
      </ErrorBoundary>
    </AppLayout>
  );
};

const RootRouter: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#090d16] text-xs font-medium text-slate-500 dark:text-slate-400">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <LiveStreamProvider enabled={Boolean(user)}>
      <VoiceProvider>
        <AuthenticatedShell />
      </VoiceProvider>
    </LiveStreamProvider>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RootRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
