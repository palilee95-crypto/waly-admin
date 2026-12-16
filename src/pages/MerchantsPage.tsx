import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Search,
  RefreshCw,
  Crown,
  Store,
  ChevronRight,
  Package,
  Clock,
  ArrowUpRight,
  Flame,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { appendNonDemoFilter, isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';
import { formatDate } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { MerchantDetailDrawer } from '../components/MerchantDetailDrawer';
import { GrowthRadarSection } from '../components/GrowthRadarSection';

export const MerchantsPage: React.FC = () => {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeView, setActiveView] = useState<'directory' | 'radar'>('directory');
  const [merchants, setMerchants] = useState<any[]>([]);
  const [subByMerchant, setSubByMerchant] = useState<Map<string, any>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | 'pro' | 'stand_bundle'>('all');
  const [selectedMerchantId, setSelectedMerchantId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const hasDemoCol = await supportsIsDemoFilter();
      const nonDemoFilter = appendNonDemoFilter('', 'is_demo', hasDemoCol);

      const [mList, sList] = await Promise.all([
        pb
          .collection('merchants')
          .getFullList({
            filter: nonDemoFilter,
            sort: '-created',
            expand: 'owner',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('subscriptions')
          .getFullList({
            sort: '-updated',
            requestKey: null,
          })
          .catch(() => []),
      ]);

      const map = new Map<string, any>();
      for (const s of sList as any[]) {
        if (!map.has(s.merchant)) map.set(s.merchant, s);
      }

      setMerchants((mList as any[]).filter((m) => !isDemoRecord(m)));
      setSubByMerchant(map);
    } catch (err: any) {
      toast.error('Failed to load merchants', err?.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const openId = searchParams.get('open');
    const tabParam = searchParams.get('tab');
    let dirty = false;
    const next = new URLSearchParams(searchParams);

    if (openId) {
      setSelectedMerchantId(openId);
      next.delete('open');
      dirty = true;
    }
    if (tabParam === 'radar' || tabParam === 'directory') {
      setActiveView(tabParam);
      next.delete('tab');
      dirty = true;
    }
    if (dirty) {
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const isActiveProSub = (sub: any): boolean => {
    if (!sub) return false;
    if (sub.plan !== 'pro' && sub.plan !== 'business' && sub.plan !== 'enterprise') return false;
    if (sub.status !== 'active' && sub.status !== 'trialing') return false;
    if (sub.current_period_end && dayjs(sub.current_period_end).isBefore(dayjs())) return false;
    return true;
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchants.filter((m) => {
      const sub = subByMerchant.get(m.id);
      const isPro = isActiveProSub(sub);

      if (planFilter === 'pro' && !isPro) return false;
      if (planFilter === 'stand_bundle' && isPro) return false;

      if (!q) return true;
      return (
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.id || '').toLowerCase().includes(q) ||
        String(m.pwa_slug || '').toLowerCase().includes(q) ||
        String(m.expand?.owner?.phone || '').toLowerCase().includes(q) ||
        String(m.expand?.owner?.name || '').toLowerCase().includes(q)
      );
    });
  }, [merchants, subByMerchant, planFilter, search]);

  const stats = useMemo(() => {
    let proCount = 0;
    let expiringSoon = 0;
    let joinedLast30d = 0;
    const now = dayjs();
    const in7d = now.add(7, 'day');
    const ago30d = now.subtract(30, 'day');

    for (const m of merchants) {
      if (m.created && dayjs(m.created).isAfter(ago30d)) joinedLast30d += 1;
      const sub = subByMerchant.get(m.id);
      if (isActiveProSub(sub)) {
        proCount += 1;
        if (sub?.current_period_end) {
          const end = dayjs(sub.current_period_end);
          if (end.isAfter(now) && end.isBefore(in7d)) expiringSoon += 1;
        }
      }
    }
    return {
      proCount,
      standBundleCount: merchants.length - proCount,
      expiringSoon,
      joinedLast30d,
    };
  }, [merchants, subByMerchant]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-ink">
            Merchants &amp; Plans
          </h1>
          <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-paper/90 border border-black/[0.045] text-ink-secondary">
            Demo-isolated
          </span>
        </div>

        {activeView === 'directory' && (
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="btn-secondary text-xs py-2 px-3.5 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      {/* Sub-Tabs Pill Bar: Directory | Growth & PRO Radar */}
      <div className="inline-flex items-center gap-1 p-1 rounded-full bg-paper/90 border border-black/[0.045] shadow-card overflow-x-auto max-w-full">
        <button
          type="button"
          aria-pressed={activeView === 'directory'}
          onClick={() => setActiveView('directory')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
            activeView === 'directory'
              ? 'bg-[#1C1D22] text-white shadow-sm'
              : 'text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          <Store className="w-3.5 h-3.5" />
          <span>Directory ({merchants.length})</span>
        </button>
        <button
          type="button"
          aria-pressed={activeView === 'radar'}
          onClick={() => setActiveView('radar')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
            activeView === 'radar'
              ? 'bg-[#1C1D22] text-white shadow-sm'
              : 'text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          <Flame className="w-3.5 h-3.5 text-risev" />
          <span>Growth &amp; PRO Radar</span>
        </button>
      </div>

      {activeView === 'radar' ? (
        <GrowthRadarSection onInspectMerchant={(mid) => setSelectedMerchantId(mid)} />
      ) : (
        <>
          {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bento-kpi-gold p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0 relative z-10">
            <Store className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Total Real Stores</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {loading ? '—' : merchants.length.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-secondary mt-0.5">
              +{stats.joinedLast30d} in last 30 days
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-amber-700/70 absolute top-4 right-4 z-10" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-risev/35 blur-md"
          />
        </div>

        <div className="bento-kpi-mint p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0 relative z-10">
            <Crown className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Active PRO / Trial</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-emerald-600 num mt-0.5 leading-tight">
              {loading ? '—' : stats.proCount.toLocaleString()}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-emerald-700/70 absolute top-4 right-4 z-10" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-emerald-300/25 blur-md"
          />
        </div>

        <div className="bento-kpi-white p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Stand Bundle</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {loading ? '—' : stats.standBundleCount.toLocaleString()}
            </p>
          </div>
        </div>

        <div className="bento-kpi-white p-5 flex items-center gap-4">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              stats.expiringSoon > 0 ? 'bg-amber-50 text-amber-600' : 'bg-subtle text-ink'
            }`}
          >
            <Clock className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Expiring (7d)</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {loading ? '—' : stats.expiringSoon}
            </p>
          </div>
        </div>
      </div>

      {/* Filters + Directory Table */}
      <section className="editorial-card overflow-hidden">
        <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {(
              [
                { id: 'all', label: `All (${merchants.length})` },
                { id: 'pro', label: `PRO / Trial (${stats.proCount})` },
                { id: 'stand_bundle', label: `Stand Bundle (${stats.standBundleCount})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={planFilter === f.id}
                onClick={() => setPlanFilter(f.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  planFilter === f.id
                    ? 'bg-[#1C1D22] text-white shadow-sm'
                    : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search store name, phone, slug…"
              className="pill-input pl-9 sm:w-64"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas/70 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="text-left px-6 py-3 font-semibold">Store</th>
                <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">Owner &amp; Phone</th>
                <th className="text-left px-4 py-3 font-semibold">Plan</th>
                <th className="text-left px-4 py-3 font-semibold hidden sm:table-cell">Joined</th>
                <th className="w-10 px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-14 text-center text-xs text-ink-muted">
                    Loading merchants…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-16 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-subtle flex items-center justify-center mx-auto mb-3">
                      <Store className="w-6 h-6 text-ink-muted" />
                    </div>
                    <p className="text-sm font-bold text-ink">No stores match your filter</p>
                  </td>
                </tr>
              ) : (
                rows.map((m) => {
                  const sub = subByMerchant.get(m.id);
                  const isPro = isActiveProSub(sub);

                  return (
                    <tr
                      key={m.id}
                      onClick={() => setSelectedMerchantId(m.id)}
                      className="hover:bg-subtle/50 cursor-pointer transition-colors"
                    >
                      <td className="px-6 py-3.5">
                        <p className="font-semibold text-ink">{m.name || 'Unnamed Store'}</p>
                        <p className="text-xs text-ink-muted mt-0.5 capitalize">
                          {m.category || 'General'}
                          {m.pwa_slug ? ` · /b/${m.pwa_slug}` : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 hidden md:table-cell">
                        <p className="text-xs font-semibold text-ink">
                          {m.expand?.owner?.name || 'Store Owner'}
                        </p>
                        <p className="text-xs font-mono text-ink-muted mt-0.5">
                          {m.expand?.owner?.phone || '—'}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isPro ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-3 py-0.5 rounded-full bg-risev-soft text-risev-ink border border-risev/50">
                            <Crown className="w-3 h-3" />
                            {sub?.status === 'trialing' ? 'PRO Trial' : 'PRO'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-[11px] font-medium px-3 py-0.5 rounded-full bg-subtle text-ink-secondary border border-hairline">
                            Stand Bundle
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 hidden sm:table-cell text-xs text-ink-muted num whitespace-nowrap">
                        {formatDate(m.created)}
                      </td>

                      <td className="px-6 py-3.5 text-right text-ink-muted">
                        <ChevronRight className="w-4 h-4 inline" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}

      <MerchantDetailDrawer
        merchantId={selectedMerchantId}
        onClose={() => setSelectedMerchantId(null)}
        onUpdated={loadData}
      />
    </div>
  );
};
