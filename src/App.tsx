import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AppShell } from './components/AppShell';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { FinancePage } from './pages/FinancePage';
import { MerchantsPage } from './pages/MerchantsPage';
import { StandsPage } from './pages/StandsPage';
import { ShipmentsPage } from './pages/ShipmentsPage';
import { SupportToolsPage } from './pages/SupportToolsPage';
import { TikTokPage } from './pages/TikTokPage';

const AppRoutes: React.FC = () => {
  const { admin, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/risev-logo.png"
            alt="Risev"
            className="w-10 h-10 rounded-2xl object-contain bg-risev p-1.5 shadow-sm"
          />
          <p className="text-xs font-medium text-ink-muted">Verifying superuser session…</p>
        </div>
      </div>
    );
  }

  if (!admin) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/finance" element={<FinancePage />} />
        <Route path="/merchants" element={<MerchantsPage />} />
        <Route path="/stands" element={<StandsPage />} />
        <Route path="/shipments" element={<ShipmentsPage />} />
        <Route path="/tiktok" element={<TikTokPage />} />
        <Route path="/support" element={<SupportToolsPage />} />
      </Route>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
