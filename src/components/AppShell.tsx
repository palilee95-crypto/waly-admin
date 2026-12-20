import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  LayoutGrid,
  Wallet,
  Store,
  QrCode,
  Truck,
  PlayCircle,
  Headphones,
  Settings,
  Search,
  Bell,
  ChevronDown,
  LogOut,
  AlertTriangle,
  Crown,
  Package,
  CheckCircle2,
  Menu,
  X,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { pb } from '../lib/pocketbase';
import { appendNonDemoFilter, isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';
import { getEnvInfo } from '../lib/format';
import {
  ADMIN_SETTINGS_EVENT,
  loadAdminSettings,
} from '../lib/adminSettings';
import { CommandPalette } from './CommandPalette';
import { SettingsModal } from './SettingsModal';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutGrid, end: true },
  { to: '/finance', label: 'Finance & LHDN', icon: Wallet, end: false },
  { to: '/merchants', label: 'Merchants', icon: Store, end: false },
  { to: '/stands', label: 'Stands & QR', icon: QrCode, end: false },
  { to: '/shipments', label: 'Shipments', icon: Truck, end: false },
  { to: '/tiktok', label: 'TikTok', icon: PlayCircle, end: false },
  { to: '/support', label: 'Support', icon: Headphones, end: false },
];

interface AlertItem {
  id: string;
  title: string;
  detail: string;
  tone: 'amber' | 'rose' | 'blue';
  to: string;
  icon: 'receipt' | 'pro' | 'stand';
}

