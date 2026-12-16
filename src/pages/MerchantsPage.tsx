import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { Search, RefreshCw, Crown, Store, ChevronRight } from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { appendNonDemoFilter, isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';
import { formatDate } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { MerchantDetailDrawer } from '../components/MerchantDetailDrawer';

export const MerchantsPage: React.FC = () => {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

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
    if (openId) {
      setSelectedMerchantId(openId);
      const next = new URLSearchParams(searchParams);
      next.delete('open');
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

  const proCount = useMemo(() => {
    let count = 0;
    for (const m of merchants) {
      const sub = subByMerchant.get(m.id);
      if (isActiveProSub(sub)) {
        count += 1;
      }
    }
    return count;
  }, [merchants, subByMerchant]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
            Demo-Isolated Real Stores
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink mt-1">
            Merchants &amp; Plans
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            {merchants.length.toLocaleString()} real stores · {proCount} on PRO / Trial. Click any store to
            manage plan, quota, or booking caps.
          </p>
        </div>

        <button type="button" onClick={loadData} disabled={loading} className="btn-secondary text-xs self-start">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters */}
      <section className="editorial-card overflow-hidden">
        <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${merchants.length})` },
                { id: 'pro', label: `PRO / Trial (${proCount})` },
                { id: 'stand_bundle', label: `Stand Bundle (${merchants.length - proCount})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={planFilter === f.id}
                onClick={() => setPlanFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  planFilter === f.id ? 'bg-ink text-white' : 'text-ink-secondary hover:bg-subtle'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search store name, phone, slug…"
              className="editorial-input pl-8 py-2 text-xs sm:w-64"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas/80 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="text-left px-5 py-3 font-semibold">Store</th>
                <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">Owner &amp; Phone</th>
                <th className="text-left px-4 py-3 font-semibold">Plan</th>
                <th className="text-left px-4 py-3 font-semibold hidden sm:table-cell">Joined</th>
                <th className="w-10 px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-14 text-center text-xs text-ink-muted">
                    Loading merchants…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-14 text-center">
                    <Store className="w-7 h-7 text-ink-muted/60 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-ink">No stores match your filter</p>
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
                      className="hover:bg-canvas/70 cursor-pointer transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-ink">{m.name || 'Unnamed Store'}</p>
                        <p className="text-xs text-ink-muted mt-0.5 capitalize">
                          {m.category || 'General'}
                          {m.pwa_slug ? ` · /b/${m.pwa_slug}` : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 hidden md:table-cell">
                        <p className="text-xs font-medium text-ink">
                          {m.expand?.owner?.name || 'Store Owner'}
                        </p>
                        <p className="text-xs font-mono text-ink-muted mt-0.5">
                          {m.expand?.owner?.phone || '—'}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isPro ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-risev-soft text-risev-ink border border-risev/50">
                            <Crown className="w-3 h-3" />
                            {sub?.status === 'trialing' ? 'PRO Trial' : 'PRO'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-subtle text-ink-secondary border border-hairline">
                            Stand Bundle
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 hidden sm:table-cell text-xs text-ink-muted num whitespace-nowrap">
                        {formatDate(m.created)}
                      </td>

                      <td className="px-4 py-3.5 text-right text-ink-muted">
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

      <MerchantDetailDrawer
        merchantId={selectedMerchantId}
        onClose={() => setSelectedMerchantId(null)}
        onUpdated={loadData}
      />
    </div>
  );
};
