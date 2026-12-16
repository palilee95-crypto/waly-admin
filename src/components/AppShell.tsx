import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Wallet,
  Store,
  QrCode,
  LifeBuoy,
  Search,
  LogOut,
  Plus,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getEnvInfo } from '../lib/format';
import { CommandPalette } from './CommandPalette';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/finance', label: 'Finance & LHDN', icon: Wallet, end: false },
  { to: '/merchants', label: 'Merchants', icon: Store, end: false },
  { to: '/stands', label: 'Stands & QR', icon: QrCode, end: false },
  { to: '/support', label: 'Support Tools', icon: LifeBuoy, end: false },
];

export const AppShell: React.FC = () => {
  const { admin, logout } = useAuth();
  const navigate = useNavigate();
  const env = getEnvInfo();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-hairline bg-paper/80 backdrop-blur-sm sticky top-0 h-screen">
        {/* Brand */}
        <div className="px-5 pt-5 pb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/risev-logo.png"
              alt="Risev"
              className="w-8 h-8 rounded-xl object-contain bg-risev p-1 shadow-sm shrink-0"
            />
            <div className="min-w-0">
              <p className="font-display font-bold text-sm tracking-tight text-ink leading-none">
                Risev Admin
              </p>
              <p className="text-[11px] text-ink-muted mt-1 leading-none">Command &amp; Finance</p>
            </div>
          </div>
          <span
            title={env.apiUrl}
            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
              env.isStaging
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${env.isStaging ? 'bg-amber-500' : 'bg-emerald-500'}`}
            />
            {env.isStaging ? 'STG' : 'PROD'}
          </span>
        </div>

        {/* Cmd+K Search Trigger */}
        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-canvas hover:bg-subtle border border-hairline text-xs text-ink-muted transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              <span>Quick jump…</span>
            </span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-paper border border-hairline text-ink-muted">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-risev-soft text-ink font-semibold shadow-[inset_0_0_0_1px_rgba(255,199,0,0.45)]'
                    : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-ink' : 'text-ink-muted group-hover:text-ink-secondary'
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Primary Quick Capture CTA */}
        <div className="px-4 py-3">
          <button
            type="button"
            onClick={() => navigate('/finance?new=expense')}
            className="btn-primary w-full justify-center py-2.5 text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Snap / Upload Receipt</span>
          </button>
        </div>

        {/* Account footer */}
        <div className="px-4 py-3.5 border-t border-hairline flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink truncate">{admin?.email || 'Superuser'}</p>
            <p className="text-[11px] text-ink-muted truncate">Founder · Superuser</p>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className="p-2 rounded-xl text-ink-muted hover:text-ink hover:bg-subtle transition-colors shrink-0"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-paper/95 backdrop-blur border-b border-hairline px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="p-1.5 -ml-1.5 rounded-lg text-ink-secondary hover:bg-subtle"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <img
            src="/risev-logo.png"
            alt="Risev"
            className="w-7 h-7 rounded-lg object-contain bg-risev p-0.5 shrink-0"
          />
          <span className="font-display font-bold text-sm tracking-tight text-ink truncate">
            Risev Admin
          </span>
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
              env.isStaging
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {env.isStaging ? 'STG' : 'PROD'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="p-2 rounded-xl bg-canvas border border-hairline text-ink-secondary"
            aria-label="Search"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/finance?new=expense')}
            className="inline-flex items-center gap-1 rounded-xl bg-risev text-ink font-semibold text-xs px-3 py-2 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Receipt</span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 max-w-[82vw] bg-paper h-full flex flex-col shadow-float">
            <div className="px-5 h-14 border-b border-hairline flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src="/risev-logo.png"
                  alt="Risev"
                  className="w-7 h-7 rounded-lg object-contain bg-risev p-0.5"
                />
                <span className="font-display font-bold text-sm">Risev Admin</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                      isActive ? 'bg-risev-soft text-ink font-semibold' : 'text-ink-secondary'
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="p-4 border-t border-hairline flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate">{admin?.email}</p>
                <p className="text-[11px] text-ink-muted truncate">{env.apiUrl}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="p-2 rounded-xl text-ink-muted hover:text-ink hover:bg-subtle"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 pb-20 lg:pb-10">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-8">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-paper/95 backdrop-blur border-t border-hairline px-2 py-1.5 grid grid-cols-5 gap-1"
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium transition-colors ${
                isActive ? 'text-ink font-semibold bg-risev-soft' : 'text-ink-muted'
              }`
            }
          >
            <Icon className="w-4 h-4" />
            <span className="truncate max-w-full px-1">{label.split(' ')[0]}</span>
          </NavLink>
        ))}
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
};
