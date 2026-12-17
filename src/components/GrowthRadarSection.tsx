import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Flame,
  LifeBuoy,
  Clock,
  CheckCircle2,
  Search,
  Sparkles,
  RefreshCw,
  ArrowUpRight,
  ChevronRight,
  EyeOff,
  Zap,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { useToast } from '../context/ToastContext';
import { WhatsAppFollowUpModal } from './WhatsAppFollowUpModal';
import type { GrowthRadarItem, GrowthSegment } from './WhatsAppFollowUpModal';

interface GrowthRadarResponse {
  ok: boolean;
  generated_at: string;
  counts: {
    total_real_stores: number;
    hot_pro: number;
    onboarding_rescue: number;
    silent_churn: number;
    total_flagged: number;
    contacted_last_7d: number;
  };
  items: GrowthRadarItem[];
}

interface GrowthRadarSectionProps {
  onInspectMerchant: (merchantId: string) => void;
}

export const GrowthRadarSection: React.FC<GrowthRadarSectionProps> = ({ onInspectMerchant }) => {
  const toast = useToast();
  const [data, setData] = useState<GrowthRadarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [segmentFilter, setSegmentFilter] = useState<'all' | GrowthSegment>('all');
  const [hideRecentContacted, setHideRecentContacted] = useState(false);
  const [search, setSearch] = useState('');
  const [activeWhatsAppItem, setActiveWhatsAppItem] = useState<GrowthRadarItem | null>(null);
  const [activeQueue, setActiveQueue] = useState<GrowthRadarItem[] | null>(null);

  const loadRadar = useCallback(async () => {
    setLoading(true);
    try {
      const res: GrowthRadarResponse = await pb.send('/api/risev/admin/growth/radar', {
        method: 'GET',
        requestKey: null,
      });
      setData(res);
    } catch (err: any) {
      toast.error('Failed to load Growth Radar', err?.response?.message || err?.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadRadar();
  }, [loadRadar]);

  const handleMarkContactedLocal = (merchantId: string) => {
    setData((prev) => {
      if (!prev) return prev;
      const nowIso = new Date().toISOString();
      let wasAlreadyRecent = false;
      const updatedItems = prev.items.map((it) => {
        if (it.merchant_id !== merchantId) return it;
        if (it.last_outreach_days_ago !== null && it.last_outreach_days_ago <= 7) {
          wasAlreadyRecent = true;
        }
        return {
          ...it,
          last_outreach_at: nowIso,
          last_outreach_days_ago: 0,
          outreach_count: (it.outreach_count || 0) + 1,
        };
      });
      return {
        ...prev,
        counts: {
          ...prev.counts,
          contacted_last_7d: prev.counts.contacted_last_7d + (wasAlreadyRecent ? 0 : 1),
        },
        items: updatedItems,
      };
    });
  };

  const filteredItems = useMemo(() => {
    const list = data?.items || [];
    const q = search.trim().toLowerCase();
    return list.filter((it) => {
      if (segmentFilter !== 'all' && it.segment !== segmentFilter) return false;
      if (hideRecentContacted && it.last_outreach_days_ago !== null && it.last_outreach_days_ago <= 7) {
        return false;
      }
      if (!q) return true;
      return (
        it.store_name.toLowerCase().includes(q) ||
        it.owner_name.toLowerCase().includes(q) ||
        it.owner_phone.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.reasons.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [data, segmentFilter, hideRecentContacted, search]);

  const queueCandidates = useMemo(() => {
    return filteredItems.filter((it) => {
      const digits = String(it.wa_phone || '').replace(/\D/g, '');
      if (digits.length < 7) return false;
      if (it.last_outreach_days_ago !== null && it.last_outreach_days_ago <= 7) return false;
      return true;
    });
  }, [filteredItems]);

  const counts = data?.counts || {
    total_real_stores: 0,
    hot_pro: 0,
    onboarding_rescue: 0,
    silent_churn: 0,
    total_flagged: 0,
    contacted_last_7d: 0,
  };

  return (
    <div className="space-y-5">
      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          aria-pressed={segmentFilter === 'hot_pro'}
          onClick={() => setSegmentFilter(segmentFilter === 'hot_pro' ? 'all' : 'hot_pro')}
          className="bento-kpi-gold p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
        >
          <div className="w-12 h-12 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0 relative z-10">
            <Flame className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Hot PRO Leads</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {loading ? '—' : counts.hot_pro}
            </p>
            <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
              ≥60% quota or high velocity
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-amber-700/70 absolute top-4 right-4 z-10" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-risev/35 blur-md"
          />
        </button>

        <button
          type="button"
          aria-pressed={segmentFilter === 'onboarding_rescue'}
          onClick={() =>
            setSegmentFilter(segmentFilter === 'onboarding_rescue' ? 'all' : 'onboarding_rescue')
          }
          className="bento-kpi-white p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <LifeBuoy className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Onboarding Rescue</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {loading ? '—' : counts.onboarding_rescue}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5 truncate">3–45d joined · ≤2 scans</p>
          </div>
        </button>

        <button
          type="button"
          aria-pressed={segmentFilter === 'silent_churn'}
          onClick={() => setSegmentFilter(segmentFilter === 'silent_churn' ? 'all' : 'silent_churn')}
          className="bento-kpi-white p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
        >
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Silent / Churning</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {loading ? '—' : counts.silent_churn}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5 truncate">3+ custs/scans · 14d+ quiet</p>
          </div>
        </button>

        <div className="bento-kpi-mint p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0 relative z-10">
            <CheckCircle2 className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Contacted (7d)</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-emerald-600 num mt-0.5 leading-tight">
              {loading ? '—' : counts.contacted_last_7d}
            </p>
            <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
              Out of {counts.total_flagged} flagged
            </p>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-emerald-300/25 blur-md"
          />
        </div>
      </div>

      {/* Radar Table Card */}
      <section className="editorial-card overflow-hidden">
        <div className="px-5 py-4 border-b border-hairline flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All Flagged (${counts.total_flagged})` },
                { id: 'hot_pro', label: `Hot PRO (${counts.hot_pro})` },
                { id: 'onboarding_rescue', label: `Onboarding (${counts.onboarding_rescue})` },
                { id: 'silent_churn', label: `Silent (${counts.silent_churn})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={segmentFilter === f.id}
                onClick={() => setSegmentFilter(f.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  segmentFilter === f.id
                    ? 'bg-[#1C1D22] text-white shadow-sm'
                    : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || queueCandidates.length === 0}
              onClick={() => {
                setActiveWhatsAppItem(null);
                setActiveQueue([...queueCandidates]);
              }}
              className="btn-primary text-xs py-2 px-4"
              title="Start Rapid Outreach Queue (auto-skips contacted in 7d & no-phone stores)"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Start Outreach Queue ({queueCandidates.length})</span>
            </button>

            <button
              type="button"
              aria-pressed={hideRecentContacted}
              onClick={() => setHideRecentContacted((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-all ${
                hideRecentContacted
                  ? 'bg-risev-soft text-risev-ink border-risev/60'
                  : 'bg-paper text-ink-secondary border-hairline hover:bg-subtle'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Hide contacted (7d)</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search store, phone, signal…"
                className="pill-input pl-9 sm:w-56"
              />
            </div>

            <button
              type="button"
              onClick={loadRadar}
              disabled={loading}
              aria-label="Refresh growth radar"
              className="w-9 h-9 rounded-full bg-subtle hover:bg-hairline flex items-center justify-center text-ink-secondary"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas/70 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="text-left px-6 py-3 font-semibold">Store &amp; Owner</th>
                <th className="text-left px-4 py-3 font-semibold">Signal &amp; Segment</th>
                <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">Quota &amp; Velocity</th>
                <th className="text-right px-6 py-3 font-semibold">Follow-Up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-6 py-16 text-center text-xs text-ink-muted">
                    Scanning all real stores for PRO leads, onboarding blocks &amp; churn signals…
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-16 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-ink">No stores flagged in this view</p>
                    <p className="text-xs text-ink-muted mt-1">
                      Try switching segments or clearing filters.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredItems.map((it) => {
                  const barPct = Math.min(100, Math.max(0, it.quota_pct));
                  const barTone =
                    it.quota_pct >= 85
                      ? 'bg-rose-500'
                      : it.quota_pct >= 60
                        ? 'bg-risev'
                        : 'bg-emerald-500';
                  const recentlyContacted =
                    it.last_outreach_days_ago !== null && it.last_outreach_days_ago <= 7;

                  return (
                    <tr key={it.merchant_id} className="hover:bg-subtle/40 transition-colors">
                      <td className="px-6 py-4">
                        <button
                          type="button"
                          onClick={() => onInspectMerchant(it.merchant_id)}
                          className="text-left group"
                        >
                          <p className="font-semibold text-ink group-hover:underline flex items-center gap-1">
                            <span>{it.store_name}</span>
                            <ChevronRight className="w-3.5 h-3.5 text-ink-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                          </p>
                          <p className="text-xs text-ink-muted mt-0.5">
                            {it.owner_name || 'Owner'} ·{' '}
                            <span className="font-mono">{it.owner_phone || '—'}</span>
                          </p>
                        </button>
                      </td>

                      <td className="px-4 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                              it.segment === 'hot_pro'
                                ? 'bg-risev-soft text-risev-ink border-risev/50'
                                : it.segment === 'onboarding_rescue'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200/80'
                                  : 'bg-rose-50 text-rose-700 border-rose-200/80'
                            }`}
                          >
                            {it.segment === 'hot_pro'
                              ? 'Hot PRO Lead'
                              : it.segment === 'onboarding_rescue'
                                ? 'Onboarding Rescue'
                                : 'Silent / Churning'}
                          </span>
                          {recentlyContacted && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                              <CheckCircle2 className="w-3 h-3" />
                              {it.last_outreach_days_ago === 0
                                ? 'Contacted today'
                                : `Contacted ${it.last_outreach_days_ago}d ago`}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-secondary mt-1.5">
                          {it.reasons.join(' · ')}
                        </p>
                      </td>

                      <td className="px-4 py-4 hidden md:table-cell min-w-[190px]">
                        {it.is_pro ? (
                          <div>
                            <div className="flex items-center justify-between text-xs num mb-1">
                              <span className="font-semibold text-ink">
                                {it.customers_used.toLocaleString()} customers
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-risev-soft text-risev-ink">
                                {it.plan_label}
                              </span>
                            </div>
                            <p className="text-[11px] text-ink-muted num">
                              Unlimited quota · {it.txns_7d} scans/7d · {it.txns_30d} scans/30d
                            </p>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center justify-between text-xs num mb-1">
                              <span className="font-semibold text-ink">
                                {it.customers_used}/{it.customer_cap}
                              </span>
                              <span className="text-ink-muted">{it.quota_pct}%</span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${barTone}`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <p className="text-[11px] text-ink-muted mt-1 num">
                              {it.txns_7d} scans/7d · {it.txns_30d} scans/30d
                            </p>
                          </div>
                        )}
                      </td>

                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveQueue(null);
                              setActiveWhatsAppItem(it);
                            }}
                            className="btn-primary text-xs py-1.5 px-3.5"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>WhatsApp AI</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectMerchant(it.merchant_id)}
                            className="btn-secondary text-xs py-1.5 px-3"
                          >
                            Inspect
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <WhatsAppFollowUpModal
        item={activeWhatsAppItem}
        queue={activeQueue}
        onClose={() => {
          setActiveWhatsAppItem(null);
          setActiveQueue(null);
        }}
        onContacted={handleMarkContactedLocal}
      />
    </div>
  );
};
