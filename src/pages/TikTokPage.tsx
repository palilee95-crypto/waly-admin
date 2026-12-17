import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Users,
  Eye,
  ShoppingBag,
  Store,
  RefreshCw,
  Upload,
  ExternalLink,
  Search,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Play,
  Sparkles,
  ArrowUpRight,
  Clock,
  TrendingUp,
  Megaphone,
  Award,
  AlertTriangle,
  Film,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { formatDate, formatMYR } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { TikTokImportModal } from '../components/TikTokImportModal';
import {
  classifyVideoSalesPerformance,
  computeProfileWindowStats,
  formatCompactCount,
  formatTikTokTimestamp,
  getVideoSalesRoas,
  getVideoSalesTitle,
  isShopProductCardItem,
  sanitizeTikTokUrl,
  summarizeVideoSalesWindow,
  toFiniteNumber,
} from '../lib/tiktokTypes';
import type {
  CommentLeadIntent,
  TikTokCommentLead,
  TikTokOverviewResponse,
  TikTokVideoItem,
  TikTokVideoSalesItem,
} from '../lib/tiktokTypes';

type SubTab = 'overview' | 'video_sales' | 'videos' | 'leads';
type ChartMetric = 'views' | 'followers' | 'engagement';
type VideoSort = 'views' | 'comments' | 'shares' | 'favorites' | 'watch_rate' | 'newest';
type VideoSalesWindow = 'today' | '7d' | '30d';
type VideoSalesFilter = 'all' | 'winner' | 'leak';
type VideoSalesSort = 'gmv' | 'orders' | 'roas' | 'spend';

const INTENT_META: Record<
  CommentLeadIntent,
  { label: string; badgeClass: string }