export const AppShell: React.FC = () => {
  const { admin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const env = getEnvInfo();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [pendingShipmentsCount, setPendingShipmentsCount] = useState(0);

  const bellRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLDivElement>(null);

  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const settings = loadAdminSettings();
      const currentYear = dayjs().year();
      const now = dayjs();
      const in7Days = now.add(7, 'day');
      const hasDemoCol = await supportsIsDemoFilter();
      const subFilter = appendNonDemoFilter(
        '(status = "active" || status = "trialing")',
        'merchant.is_demo',
        hasDemoCol
      );

      const [txns, standsPage, subs, shipmentsRes] = await Promise.all([
        pb
          .collection('company_transactions')
          .getFullList({
            filter: `tax_year = ${currentYear} && txn_type = "expense"`,
            fields: 'id,receipt_file,receipt_status',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('activation_codes')
          .getList(1, 1, {
            filter: 'is_redeemed = false && plan != "affiliate_demo"',
            requestKey: null,
          })
          .catch(() => ({ totalItems: 999 })),
        pb
          .collection('subscriptions')
          .getFullList({
            filter: subFilter,
            expand: 'merchant',
            fields: 'id,plan,status,current_period_end,is_test,expand.merchant.id,expand.merchant.is_demo,expand.merchant.name',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .send<{ counts?: { pending_shipment?: number } }>('/api/risev/admin/stand-shipments', {
            method: 'GET',
            requestKey: null,
          })
          .catch(() => null),
      ]);

      const next: AlertItem[] = [];

      const pendingShipCount = Number(shipmentsRes?.counts?.pending_shipment || 0);
      setPendingShipmentsCount(pendingShipCount);
      if (pendingShipCount > 0) {
        next.push({
          id: 'pending-stand-shipments',
          title: `${pendingShipCount} stand order${pendingShipCount === 1 ? '' : 's'} ready to ship`,
          detail: 'Pack free extra-branch NFC stand(s) & paste tracking number.',
          tone: 'amber',
          to: '/shipments',
          icon: 'stand',
        });
      }

      let missingCount = 0;
      for (const t of txns as any[]) {
        const files = Array.isArray(t.receipt_file)
          ? t.receipt_file
          : t.receipt_file
            ? [t.receipt_file]
            : [];
        if (files.length === 0 && t.receipt_status !== 'not_required' && t.receipt_status !== 'attached') {
          missingCount += 1;
        }
      }
      if (missingCount > 0) {
        next.push({
          id: 'missing-receipts',
          title: `${missingCount} missing receipt${missingCount === 1 ? '' : 's'} (YA ${currentYear})`,
          detail: 'Attach proof to keep LHDN 7-year compliance at 100%.',
          tone: 'amber',
          to: '/finance?filter=missing',
          icon: 'receipt',
        });
      }

      let expiringCount = 0;
      for (const s of subs as any[]) {
        if (s.is_test === true || !s.current_period_end) continue;
        if (s.plan !== 'pro' && s.plan !== 'business' && s.plan !== 'enterprise') continue;
        if (s.expand?.merchant && isDemoRecord(s.expand.merchant)) continue;
        const end = dayjs(s.current_period_end);
        if (end.isAfter(now) && end.isBefore(in7Days)) {
          expiringCount += 1;
        }
      }
      if (expiringCount > 0) {
        next.push({
          id: 'expiring-pro',
          title: `${expiringCount} PRO / trial store${expiringCount === 1 ? '' : 's'} expiring soon`,
          detail: 'Ending within the next 7 days — follow up on renewal.',
          tone: 'blue',
          to: '/merchants',
          icon: 'pro',
        });
      }

      if (settings.lowStandThreshold > 0 && standsPage.totalItems < settings.lowStandThreshold) {
        next.push({
          id: 'low-stands',
          title: `Low stand stock (${standsPage.totalItems} available)`,
          detail: `Below your ${settings.lowStandThreshold}-stand alert threshold. Generate a new A4 sheet.`,
          tone: 'rose',
          to: '/stands?action=generate',
          icon: 'stand',
        });
      }

      setAlerts(next);
    } finally {
      setAlertsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts, location.pathname]);

  useEffect(() => {
    const onSettingsChanged = () => loadAlerts();
    window.addEventListener(ADMIN_SETTINGS_EVENT, onSettingsChanged);
    return () => window.removeEventListener(ADMIN_SETTINGS_EVENT, onSettingsChanged);
  }, [loadAlerts]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setBellOpen(false);
        setAvatarOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
      if (avatarRef.current && !avatarRef.current.contains(e.target as Node)) {
        setAvatarOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const initials = (() => {
    const email = String(admin?.email || '').trim();
    if (!email) return 'RA';
    const local = email.split('@')[0] || 'RA';
    const parts = local.split(/[._-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return local.slice(0, 2).toUpperCase();
  })();

  return (
    <div className="min-h-screen risev-ambient-bg text-ink flex flex-col">
      {/* Floating White Top Navbar */}
      <header className="sticky top-0 z-30 bg-paper/90 backdrop-blur-md border-b border-black/[0.04] shadow-[0_4px_24px_-12px_rgba(20,20,22,0.08)]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Left: Mobile Menu + Risev Brand + Admin Pill */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-9 h-9 rounded-full bg-subtle flex items-center justify-center text-ink-secondary hover:text-ink"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center group focus:outline-none pl-0.5"
              aria-label="Risev Admin Home"
            >
              <img
                src="/risev-wordmark.png"
                alt="Risev"
                className="h-[21px] sm:h-[23px] w-auto object-contain shrink-0 group-hover:opacity-80 transition-opacity"
              />
            </button>

            <span
              title={env.apiUrl}
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${
                env.isStaging
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-subtle text-ink-secondary border-black/[0.04]'
              }`}
            >
              {env.isStaging && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
              {env.isStaging ? 'Admin · STG' : 'Admin'}
            </span>
          </div>

          {/* Center: Floating Pill Navigation (Desktop) */}
          <nav
            className="hidden lg:flex items-center gap-1 p-1 rounded-full bg-subtle/85 border border-black/[0.03]"
            aria-label="Primary navigation"
          >
            {NAV_ITEMS.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-3 xl:px-4 py-1.5 rounded-full text-[13px] font-semibold transition-all whitespace-nowrap ${
                    isActive
                      ? 'bg-risev text-ink shadow-pill'
                      : 'text-ink-secondary hover:text-ink hover:bg-paper/70'
                  }`
                }
              >
                <span>{label}</span>
                {to === '/shipments' && pendingShipmentsCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10px] font-extrabold bg-[#1C1D22] text-[#FFC700] num">
                    {pendingShipmentsCount}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          {/* Right: Cmd+K Search + Live Notification Bell + Avatar Dropdown */}
          <div className="flex items-center gap-2">
            {/* Search Pill */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="h-9 px-3 rounded-full bg-subtle/85 hover:bg-subtle border border-black/[0.04] flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink transition-colors"
              aria-label="Quick search"
            >
              <Search className="w-3.5 h-3.5" />
              <kbd className="hidden sm:inline font-mono text-[11px] font-semibold text-ink-muted">
                ⌘K
              </kbd>
            </button>

            {/* Notification Bell Popover */}
            <div ref={bellRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setBellOpen((prev) => !prev);
                  setAvatarOpen(false);
                }}
                aria-label="Notifications"
                aria-expanded={bellOpen}
                className="w-9 h-9 rounded-full bg-subtle/85 hover:bg-subtle border border-black/[0.04] flex items-center justify-center text-ink-secondary hover:text-ink transition-colors relative"
              >
                <Bell className="w-4 h-4" />
                {alerts.length > 0 && (
                  <span className="w-2.5 h-2.5 rounded-full bg-risev ring-2 ring-paper absolute top-1.5 right-1.5" />
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 mt-2.5 w-80 max-w-[calc(100vw-2rem)] bg-paper rounded-3xl shadow-float border border-black/[0.06] overflow-hidden z-50">
                  <div className="px-4 py-3.5 border-b border-hairline flex items-center justify-between">
                    <div>
                      <p className="font-display text-sm font-bold text-ink">Action Alerts</p>
                      <p className="text-[11px] text-ink-muted">Live LHDN, PRO &amp; stand checks</p>
                    </div>
                    <button
                      type="button"
                      onClick={loadAlerts}
                      disabled={alertsLoading}
                      aria-label="Refresh alerts"
                      className="w-7 h-7 rounded-full hover:bg-subtle flex items-center justify-center text-ink-muted hover:text-ink"
                      title="Refresh alerts"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${alertsLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  <div className="p-2.5 max-h-80 overflow-y-auto">
                    {alerts.length === 0 ? (
                      <div className="py-7 text-center px-3">
                        <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-2">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <p className="text-xs font-bold text-ink">All clear</p>
                        <p className="text-[11px] text-ink-muted mt-0.5">
                          0 missing receipts, healthy stand stock, no urgent renewals.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {alerts.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setBellOpen(false);
                              navigate(a.to);
                            }}
                            className="w-full text-left p-3 rounded-2xl hover:bg-subtle/80 transition-colors flex items-start gap-2.5"
                          >
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                a.tone === 'amber'
                                  ? 'bg-amber-50 text-amber-700'
                                  : a.tone === 'rose'
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-sky-50 text-sky-700'
                              }`}
                            >
                              {a.icon === 'receipt' ? (
                                <AlertTriangle className="w-4 h-4" />
                              ) : a.icon === 'pro' ? (
                                <Crown className="w-4 h-4" />
                              ) : (
                                <Package className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-ink">{a.title}</p>
                              <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">
                                {a.detail}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Avatar Pill Dropdown */}
            <div ref={avatarRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setAvatarOpen((prev) => !prev);
                  setBellOpen(false);
                }}
                aria-label="Account menu"
                aria-expanded={avatarOpen}
                className="h-9 pl-1 pr-2.5 rounded-full bg-subtle/85 hover:bg-subtle border border-black/[0.04] flex items-center gap-1.5 transition-colors"
              >
                <span className="w-7 h-7 rounded-full bg-[#1C1D22] text-white text-[11px] font-bold flex items-center justify-center tracking-wide">
                  {initials}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />
              </button>

              {avatarOpen && (
                <div className="absolute right-0 mt-2.5 w-60 bg-paper rounded-3xl shadow-float border border-black/[0.06] overflow-hidden z-50 p-2">
                  <div className="px-3 py-2.5 border-b border-hairline mb-1">
                    <p className="text-xs font-bold text-ink truncate">
                      {admin?.email || 'Superuser'}
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5 flex items-center gap-1.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          env.isStaging ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                      />
                      {env.isStaging ? 'Staging API' : 'Production Live'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-2xl text-xs font-semibold text-ink-secondary hover:bg-subtle hover:text-ink transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Workspace &amp; LHDN Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-2xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-ink/35 backdrop-blur-[3px] flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="w-72 max-w-[84vw] bg-paper h-full flex flex-col shadow-float rounded-r-3xl"
          >
            <div className="px-5 h-16 border-b border-hairline flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src="/risev-wordmark.png"
                  alt="Risev"
                  className="h-5 w-auto object-contain shrink-0"
                />
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-subtle text-ink-secondary">
                  Admin
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-8 h-8 rounded-full bg-subtle flex items-center justify-center text-ink-muted hover:text-ink"
                aria-label="Close menu"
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
                    `flex items-center gap-3 px-4 py-2.5 rounded-full text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-risev text-ink shadow-pill'
                        : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span className="flex-1">{label}</span>
                  {to === '/shipments' && pendingShipmentsCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-extrabold bg-[#1C1D22] text-[#FFC700] num">
                      {pendingShipmentsCount}
                    </span>
                  )}
                </NavLink>
              ))}
            </nav>

            <div className="px-4 py-3 space-y-2 border-t border-hairline">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/finance?new=expense');
                }}
                className="btn-primary w-full text-xs py-2.5"
              >
                <Plus className="w-4 h-4" />
                Upload Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSettingsOpen(true);
                }}
                className="btn-secondary w-full text-xs py-2"
              >
                <Settings className="w-3.5 h-3.5" />
                Workspace Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Workspace Body: Floating Left Icon Rail + Main Canvas */}
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-7 flex items-start gap-6">
        {/* Floating Left Icon Rail (Desktop) */}
        <aside
          aria-label="Quick module rail"
          className="hidden lg:flex flex-col items-center gap-2 sticky top-[88px] shrink-0 bg-paper/95 backdrop-blur-sm border border-black/[0.045] rounded-[28px] p-2 shadow-rail"
        >
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={label}
              aria-label={label}
              className={({ isActive }) =>
                `relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
                  isActive
                    ? 'bg-risev text-ink shadow-pill'
                    : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                }`
              }
            >
              <Icon className="w-[19px] h-[19px]" strokeWidth={2} />
              {to === '/shipments' && pendingShipmentsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-paper" />
              )}
            </NavLink>
          ))}

          <div className="w-6 h-px bg-hairline my-1" />

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Workspace & LHDN Settings"
            aria-label="Workspace & LHDN Settings"
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-ink-secondary hover:bg-subtle hover:text-ink transition-all"
          >
            <Settings className="w-[19px] h-[19px]" strokeWidth={2} />
          </button>
        </aside>

        {/* Main Workspace Canvas */}
        <main className="flex-1 min-w-0">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
