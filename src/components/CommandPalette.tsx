import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  LayoutDashboard,
  Wallet,
  Store,
  QrCode,
  Truck,
  PlayCircle,
  LifeBuoy,
  Receipt,
  Repeat,
  Phone,
  ArrowRight,
  X,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { appendNonDemoFilter, isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface SearchResult {
  id: string;
  group: 'Action' | 'Page' | 'Merchant' | 'Stand Code';
  title: string;
  subtitle?: string;
  path: string;
  icon: React.ReactNode;
}

const STATIC_ITEMS: SearchResult[] = [
  {
    id: 'act-receipt',
    group: 'Action',
    title: 'Upload Receipt / Log Expense',
    subtitle: 'Open split-screen LHDN receipt vault drawer',
    path: '/finance?new=expense',
    icon: <Receipt className="w-4 h-4 text-amber-700" />,
  },
  {
    id: 'act-income',
    group: 'Action',
    title: 'Record Manual Income',
    subtitle: 'Log TikTok payout, WhatsApp transfer, or stand sale',
    path: '/finance?new=income',
    icon: <Wallet className="w-4 h-4 text-emerald-700" />,
  },
  {
    id: 'act-swap',
    group: 'Action',
    title: 'Swap Replacement Stand',
    subtitle: 'Bind a new QR code & preserve merchant quota',
    path: '/stands?tab=replace',
    icon: <Repeat className="w-4 h-4 text-ink-secondary" />,
  },
  {
    id: 'act-lookup',
    group: 'Action',
    title: 'Phone Lookup & Test Store Reset',
    subtitle: 'Find a merchant or customer across PocketBase',
    path: '/support',
    icon: <Phone className="w-4 h-4 text-ink-secondary" />,
  },
  {
    id: 'pg-overview',
    group: 'Page',
    title: 'Overview',
    subtitle: 'Executive metrics, cashflow & LHDN readiness',
    path: '/',
    icon: <LayoutDashboard className="w-4 h-4 text-ink-muted" />,
  },
  {
    id: 'pg-finance',
    group: 'Page',
    title: 'Finance & LHDN Vault',
    subtitle: 'P&L, receipts, owner draws & 1-click Tax Pack',
    path: '/finance',
    icon: <Wallet className="w-4 h-4 text-ink-muted" />,
  },
  {
    id: 'pg-merchants',
    group: 'Page',
    title: 'Merchants & Plans',
    subtitle: 'Stores, PRO plans, customer quotas & booking caps',
    path: '/merchants',
    icon: <Store className="w-4 h-4 text-ink-muted" />,
  },
  {
    id: 'pg-stands',
    group: 'Page',
    title: 'Stands & QR Codes',
    subtitle: 'Batch generator, 29mm sticker PDF, swaps & demo stands',
    path: '/stands',
    icon: <QrCode className="w-4 h-4 text-ink-muted" />,
  },
  {
    id: 'pg-shipments',
    group: 'Page',
    title: 'Stand Shipments',
    subtitle: 'Pack extra-branch NFC stands, copy address & paste tracking',
    path: '/shipments',
    icon: <Truck className="w-4 h-4 text-ink-muted" />,
  },
  {
    id: 'pg-tiktok',
    group: 'Page',
    title: 'TikTok Hub',
    subtitle: 'Profile growth, Top Videos, Comment Leads, Shop P&L & Ads ROAS',
    path: '/tiktok',
    icon: <PlayCircle className="w-4 h-4 text-ink-muted" />,
  },
  {
    id: 'pg-support',
    group: 'Page',
    title: 'Support Tools',
    subtitle: 'Phone lookup, test resets & admin audit trail',
    path: '/support',
    icon: <LifeBuoy className="w-4 h-4 text-ink-muted" />,
  },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [liveResults, setLiveResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setLiveResults([]);
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setLiveResults([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const hasDemoCol = await supportsIsDemoFilter();
        const mFilter = appendNonDemoFilter(
          pb.filter('name ~ {:q} || pwa_slug ~ {:q}', { q }),
          'is_demo',
          hasDemoCol
        );

        const [merchantsRes, codesRes] = await Promise.all([
          pb
            .collection('merchants')
            .getList(1, 5, { filter: mFilter, sort: '-created', requestKey: null })
            .catch(() => ({ items: [] })),
          pb
            .collection('activation_codes')
            .getList(1, 4, {
              filter: pb.filter(
                '(code ~ {:code} || remark ~ {:q}) && plan != "affiliate_demo" && code !~ "RSVD-"',
                { code: q.toUpperCase(), q }
              ),
              sort: '-created',
              expand: 'redeemed_by',
              requestKey: null,
            })
            .catch(() => ({ items: [] })),
        ]);

        if (cancelled) return;

        const mapped: SearchResult[] = [];
        for (const m of (merchantsRes.items as any[]).filter((item) => !isDemoRecord(item))) {
          mapped.push({
            id: `m-${m.id}`,
            group: 'Merchant',
            title: m.name || 'Unnamed Store',
            subtitle: `${m.category || 'General'} · ${m.status || 'active'}`,
            path: `/merchants?open=${encodeURIComponent(m.id)}`,
            icon: <Store className="w-4 h-4 text-ink-secondary" />,
          });
        }
        for (const c of codesRes.items as any[]) {
          const storeName = c.expand?.redeemed_by?.name;
          mapped.push({
            id: `c-${c.id}`,
            group: 'Stand Code',
            title: c.code,
            subtitle: c.is_redeemed
              ? `Redeemed by ${storeName || c.redeemed_by} · Quota ${c.quota || 500}`
              : `Available · Quota ${c.quota || 500}`,
            path: `/stands?search=${encodeURIComponent(c.code)}`,
            icon: <QrCode className="w-4 h-4 text-ink-secondary" />,
          });
        }
        setLiveResults(mapped);
        setActiveIndex(0);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  if (!open) return null;

  const qLower = query.trim().toLowerCase();
  const filteredStatic = qLower
    ? STATIC_ITEMS.filter(
        (item) =>
          item.title.toLowerCase().includes(qLower) ||
          (item.subtitle || '').toLowerCase().includes(qLower)
      )
    : STATIC_ITEMS;

  const combined = [...liveResults, ...filteredStatic];

  const handleSelect = (item: SearchResult) => {
    onClose();
    navigate(item.path);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (combined.length ? (prev + 1) % combined.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (combined.length ? (prev - 1 + combined.length) % combined.length : 0));
    } else if (e.key === 'Enter' && combined[activeIndex]) {
      e.preventDefault();
      handleSelect(combined[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-ink/35 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl bg-paper border border-black/[0.06] rounded-[28px] shadow-float overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-hairline">
          <Search className="w-4 h-4 text-ink-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to page, merchant name, stand code, or action…"
            className="w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          {searching && (
            <span className="text-[11px] font-medium text-ink-muted shrink-0">Searching…</span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-subtle hover:bg-hairline flex items-center justify-center text-ink-secondary"
            aria-label="Close command palette"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {combined.length === 0 ? (
            <div className="py-10 text-center text-sm text-ink-muted">
              No matching merchants, codes, or actions for “{query}”.
            </div>
          ) : (
            combined.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(item)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    isSelected ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-subtle/60'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-canvas border border-hairline flex items-center justify-center shrink-0">
                    {item.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ink truncate">{item.title}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-canvas border border-hairline text-ink-muted">
                        {item.group}
                      </span>
                    </div>
                    {item.subtitle && (
                      <p className="text-xs text-ink-muted truncate mt-0.5">{item.subtitle}</p>
                    )}
                  </div>
                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 transition-opacity ${
                      isSelected ? 'opacity-100 text-ink' : 'opacity-0'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-hairline bg-canvas/70 flex items-center justify-between text-[11px] text-ink-muted">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="px-1.5 py-0.5 rounded border border-hairline bg-paper font-mono text-[10px]">↑↓</kbd>{' '}
              Navigate
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded border border-hairline bg-paper font-mono text-[10px]">↵</kbd>{' '}
              Open
            </span>
          </div>
          <span>
            <kbd className="px-1.5 py-0.5 rounded border border-hairline bg-paper font-mono text-[10px]">ESC</kbd>{' '}
            Close
          </span>
        </div>
      </div>
    </div>
  );
};