> = {
  pricing_pm: {
    label: 'Pricing / PM',
    badgeClass: 'bg-risev-soft text-risev-ink border-amber-200/80',
  },
  order_shop: {
    label: 'Order / Shop',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  store_fit: {
    label: 'Store Fit',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
  general: {
    label: 'Question',
    badgeClass: 'bg-subtle text-ink-secondary border-hairline',
  },
};

function formatRelativeSync(iso: string | undefined): string {
  if (!iso) return 'Not synced yet';
  const dt = dayjs(iso);
  if (!dt.isValid()) return 'Synced';
  const mins = Math.max(0, dayjs().diff(dt, 'minute'));
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return dt.format('DD MMM, HH:mm');
}

export const TikTokPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const initialTab = ((): SubTab => {
    const t = searchParams.get('tab');
    if (t === 'video_sales' || t === 'videos' || t === 'leads') return t;
    return 'overview';
  })();

  const [tab, setTab] = useState<SubTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<TikTokOverviewResponse | null>(null);

  // Overview chart state
  const [chartMetric, setChartMetric] = useState<ChartMetric>('views');

  // Video Sales attribution state
  const [salesWindow, setSalesWindow] = useState<VideoSalesWindow>('7d');
  const [salesFilter, setSalesFilter] = useState<VideoSalesFilter>('all');
  const [salesSort, setSalesSort] = useState<VideoSalesSort>('gmv');
  const [salesSearch, setSalesSearch] = useState('');

  // Top Videos state
  const [videoSearch, setVideoSearch] = useState('');
  const [videoSort, setVideoSort] = useState<VideoSort>('views');

  // Comment Leads state
  const [leadSearch, setLeadSearch] = useState('');
  const [leadIntent, setLeadIntent] = useState<'all' | CommentLeadIntent>('all');

  // TikTok CSV Importer modal state
  const [importOpen, setImportOpen] = useState(false);
  const [existingRefs, setExistingRefs] = useState<Set<string>>(new Set());
  const [defaultTikTokAccountId, setDefaultTikTokAccountId] = useState('');

  useEffect(() => {
    const t = searchParams.get('tab');
    setTab(t === 'video_sales' || t === 'videos' || t === 'leads' ? t : 'overview');
  }, [searchParams]);

  const handleTabChange = (next: SubTab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'overview') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res: TikTokOverviewResponse = await pb.send('/api/risev/admin/tiktok/overview', {
        method: 'GET',
        requestKey: null,
      });
      setData(res);
    } catch (err: any) {
      toast.error('Failed to load TikTok Hub', err?.response?.message || err?.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openCsvImporter = async () => {
    try {
      const [accounts, txns] = await Promise.all([
        pb.collection('company_accounts').getFullList({ requestKey: null }).catch(() => []),
        pb
          .collection('company_transactions')
          .getFullList({ fields: 'external_ref', requestKey: null })
          .catch(() => []),
      ]);
      const refs = new Set<string>();
      for (const t of txns as any[]) {
        const ref = String(t.external_ref || '').trim();
        if (ref) refs.add(ref);
      }
      setExistingRefs(refs);
      const ttAcc =
        (accounts as any[]).find((a) => String(a.name || '').toLowerCase().includes('tiktok')) ||
        (accounts as any[])[0];
      setDefaultTikTokAccountId(ttAcc?.id || '');
      setImportOpen(true);
    } catch (err: any) {
      toast.error('Could not open TikTok CSV importer', err?.message);
    }
  };

  const profileSnap = data?.snapshots?.profile || null;
  const adsSnap = data?.snapshots?.ads || null;
  const commentsSnap = data?.snapshots?.comments || null;
  const profile = profileSnap?.payload || null;
  const ads = adsSnap?.payload || null;
  const commentsPayload = commentsSnap?.payload || null;

  const handleDisplay = profile?.username
    ? `@${profile.username.replace(/^@+/, '')}`
    : profileSnap?.handle || '@risev.loyalty';

  const windowStats = useMemo(() => computeProfileWindowStats(profile), [profile]);

  const chartData = useMemo(() => {
    return windowStats.sortedMetrics.map((m) => ({
      date: String(m.date || ''),
      label: dayjs(m.date).isValid() ? dayjs(m.date).format('DD MMM') : String(m.date || ''),
      views: toFiniteNumber(m.video_views),
      followers: toFiniteNumber(m.followers_count),
      engagement: toFiniteNumber(m.likes) + toFiniteNumber(m.comments) + toFiniteNumber(m.shares),
      likes: toFiniteNumber(m.likes),
      comments: toFiniteNumber(m.comments),
      shares: toFiniteNumber(m.shares),
      profile_views: toFiniteNumber(m.profile_views),
    }));
  }, [windowStats.sortedMetrics]);

  const sortedVideos = useMemo<TikTokVideoItem[]>(() => {
    const list = Array.isArray(profile?.videos) ? [...profile!.videos] : [];
    const q = videoSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter((v) => String(v.caption || '').toLowerCase().includes(q))
      : list;
    filtered.sort((a, b) => {
      if (videoSort === 'comments') return toFiniteNumber(b.comments) - toFiniteNumber(a.comments);
      if (videoSort === 'shares') return toFiniteNumber(b.shares) - toFiniteNumber(a.shares);
      if (videoSort === 'favorites') return toFiniteNumber(b.favorites) - toFiniteNumber(a.favorites);
      if (videoSort === 'watch_rate')
        return toFiniteNumber(b.full_video_watched_rate) - toFiniteNumber(a.full_video_watched_rate);
      if (videoSort === 'newest') return toFiniteNumber(b.create_time) - toFiniteNumber(a.create_time);
      return toFiniteNumber(b.video_views) - toFiniteNumber(a.video_views);
    });
    return filtered;
  }, [profile?.videos, videoSearch, videoSort]);

  const allLeads = useMemo<TikTokCommentLead[]>(
    () => (Array.isArray(commentsPayload?.leads) ? commentsPayload!.leads : []),
    [commentsPayload?.leads]
  );

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return allLeads.filter((l) => {
      if (leadIntent !== 'all' && l.intent !== leadIntent) return false;
      if (!q) return true;
      return (
        String(l.text || '').toLowerCase().includes(q) ||
        String(l.username || '').toLowerCase().includes(q) ||
        String(l.video_caption || '').toLowerCase().includes(q)
      );
    });
  }, [allLeads, leadIntent, leadSearch]);

  const groupedLeads = useMemo(() => {
    const map = new Map<
      string,
      { video_id: string; video_caption: string; video_url: string; items: TikTokCommentLead[] }
    >();
    for (const lead of filteredLeads) {
      const vid = lead.video_id || 'unknown';
      const existing = map.get(vid);
      if (existing) {
        existing.items.push(lead);
      } else {
        map.set(vid, {
          video_id: vid,
          video_caption: lead.video_caption || 'TikTok Video',
          video_url: sanitizeTikTokUrl(lead.video_url, lead.video_id, handleDisplay),
          items: [lead],
        });
      }
    }
    return Array.from(map.values());
  }, [filteredLeads, handleDisplay]);

  const latestSyncAt = [profileSnap?.synced_at, adsSnap?.synced_at, commentsSnap?.synced_at]
    .filter(Boolean)
    .sort()
    .pop();

  const shopYtd = data?.shop_ledger?.ytd;
  const shop30d = data?.shop_ledger?.last_30d;
  const acq = data?.acquisition;
  const adsTotals = ads?.totals;
  const campaigns = Array.isArray(ads?.campaigns) ? ads!.campaigns : [];

  const videoSalesToday = useMemo<TikTokVideoSalesItem[]>(
    () =>
      Array.isArray(ads?.video_sales_today)
        ? ads!.video_sales_today!.filter(
            (it): it is TikTokVideoSalesItem => Boolean(it && typeof it === 'object')
          )
        : [],
    [ads?.video_sales_today]
  );
  const videoSales7d = useMemo<TikTokVideoSalesItem[]>(
    () =>
      Array.isArray(ads?.video_sales_7d)
        ? ads!.video_sales_7d!.filter(
            (it): it is TikTokVideoSalesItem => Boolean(it && typeof it === 'object')
          )
        : [],
    [ads?.video_sales_7d]
  );
  const videoSales30d = useMemo<TikTokVideoSalesItem[]>(
    () =>
      Array.isArray(ads?.video_sales_30d)
        ? ads!.video_sales_30d!.filter(
            (it): it is TikTokVideoSalesItem => Boolean(it && typeof it === 'object')
          )
        : [],
    [ads?.video_sales_30d]
  );

  // Auto-select the first populated window if the currently selected one is empty
  useEffect(() => {
    if (salesWindow === '7d' && videoSales7d.length === 0) {
      if (videoSalesToday.length > 0) setSalesWindow('today');
      else if (videoSales30d.length > 0) setSalesWindow('30d');
    } else if (salesWindow === 'today' && videoSalesToday.length === 0) {
      if (videoSales7d.length > 0) setSalesWindow('7d');
      else if (videoSales30d.length > 0) setSalesWindow('30d');
    } else if (salesWindow === '30d' && videoSales30d.length === 0) {
      if (videoSales7d.length > 0) setSalesWindow('7d');
      else if (videoSalesToday.length > 0) setSalesWindow('today');
    }
  }, [salesWindow, videoSalesToday.length, videoSales7d.length, videoSales30d.length]);

  const activeVideoSales = useMemo<TikTokVideoSalesItem[]>(() => {
    if (salesWindow === 'today') return videoSalesToday;
    if (salesWindow === '30d') return videoSales30d;
    return videoSales7d;
  }, [salesWindow, videoSalesToday, videoSales7d, videoSales30d]);

  const videoSalesSummary = useMemo(
    () => summarizeVideoSalesWindow(activeVideoSales),
    [activeVideoSales]
  );

  const overviewTopVideoWindowLabel =
    videoSales7d.length > 0
      ? 'Last 7 Days'
      : videoSalesToday.length > 0
        ? 'Today'
        : 'Last 30 Days';

  const overviewTopVideoSummary = useMemo(
    () =>
      summarizeVideoSalesWindow(
        videoSales7d.length > 0
          ? videoSales7d
          : videoSalesToday.length > 0
            ? videoSalesToday
            : videoSales30d
      ),
    [videoSales7d, videoSalesToday, videoSales30d]
  );

  const filteredVideoSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    const list = activeVideoSales.filter((item) => {
      const perf = classifyVideoSalesPerformance(item);
      if (salesFilter !== 'all' && perf !== salesFilter) return false;
      if (!q) return true;
      return (
        getVideoSalesTitle(item).toLowerCase().includes(q) ||
        String(item.item_id || '').toLowerCase().includes(q) ||
        String(item.status || '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (salesSort === 'orders') {
        const diff = toFiniteNumber(b.orders) - toFiniteNumber(a.orders);
        return diff !== 0 ? diff : toFiniteNumber(b.gmv_myr) - toFiniteNumber(a.gmv_myr);
      }
      if (salesSort === 'roas') {
        return getVideoSalesRoas(b) - getVideoSalesRoas(a);
      }
      if (salesSort === 'spend') {
        return toFiniteNumber(b.spend_myr) - toFiniteNumber(a.spend_myr);
      }
      return toFiniteNumber(b.gmv_myr) - toFiniteNumber(a.gmv_myr);
    });
  }, [activeVideoSales, salesFilter, salesSearch, salesSort]);

  const videoSalesTabCount = videoSales7d.length || videoSalesToday.length || videoSales30d.length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-ink">
            TikTok Hub
          </h1>
          <a
            href={sanitizeTikTokUrl(undefined, undefined, handleDisplay)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-paper/90 border border-black/[0.06] text-ink hover:border-risev transition-colors"
          >
            <span>{handleDisplay}</span>
            <ExternalLink className="w-3 h-3 text-ink-muted" />
          </a>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-subtle text-ink-secondary">
            <Clock className="w-3.5 h-3.5 text-ink-muted" />
            <span>Synced {formatRelativeSync(latestSyncAt)}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCsvImporter}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import TikTok CSV</span>
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="TikTok Hub sections"
          className="inline-flex max-w-full overflow-x-auto items-center gap-1 p-1 rounded-full bg-paper/90 border border-black/[0.05] shadow-pill"
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              {
                id: 'video_sales',
                label: `Video Sales (${videoSalesTabCount})`,
              },
              {
                id: 'videos',
                label: `Top Videos (${profile?.videos?.length || 0})`,
              },
              {
                id: 'leads',
                label: `Comment Leads (${allLeads.length})`,
              },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(t.id)}
                className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-risev text-ink shadow-pill'
                    : 'text-ink-secondary hover:text-ink hover:bg-subtle/70'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-ink-muted">
          Say <span className="font-semibold text-ink-secondary">“sync tiktok”</span> in Antigravity to refresh Profile, Videos, Comments &amp; Ads snapshots
        </p>
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* 4 Bento KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Gold Hero: Followers */}
            <div className="bento-kpi-gold p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0 relative z-10">
                <Users className="w-5 h-5" strokeWidth={2.2} />
              </div>
              <div className="min-w-0 relative z-10">
                <p className="text-xs font-medium text-ink-secondary">
                  Followers ({handleDisplay})
                </p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
                  {loading
                    ? '—'
                    : profile
                      ? Number(profile.followers_count || 0).toLocaleString()
                      : 'Not synced'}
                </p>
                <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
                  {profile
                    ? `${windowStats.followerGrowth7d >= 0 ? '+' : ''}${windowStats.followerGrowth7d.toLocaleString()} (7d) · ${Number(profile.videos_count || 0).toLocaleString()} videos`
                    : 'Run initial sync to load'}
                </p>
              </div>
              <TrendingUp className="w-4 h-4 text-amber-700/70 absolute top-4 right-4 z-10" />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-risev/35 blur-md"
              />
            </div>

            {/* White Card: Video Views (7d) */}
            <button
              type="button"
              onClick={() => handleTabChange('videos')}
              className="bento-kpi-white p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
            >
              <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
                <Eye className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-muted">Video Views (7d)</p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
                  {loading ? '—' : profile ? formatCompactCount(windowStats.views7d) : '—'}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5 truncate">
                  {profile
                    ? `${formatCompactCount(windowStats.profileViews7d)} profile views · ${formatCompactCount(windowStats.comments7d)} comments`
                    : 'Waiting for profile snapshot'}
                </p>
              </div>
            </button>

            {/* White Card: TikTok Shop & Ads ROI */}
            <button
              type="button"
              onClick={() => navigate('/finance')}
              className="bento-kpi-white p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
            >
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-muted">
                  TikTok Shop Gross ({shopYtd?.year || dayjs().year()})
                </p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight truncate">
                  {loading ? '—' : formatMYR(shopYtd?.shop_gross_myr || 0)}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5 truncate">
                  Net {formatMYR(shopYtd?.net_myr || 0)}
                  {toFiniteNumber(adsTotals?.roas) > 0
                    ? ` · ${toFiniteNumber(adsTotals?.roas).toFixed(2)}x ROAS`
                    : ''}
                </p>
              </div>
            </button>

            {/* Mint Card: Blended Acquisition (30d) */}
            <button
              type="button"
              onClick={() => navigate('/merchants')}
              className="bento-kpi-mint p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 text-emerald-700 flex items-center justify-center shrink-0 relative z-10">
                <Store className="w-5 h-5" strokeWidth={2.2} />
              </div>
              <div className="min-w-0 relative z-10">
                <p className="text-xs font-medium text-ink-secondary">New Real Stores (30d)</p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-emerald-700 num mt-0.5 leading-tight">
                  {loading ? '—' : (acq?.real_stores_30d || 0).toLocaleString()}
                </p>
                <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
                  {acq?.stands_redeemed_30d || 0} stands
                  {acq?.blended_cac_store_myr != null
                    ? ` · ${formatMYR(acq.blended_cac_store_myr)}/store`
                    : ' · Live PocketBase'}
                </p>
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-emerald-300/25 blur-md"
              />
            </button>
          </div>

          {/* Daily Views & Followers Growth Chart */}
          <section className="editorial-card p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Daily Profile Velocity
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  {profileSnap?.period_start && profileSnap?.period_end
                    ? `${formatDate(profileSnap.period_start)} – ${formatDate(profileSnap.period_end)} · Total window views ${formatCompactCount(windowStats.viewsTotalWindow)}`
                    : 'Daily views, follower trajectory & engagement from tiktok-social'}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-subtle border border-hairline self-start">
                {(
                  [
                    { id: 'views', label: 'Views' },
                    { id: 'followers', label: 'Followers' },
                    { id: 'engagement', label: 'Engagement' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={chartMetric === m.id}
                    onClick={() => setChartMetric(m.id)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                      chartMetric === m.id
                        ? 'bg-paper text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="h-[250px] flex items-center justify-center text-xs text-ink-muted">
                Loading TikTok profile curve…
              </div>
            ) : chartData.length === 0 ? (
              <div className="h-[220px] flex flex-col items-center justify-center text-center gap-2 rounded-2xl bg-subtle/50 border border-dashed border-hairline px-4">
                <Sparkles className="w-5 h-5 text-amber-600" />
                <p className="text-sm font-semibold text-ink">No TikTok profile snapshot synced yet</p>
                <p className="text-xs text-ink-muted max-w-md">
                  Say <span className="font-semibold text-ink">“sync tiktok”</span> in Antigravity to pull {handleDisplay} daily views, followers, top videos, and comment leads.
                </p>
              </div>
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="tiktokGoldFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#FACC15" stopOpacity={0.45} />
                        <stop offset="95%" stopColor="#FACC15" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(24,24,27,0.06)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#71717A' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactCount(Number(v))}
                      tick={{ fontSize: 11, fill: '#71717A' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: 16,
                        border: '1px solid rgba(24,24,27,0.08)',
                        boxShadow: '0 10px 30px -10px rgba(24,24,27,0.16)',
                        fontSize: 12,
                      }}
                      formatter={(value: any) => [
                        Number(value || 0).toLocaleString(),
                        chartMetric === 'views'
                          ? 'Video Views'
                          : chartMetric === 'followers'
                            ? 'Followers'
                            : 'Likes + Comments + Shares',
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric}
                      stroke="#EAB308"
                      strokeWidth={2.5}
                      fill="url(#tiktokGoldFill)"
                      activeDot={{ r: 5, fill: '#18181B', stroke: '#FACC15', strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* 2-Column Bottom Bento: TikTok Shop P&L (Live Ledger) + Paid Ads & Blended CAC */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* TikTok Shop P&L from Live Finance Ledger */}
            <section className="xl:col-span-6 editorial-card p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-ink">
                      TikTok Shop P&amp;L (Live Ledger)
                    </h2>
                    <p className="text-[11px] text-ink-muted">
                      Auto-pulled from Finance &amp; LHDN ledger
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/finance')}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <span>Finance Vault</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
                <div className="rounded-2xl bg-subtle/60 border border-hairline p-3">
                  <p className="text-[11px] text-ink-muted">YTD Gross</p>
                  <p className="text-sm font-bold text-ink num mt-0.5">
                    {formatMYR(shopYtd?.shop_gross_myr || 0)}
                  </p>
                </div>
                <div className="rounded-2xl bg-subtle/60 border border-hairline p-3">
                  <p className="text-[11px] text-ink-muted">YTD Ads</p>
                  <p className="text-sm font-bold text-rose-600 num mt-0.5">
                    -{formatMYR(shopYtd?.ads_spend_myr || 0)}
                  </p>
                </div>
                <div className="rounded-2xl bg-subtle/60 border border-hairline p-3">
                  <p className="text-[11px] text-ink-muted">YTD Fees</p>
                  <p className="text-sm font-bold text-amber-700 num mt-0.5">
                    -{formatMYR(shopYtd?.fees_myr || 0)}
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3">
                  <p className="text-[11px] text-emerald-700">YTD Net</p>
                  <p className="text-sm font-bold text-emerald-700 num mt-0.5">
                    {formatMYR(shopYtd?.net_myr || 0)}
                  </p>
                </div>
              </div>

              {data?.shop_ledger?.monthly && data.shop_ledger.monthly.length > 0 ? (
                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-hairline text-left text-[11px] text-ink-muted">
                        <th className="pb-2 font-semibold">Month</th>
                        <th className="pb-2 font-semibold text-right">Shop Gross</th>
                        <th className="pb-2 font-semibold text-right">Ads</th>
                        <th className="pb-2 font-semibold text-right">Fees</th>
                        <th className="pb-2 font-semibold text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {[...data.shop_ledger.monthly].reverse().slice(0, 6).map((m) => (
                        <tr key={m.month} className="hover:bg-subtle/40">
                          <td className="py-2.5 font-semibold text-ink">{m.month}</td>
                          <td className="py-2.5 text-right num text-ink">
                            {formatMYR(m.shop_gross_myr)}
                          </td>
                          <td className="py-2.5 text-right num text-rose-600">
                            {m.ads_spend_myr > 0 ? `-${formatMYR(m.ads_spend_myr)}` : '—'}
                          </td>
                          <td className="py-2.5 text-right num text-amber-700">
                            {m.fees_myr > 0 ? `-${formatMYR(m.fees_myr)}` : '—'}
                          </td>
                          <td className="py-2.5 text-right num font-bold text-emerald-700">
                            {formatMYR(m.net_myr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-ink-muted py-6 text-center">
                  No TikTok Shop ledger entries recorded yet. Click Import TikTok CSV above to add settled orders.
                </p>
              )}

              <div className="mt-4 pt-3 border-t border-hairline flex items-center justify-between text-[11px] text-ink-muted">
                <span>Last 30d ledger: {formatMYR(shop30d?.shop_gross_myr || 0)} gross</span>
                <span>{shopYtd?.txn_count || 0} YTD entries</span>
              </div>
            </section>

            {/* Paid Ads & Blended Acquisition Funnel */}
            <section className="xl:col-span-6 editorial-card p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
                    <Megaphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-ink">
                      Paid Ads &amp; Blended Acquisition
                    </h2>
                    <p className="text-[11px] text-ink-muted">
                      {ads?.advertiser_name
                        ? `${ads.advertiser_name} · ${adsSnap?.period_start || ''} to ${adsSnap?.period_end || ''}`
                        : 'Synced TikTok Ads / GMV Max + live PocketBase store attribution'}
                    </p>
                  </div>
                </div>
                {adsTotals && (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-risev-soft text-risev-ink num">
                    {toFiniteNumber(adsTotals.roas) > 0
                      ? `${toFiniteNumber(adsTotals.roas).toFixed(2)}x ROAS`
                      : formatMYR(toFiniteNumber(adsTotals.spend_myr))}
                  </span>
                )}
              </div>

              {/* Blended Funnel Strip */}
              <div className="grid grid-cols-3 gap-2.5 mb-5">
                <div className="rounded-2xl bg-subtle/60 border border-hairline p-3">
                  <p className="text-[11px] text-ink-muted">New Stores (7d / 30d)</p>
                  <p className="text-sm font-bold text-ink num mt-0.5">
                    {acq?.real_stores_7d || 0} / {acq?.real_stores_30d || 0}
                  </p>
                </div>
                <div className="rounded-2xl bg-subtle/60 border border-hairline p-3">
                  <p className="text-[11px] text-ink-muted">Stands Redeemed (30d)</p>
                  <p className="text-sm font-bold text-ink num mt-0.5">
                    {acq?.stands_redeemed_30d || 0}
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3">
                  <p className="text-[11px] text-emerald-700">Blended CAC / Store</p>
                  <p className="text-sm font-bold text-emerald-700 num mt-0.5">
                    {acq?.blended_cac_store_myr != null
                      ? formatMYR(acq.blended_cac_store_myr)
                      : 'Organic'}
                  </p>
                </div>
              </div>

              {/* Campaigns Table */}
              {campaigns.length > 0 ? (
                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-hairline text-left text-[11px] text-ink-muted">
                        <th className="pb-2 font-semibold">Campaign</th>
                        <th className="pb-2 font-semibold text-right">Spend</th>
                        <th className="pb-2 font-semibold text-right">Orders</th>
                        <th className="pb-2 font-semibold text-right">CPA</th>
                        <th className="pb-2 font-semibold text-right">ROAS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {campaigns.slice(0, 8).map((c) => (
                        <tr key={c.campaign_id} className="hover:bg-subtle/40">
                          <td className="py-2.5 pr-2 max-w-[200px]">
                            <p className="font-semibold text-ink truncate">{c.campaign_name}</p>
                            {c.status && (
                              <p className="text-[10px] text-ink-muted uppercase tracking-wide">
                                {c.status.replace(/^CAMPAIGN_STATUS_/i, '')}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 text-right num text-ink">
                            {formatMYR(toFiniteNumber(c.spend_myr))}
                          </td>
                          <td className="py-2.5 text-right num text-ink">
                            {toFiniteNumber(c.conversions).toLocaleString()}
                          </td>
                          <td className="py-2.5 text-right num text-ink-secondary">
                            {toFiniteNumber(c.cpa_myr) > 0 ? formatMYR(toFiniteNumber(c.cpa_myr)) : '—'}
                          </td>
                          <td className="py-2.5 text-right num font-bold text-emerald-700">
                            {toFiniteNumber(c.roas) > 0 ? `${toFiniteNumber(c.roas).toFixed(2)}x` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-6 rounded-2xl bg-subtle/50 border border-dashed border-hairline px-4">
                  <p className="text-xs font-semibold text-ink">
                    {adsTotals
                      ? `Ads Snapshot Synced · Spend ${formatMYR(adsTotals.spend_myr)} (${adsTotals.conversions || 0} conv)`
                      : 'No Ads campaign breakdown synced yet'}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-1">
                    Blended CAC uses {acq?.spend_source === 'ads_snapshot' ? 'synced Ads spend' : 'live Finance ledger 30d Ads spend'} ({formatMYR(acq?.effective_ads_spend_30d_myr || 0)}).
                  </p>
                </div>
              )}

              {/* Quick-Glance Top Converting Video Callout */}
              {overviewTopVideoSummary.topWinner && (
                <button
                  type="button"
                  onClick={() => handleTabChange('video_sales')}
                  className="mt-4 w-full text-left rounded-2xl bg-risev-soft/60 hover:bg-risev-soft border border-amber-200/80 px-4 py-3 transition-colors flex items-center justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-risev-ink">
                      <Award className="w-3.5 h-3.5 shrink-0" />
                      <span>Top Converting Video · {overviewTopVideoWindowLabel}</span>
                    </div>
                    <p className="text-xs font-semibold text-ink truncate mt-0.5">
                      {getVideoSalesTitle(overviewTopVideoSummary.topWinner)}
                    </p>
                    <p className="text-[11px] text-ink-secondary mt-0.5 num">
                      {toFiniteNumber(overviewTopVideoSummary.topWinner.orders)} orders ·{' '}
                      <span className="font-semibold text-ink">
                        {formatMYR(toFiniteNumber(overviewTopVideoSummary.topWinner.gmv_myr))}
                      </span>{' '}
                      ·{' '}
                      <span className="font-bold text-emerald-700">
                        {getVideoSalesRoas(overviewTopVideoSummary.topWinner) > 0
                          ? `${getVideoSalesRoas(overviewTopVideoSummary.topWinner).toFixed(1)}x ROAS`
                          : 'Organic'}
                      </span>
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ink shrink-0 group-hover:translate-x-0.5 transition-transform">
                    <span>All Videos</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: VIDEO SALES ATTRIBUTION (GMV MAX) */}
      {tab === 'video_sales' && (
        <div className="space-y-5">
          {/* Window Switcher + Campaign Context */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-paper border border-hairline shadow-pill w-fit">
              {(
                [
                  { id: 'today', label: 'Today', count: videoSalesToday.length },
                  { id: '7d', label: 'Last 7 Days', count: videoSales7d.length },
                  { id: '30d', label: 'Last 30 Days', count: videoSales30d.length },
                ] as const
              ).map((w) => {
                const disabled = w.count === 0;
                const active = salesWindow === w.id && !disabled;
                return (
                  <button
                    key={w.id}
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => setSalesWindow(w.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                      active
                        ? 'bg-ink text-white shadow-sm'
                        : disabled
                          ? 'text-ink-muted/50 cursor-not-allowed'
                          : 'text-ink-secondary hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    {w.label}
                    {w.count > 0 && (
                      <span className={`ml-1.5 text-[10px] ${active ? 'text-white/75' : 'text-ink-muted'}`}>
                        ({w.count})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {ads?.video_sales_campaign_name && (
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary px-3 py-1.5 rounded-full bg-subtle border border-hairline w-fit">
                <Film className="w-3.5 h-3.5 text-ink-muted" />
                <span>
                  Campaign: <strong className="text-ink">{ads.video_sales_campaign_name}</strong>
                </span>
              </span>
            )}
          </div>

          {activeVideoSales.length === 0 ? (
            <section className="editorial-card py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-risev-soft text-risev-ink flex items-center justify-center mx-auto mb-3">
                <Film className="w-5 h-5" />
              </div>
              <h2 className="font-display text-base font-bold text-ink">
                No video-level sales data synced yet
              </h2>
              <p className="text-xs text-ink-muted mt-1 max-w-md mx-auto leading-relaxed">
                Say <span className="font-semibold text-ink">“sync tiktok”</span> in Antigravity to pull per-video GMV Max orders, RM revenue, ROAS, and spend leaks directly from TikTok Ads.
              </p>
            </section>
          ) : (
            <>
              {/* Executive 3-Card Spotlight Strip */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Card 1: Window Attributed Totals */}
                <div className="rounded-3xl bg-ink text-white p-5 shadow-card flex flex-col justify-between gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-white/60">
                      Attributed Video Sales
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-risev text-ink text-[11px] font-extrabold num">
                      {videoSalesSummary.blendedRoas > 0
                        ? `${videoSalesSummary.blendedRoas.toFixed(2)}x ROAS`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <p className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight num">
                      {formatMYR(videoSalesSummary.totalGmv)}
                    </p>
                    <p className="text-xs text-white/70 mt-1 num">
                      <strong className="text-white">{videoSalesSummary.totalOrders}</strong> orders ·{' '}
                      {formatMYR(videoSalesSummary.totalSpend)} ad spend
                      {videoSalesSummary.blendedCpa > 0
                        ? ` · ${formatMYR(videoSalesSummary.blendedCpa)} CPA`
                        : ''}
                    </p>
                  </div>
                </div>

                {/* Card 2: #1 Top Converting Video */}
                <div className="rounded-3xl bg-paper border border-emerald-200/80 p-5 shadow-card flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      <Award className="w-3.5 h-3.5" />
                      <span>#1 Top Converter</span>
                    </span>
                    {videoSalesSummary.topWinner && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold num">
                        {getVideoSalesRoas(videoSalesSummary.topWinner) > 0
                          ? `${getVideoSalesRoas(videoSalesSummary.topWinner).toFixed(1)}x ROAS`
                          : '—'}
                      </span>
                    )}
                  </div>
                  {videoSalesSummary.topWinner ? (
                    <>
                      <p className="text-sm font-bold text-ink line-clamp-2 leading-snug">
                        {getVideoSalesTitle(videoSalesSummary.topWinner)}
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-ink-secondary num">
                          <strong className="text-ink">
                            {toFiniteNumber(videoSalesSummary.topWinner.orders)} orders
                          </strong>{' '}
                          · {formatMYR(toFiniteNumber(videoSalesSummary.topWinner.gmv_myr))} on{' '}
                          {formatMYR(toFiniteNumber(videoSalesSummary.topWinner.spend_myr))}
                        </span>
                        {!isShopProductCardItem(videoSalesSummary.topWinner.item_id) && (
                          <a
                            href={sanitizeTikTokUrl(
                              videoSalesSummary.topWinner.share_url,
                              videoSalesSummary.topWinner.item_id,
                              handleDisplay
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline shrink-0"
                          >
                            <span>Watch</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-ink-muted">No orders recorded in this window yet.</p>
                  )}
                </div>

                {/* Card 3: Spend Leak Watch */}
                <div
                  className={`rounded-3xl p-5 shadow-card flex flex-col justify-between gap-3 border ${
                    videoSalesSummary.topLeak
                      ? 'bg-rose-50/50 border-rose-200/80'
                      : 'bg-emerald-50/40 border-emerald-200/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${
                        videoSalesSummary.topLeak ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Spend Leak Watch</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        videoSalesSummary.leaksCount > 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {videoSalesSummary.leaksCount > 0
                        ? `${videoSalesSummary.leaksCount} flagged`
                        : 'Clean'}
                    </span>
                  </div>
                  {videoSalesSummary.topLeak ? (
                    <>
                      <p className="text-sm font-bold text-ink line-clamp-2 leading-snug">
                        {getVideoSalesTitle(videoSalesSummary.topLeak)}
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-rose-800 num">
                          <strong>{formatMYR(toFiniteNumber(videoSalesSummary.topLeak.spend_myr))}</strong>{' '}
                          spent · {toFiniteNumber(videoSalesSummary.topLeak.orders)} order
                          {toFiniteNumber(videoSalesSummary.topLeak.orders) === 1 ? '' : 's'} (
                          {getVideoSalesRoas(videoSalesSummary.topLeak).toFixed(2)}x)
                        </span>
                        {!isShopProductCardItem(videoSalesSummary.topLeak.item_id) && (
                          <a
                            href={sanitizeTikTokUrl(
                              videoSalesSummary.topLeak.share_url,
                              videoSalesSummary.topLeak.item_id,
                              handleDisplay
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:underline shrink-0"
                          >
                            <span>Inspect</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-emerald-800 leading-relaxed">
                      Zero high-spend low-ROAS videos detected in this window. Your GMV Max budget is staying efficient.
                    </p>
                  )}
                </div>
              </div>

              {/* Video Sales Breakdown Table */}
              <section className="editorial-card overflow-hidden">
                <div className="px-5 py-4 border-b border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={salesSearch}
                        onChange={(e) => setSalesSearch(e.target.value)}
                        placeholder="Search selling video title or ID…"
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-full bg-subtle border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink/30"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: `All (${activeVideoSales.length})` },
                          { id: 'winner', label: `Winners (${videoSalesSummary.winnersCount})` },
                          { id: 'leak', label: `Spend Leaks (${videoSalesSummary.leaksCount})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          aria-pressed={salesFilter === f.id}
                          onClick={() => setSalesFilter(f.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${
                            salesFilter === f.id
                              ? f.id === 'leak'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : f.id === 'winner'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-ink text-white border-ink'
                              : 'bg-paper text-ink-secondary border-hairline hover:bg-subtle'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-ink-muted mr-1">Sort:</span>
                    {(
                      [
                        { id: 'gmv', label: 'GMV' },
                        { id: 'orders', label: 'Orders' },
                        { id: 'roas', label: 'ROAS' },
                        { id: 'spend', label: 'Spend' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={salesSort === s.id}
                        onClick={() => setSalesSort(s.id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${
                          salesSort === s.id
                            ? 'bg-risev text-ink border-risev'
                            : 'bg-paper text-ink-secondary border-hairline hover:bg-subtle'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredVideoSales.length === 0 ? (
                  <div className="py-12 text-center text-xs text-ink-muted">
                    No videos match your current filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-xs">
                      <thead>
                        <tr className="border-b border-hairline bg-subtle/40 text-left text-[11px] text-ink-muted">
                          <th className="py-3 pl-5 pr-2 font-semibold w-10 whitespace-nowrap">#</th>
                          <th className="py-3 px-3 font-semibold whitespace-nowrap">Video / Creative</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Orders</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">GMV (RM)</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Spend / CPA</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">ROAS</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Clicks / CVR</th>
                          <th className="py-3 pl-3 pr-5 font-semibold text-right whitespace-nowrap">Watch</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {filteredVideoSales.map((item, idx) => {
                          const perf = classifyVideoSalesPerformance(item);
                          const isShopCard = isShopProductCardItem(item.item_id);
                          const orders = toFiniteNumber(item.orders);
                          const gmv = toFiniteNumber(item.gmv_myr);
                          const spend = toFiniteNumber(item.spend_myr);
                          const roas = getVideoSalesRoas(item);
                          const cpa = orders > 0 ? spend / orders : toFiniteNumber(item.cpa_myr);
                          const clicks = toFiniteNumber(item.clicks);
                          const cvr = toFiniteNumber(item.cvr_pct);
                          const gmvSharePct =
                            videoSalesSummary.totalGmv > 0
                              ? Math.min(100, Math.round((gmv / videoSalesSummary.totalGmv) * 100))
                              : 0;
                          const url = !isShopCard
                            ? sanitizeTikTokUrl(item.share_url, item.item_id, handleDisplay)
                            : '';

                          const roasBadgeClass =
                            roas >= 6
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : roas >= 2.5
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : spend > 0
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-subtle text-ink-muted border-hairline';

                          return (
                            <tr key={`${item.item_id}-${idx}`} className="hover:bg-subtle/40 transition-colors">
                              <td className="py-3.5 pl-5 pr-2 align-top whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-bold num ${
                                    idx === 0 && orders > 0
                                      ? 'bg-risev text-ink'
                                      : idx < 3 && orders > 0
                                        ? 'bg-ink text-white'
                                        : 'bg-subtle text-ink-secondary'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                              </td>
                              <td className="py-3.5 px-3 min-w-[220px] max-w-[340px]">
                                <div className="flex items-start gap-2.5">
                                  <div
                                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                      isShopCard
                                        ? 'bg-sky-50 text-sky-700'
                                        : perf === 'winner'
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : perf === 'leak'
                                            ? 'bg-rose-50 text-rose-600'
                                            : 'bg-risev-soft text-risev-ink'
                                    }`}
                                  >
                                    {isShopCard ? (
                                      <ShoppingBag className="w-3.5 h-3.5" />
                                    ) : (
                                      <Play className="w-3.5 h-3.5 fill-current" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-ink line-clamp-2 leading-snug">
                                      {getVideoSalesTitle(item)}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                      {perf === 'winner' && (
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] font-bold">
                                          Winner
                                        </span>
                                      )}
                                      {perf === 'leak' && (
                                        <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 text-[10px] font-bold">
                                          Spend Leak
                                        </span>
                                      )}
                                      {item.status && (
                                        <span className="px-2 py-0.5 rounded-full bg-subtle text-ink-muted text-[10px] font-medium uppercase tracking-wide">
                                          {item.status.replace(/_/g, ' ')}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-3 text-right font-bold text-ink num align-top whitespace-nowrap">
                                {orders.toLocaleString()}
                              </td>
                              <td className="py-3.5 px-3 text-right align-top min-w-[125px] whitespace-nowrap">
                                <p className="font-bold text-ink num">{formatMYR(gmv)}</p>
                                {gmv > 0 && (
                                  <div className="mt-1.5 flex items-center justify-end gap-1.5">
                                    <div className="w-16 h-1.5 rounded-full bg-subtle overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-risev"
                                        style={{ width: `${Math.max(6, gmvSharePct)}%` }}
                                      />
                                    </div>
                                    <span className="text-[10px] text-ink-muted num">{gmvSharePct}%</span>
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-3 text-right align-top whitespace-nowrap">
                                <p className="font-semibold text-ink num">{formatMYR(spend)}</p>
                                <p className="text-[10px] text-ink-muted num mt-0.5">
                                  {orders > 0
                                    ? cpa > 0
                                      ? `CPA ${formatMYR(cpa)}`
                                      : 'RM 0 ad spend'
                                    : 'No orders'}
                                </p>
                              </td>
                              <td className="py-3.5 px-3 text-right align-top whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border num ${roasBadgeClass}`}
                                >
                                  {roas > 0 ? `${roas.toFixed(2)}x` : spend > 0 ? '0.00x' : '—'}
                                </span>
                              </td>
                              <td className="py-3.5 px-3 text-right align-top whitespace-nowrap">
                                <p className="text-ink-secondary num">{clicks.toLocaleString()} clicks</p>
                                <p className="text-[10px] text-ink-muted num mt-0.5">
                                  {cvr > 0 ? `${cvr.toFixed(1)}% CVR` : '—'}
                                </p>
                              </td>
                              <td className="py-3.5 pl-3 pr-5 text-right align-top whitespace-nowrap">
                                {url ? (
                                  <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-subtle hover:bg-risev-soft text-ink text-[11px] font-semibold transition-colors"
                                  >
                                    <span>Watch</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : (
                                  <span className="text-[11px] text-ink-muted">Shop Tab</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB 3: TOP VIDEOS */}
      {tab === 'videos' && (
        <section className="editorial-card overflow-hidden">
          <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={videoSearch}
                onChange={(e) => setVideoSearch(e.target.value)}
                placeholder="Search video caption…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-full bg-subtle border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink/30"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'views', label: 'Views' },
                  { id: 'comments', label: 'Comments' },
                  { id: 'shares', label: 'Shares' },
                  { id: 'favorites', label: 'Saves' },
                  { id: 'watch_rate', label: 'Full Watch %' },
                  { id: 'newest', label: 'Newest' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={videoSort === s.id}
                  onClick={() => setVideoSort(s.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${
                    videoSort === s.id
                      ? 'bg-ink text-white border-ink'
                      : 'bg-paper text-ink-secondary border-hairline hover:bg-subtle'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {sortedVideos.length === 0 ? (
            <div className="py-14 text-center text-xs text-ink-muted">
              {profile ? 'No videos match your search.' : 'No synced videos yet. Say “sync tiktok” in Antigravity.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-hairline bg-subtle/40 text-left text-[11px] text-ink-muted">
                    <th className="py-3 pl-5 pr-3 font-semibold">Video</th>
                    <th className="py-3 px-3 font-semibold text-right">Views</th>
                    <th className="py-3 px-3 font-semibold text-right">Likes</th>
                    <th className="py-3 px-3 font-semibold text-right">Comments</th>
                    <th className="py-3 px-3 font-semibold text-right">Shares</th>
                    <th className="py-3 px-3 font-semibold text-right">Saves</th>
                    <th className="py-3 px-3 font-semibold text-right">Full Watch</th>
                    <th className="py-3 pl-3 pr-5 font-semibold text-right">Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {sortedVideos.map((v) => {
                    const url = sanitizeTikTokUrl(v.share_url, v.item_id, handleDisplay);
                    const posted = formatTikTokTimestamp(v.create_time, 'DD MMM YYYY');
                    const rateNum = toFiniteNumber(v.full_video_watched_rate, -1);
                    const watchPct = rateNum >= 0 ? `${(rateNum * 100).toFixed(1)}%` : '—';
                    return (
                      <tr key={v.item_id} className="hover:bg-subtle/40">
                        <td className="py-3.5 pl-5 pr-3 max-w-[340px]">
                          <div className="flex items-start gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-risev-soft text-risev-ink flex items-center justify-center shrink-0 mt-0.5">
                              <Play className="w-3.5 h-3.5 fill-current" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-ink line-clamp-2 leading-snug">
                                {v.caption?.trim() || `Video #${v.item_id}`}
                              </p>
                              <div className="flex items-center gap-2 mt-1 text-[11px] text-ink-muted">
                                <span>{posted}</span>
                                {v.is_ad && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold text-[10px]">
                                    Spark Ad
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-ink num">
                          {Number(v.video_views || 0).toLocaleString()}
                        </td>
                        <td className="py-3.5 px-3 text-right text-ink-secondary num">
                          <span className="inline-flex items-center gap-1 justify-end">
                            <Heart className="w-3 h-3 text-rose-500" />
                            {formatCompactCount(v.likes)}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right text-ink-secondary num">
                          <span className="inline-flex items-center gap-1 justify-end">
                            <MessageCircle className="w-3 h-3 text-sky-600" />
                            {Number(v.comments || 0).toLocaleString()}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right text-ink-secondary num">
                          <span className="inline-flex items-center gap-1 justify-end">
                            <Share2 className="w-3 h-3 text-emerald-600" />
                            {Number(v.shares || 0).toLocaleString()}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right text-ink-secondary num">
                          <span className="inline-flex items-center gap-1 justify-end">
                            <Bookmark className="w-3 h-3 text-amber-600" />
                            {Number(v.favorites || 0).toLocaleString()}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right font-semibold text-ink num">
                          {watchPct}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right">
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-subtle hover:bg-risev hover:text-ink text-ink-secondary font-semibold transition-colors"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: COMMENT LEADS (Read-Only Inbox + Open Video) */}
      {tab === 'leads' && (
        <div className="space-y-4">
          <div className="editorial-card px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All Leads (${allLeads.length})` },
                  { id: 'pricing_pm', label: 'Pricing / PM' },
                  { id: 'order_shop', label: 'Order / Shop' },
                  { id: 'store_fit', label: 'Store Fit' },
                  { id: 'general', label: 'Questions' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={leadIntent === f.id}
                  onClick={() => setLeadIntent(f.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                    leadIntent === f.id
                      ? 'bg-ink text-white border-ink'
                      : 'bg-paper text-ink-secondary border-hairline hover:bg-subtle'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
                placeholder="Search comment or @username…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-full bg-subtle border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink/30"
              />
            </div>
          </div>

          {groupedLeads.length === 0 ? (
            <div className="editorial-card py-14 px-6 text-center">
              <MessageCircle className="w-6 h-6 text-ink-muted mx-auto mb-2" />
              <p className="text-sm font-semibold text-ink">
                {allLeads.length === 0
                  ? 'No buying-intent comment leads synced yet'
                  : 'No leads match this filter'}
              </p>
              <p className="text-xs text-ink-muted mt-1">
                {allLeads.length === 0
                  ? 'Say “sync tiktok” in Antigravity to scan recent video comments for pricing, order, and store-fit leads.'
                  : 'Try switching back to All Leads or clearing the search box.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedLeads.map((group) => (
                <section key={group.video_id} className="editorial-card overflow-hidden">
                  <div className="px-5 py-3.5 bg-subtle/50 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink truncate">
                        {group.video_caption}
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        {group.items.length} lead{group.items.length === 1 ? '' : 's'} surfaced
                      </p>
                    </div>
                    <a
                      href={group.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary text-xs py-1.5 px-3.5 self-start sm:self-auto shrink-0"
                    >
                      <span>Open Video on TikTok</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <div className="divide-y divide-hairline">
                    {group.items.map((lead) => {
                      const meta = INTENT_META[lead.intent] || INTENT_META.general;
                      const when =
                        lead.create_time != null
                          ? formatTikTokTimestamp(lead.create_time, 'DD MMM, HH:mm')
                          : '';
                      return (
                        <div
                          key={lead.comment_id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-subtle/30"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-ink">
                                @{String(lead.username || 'tiktok_user').replace(/^@+/, '')}
                              </span>
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.badgeClass}`}
                              >
                                {meta.label}
                              </span>
                              {when && <span className="text-[11px] text-ink-muted">{when}</span>}
                            </div>
                            <p className="text-sm text-ink leading-relaxed break-words">
                              {lead.text}
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0 text-[11px] text-ink-muted">
                            <span className="inline-flex items-center gap-1 num">
                              <Heart className="w-3.5 h-3.5 text-rose-500" />
                              {Number(lead.likes || 0)}
                            </span>
                            <a
                              href={group.video_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-ink hover:underline inline-flex items-center gap-1"
                            >
                              <span>Reply on TikTok</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      <TikTokImportModal
        open={importOpen}
        existingRefs={existingRefs}
        defaultAccountId={defaultTikTokAccountId}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          setImportOpen(false);
          load();
        }}
      />
    </div>
  );
};
