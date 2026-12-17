export interface TikTokDailyMetric {
  date: string;
  followers_count: number;
  daily_new_followers: number;
  video_views: number;
  profile_views: number;
  likes: number;
  comments: number;
  shares: number;
  bio_link_clicks?: number;
}

export interface TikTokVideoItem {
  item_id: string;
  caption: string;
  create_time: number;
  video_views: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  reach?: number;
  full_video_watched_rate?: number;
  is_ad?: boolean;
  share_url?: string;
}

export interface TikTokProfilePayload {
  username?: string;
  display_name?: string;
  profile_image?: string;
  followers_count?: number;
  following_count?: number;
  total_likes?: number;
  videos_count?: number;
  daily_metrics?: TikTokDailyMetric[];
  videos?: TikTokVideoItem[];
}

export interface TikTokCampaignItem {
  campaign_id: string;
  campaign_name: string;
  status?: string;
  objective?: string;
  spend_myr: number;
  impressions: number;
  clicks: number;
  ctr_pct?: number;
  conversions: number;
  gmv_myr?: number;
  roas?: number;
  cpa_myr?: number;
}

export interface TikTokVideoSalesItem {
  item_id: string;
  title: string;
  campaign_id?: string;
  campaign_name?: string;
  status?: string;
  orders: number;
  gmv_myr: number;
  spend_myr: number;
  roas: number;
  cpa_myr?: number;
  impressions?: number;
  clicks?: number;
  ctr_pct?: number;
  cvr_pct?: number;
  share_url?: string;
}

export type VideoSalesPerformanceTag = 'winner' | 'leak' | 'steady';

export interface TikTokAdsPayload {
  advertiser_id?: string;
  advertiser_name?: string;
  currency?: string;
  totals?: {
    spend_myr: number;
    impressions: number;
    clicks: number;
    ctr_pct?: number;
    conversions: number;
    gmv_myr?: number;
    roas?: number;
    cpa_myr?: number;
  };
  campaigns?: TikTokCampaignItem[];
  video_sales_today?: TikTokVideoSalesItem[];
  video_sales_7d?: TikTokVideoSalesItem[];
  video_sales_30d?: TikTokVideoSalesItem[];
  video_sales_campaign_name?: string;
}

export type CommentLeadIntent = 'pricing_pm' | 'order_shop' | 'store_fit' | 'general';

export interface TikTokCommentLead {
  comment_id: string;
  video_id: string;
  video_caption: string;
  video_url: string;
  username: string;
  text: string;
  likes: number;
  create_time: number;
  intent: CommentLeadIntent;
  replied?: boolean;
}

export interface TikTokCommentsPayload {
  scanned_videos?: number;
  total_comments_scanned?: number;
  leads?: TikTokCommentLead[];
}

export interface TikTokSnapshotRecord<T> {
  id: string;
  snapshot_type: 'profile' | 'ads' | 'comments';
  handle: string;
  period_start: string;
  period_end: string;
  synced_by: string;
  synced_at: string;
  payload: T;
  summary: Record<string, any>;
}

export interface TikTokShopBucket {
  year?: number;
  month?: string;
  shop_gross_myr: number;
  ads_spend_myr: number;
  fees_myr: number;
  net_myr: number;
  txn_count: number;
}

export interface TikTokLedgerTxn {
  id: string;
  txn_date: string;
  txn_type: string;
  category: string;
  coa_code: string;
  vendor_or_payer: string;
  description: string;
  external_ref: string;
  amount_myr: number;
}

export interface TikTokOverviewResponse {
  ok: boolean;
  generated_at: string;
  snapshots: {
    profile: TikTokSnapshotRecord<TikTokProfilePayload> | null;
    ads: TikTokSnapshotRecord<TikTokAdsPayload> | null;
    comments: TikTokSnapshotRecord<TikTokCommentsPayload> | null;
  };
  shop_ledger: {
    all_time: TikTokShopBucket;
    ytd: TikTokShopBucket;
    last_30d: TikTokShopBucket;
    monthly: TikTokShopBucket[];
    recent_txns: TikTokLedgerTxn[];
  };
  acquisition: {
    real_stores_total: number;
    real_stores_30d: number;
    real_stores_7d: number;
    stands_redeemed_total: number;
    stands_redeemed_30d: number;
    stands_redeemed_7d: number;
    effective_ads_spend_30d_myr: number;
    spend_source: 'ads_snapshot' | 'finance_ledger_30d';
    blended_cac_store_myr: number | null;
    blended_cac_stand_myr: number | null;
  };
}

import dayjs from 'dayjs';

export function toFiniteNumber(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function formatTikTokTimestamp(val: unknown, format = 'DD MMM YYYY'): string {
  if (val === null || val === undefined || val === '') return '—';
  const asNum = Number(val);
  if (Number.isFinite(asNum) && asNum > 0) {
    const dt = asNum > 1e12 ? dayjs(asNum) : dayjs.unix(asNum);
    if (dt.isValid()) return dt.format(format);
  }
  const dtStr = dayjs(String(val));
  return dtStr.isValid() ? dtStr.format(format) : '—';
}

export function formatCompactCount(n: unknown): string {
  const num = toFiniteNumber(n, 0);
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `${(num / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  return Math.round(num).toLocaleString();
}

export function sanitizeTikTokUrl(rawUrl: string | undefined, videoId?: string, handle?: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' && /(^|\.)tiktok\.com$/i.test(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // fall through to safe canonical link
    }
  }
  const rawId = String(videoId || '').trim();
  const cleanId = /^\d+$/.test(rawId) ? rawId : '';
  const cleanHandle = String(handle || 'risev.loyalty').replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
  if (cleanId && cleanHandle) {
    return `https://www.tiktok.com/@${cleanHandle}/video/${cleanId}`;
  }
  return `https://www.tiktok.com/@${cleanHandle || 'risev.loyalty'}`;
}

export function computeProfileWindowStats(profile: TikTokProfilePayload | null | undefined) {
  const rawMetrics = Array.isArray(profile?.daily_metrics) ? profile!.daily_metrics : [];
  const metrics = rawMetrics
    .filter((m): m is TikTokDailyMetric => Boolean(m && typeof m === 'object'))
    .sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')));
  const last7 = metrics.slice(-7);
  const views7d = last7.reduce((s, m) => s + toFiniteNumber(m.video_views), 0);
  const viewsTotalWindow = metrics.reduce((s, m) => s + toFiniteNumber(m.video_views), 0);
  const profileViews7d = last7.reduce((s, m) => s + toFiniteNumber(m.profile_views), 0);
  const likes7d = last7.reduce((s, m) => s + toFiniteNumber(m.likes), 0);
  const comments7d = last7.reduce((s, m) => s + toFiniteNumber(m.comments), 0);
  const shares7d = last7.reduce((s, m) => s + toFiniteNumber(m.shares), 0);

  const currentFollowers = toFiniteNumber(profile?.followers_count);
  const baseline7d =
    last7.length > 0 && toFiniteNumber(last7[0].followers_count) > 0
      ? toFiniteNumber(last7[0].followers_count)
      : currentFollowers;
  const followerGrowth7d = currentFollowers > 0 && baseline7d > 0 ? currentFollowers - baseline7d : 0;

  return {
    sortedMetrics: metrics,
    views7d,
    viewsTotalWindow,
    profileViews7d,
    likes7d,
    comments7d,
    shares7d,
    followerGrowth7d,
  };
}

export function getVideoSalesRoas(
  item: TikTokVideoSalesItem | null | undefined
): number {
  if (!item) return 0;
  const explicit = toFiniteNumber(item.roas);
  if (explicit > 0) return explicit;
  const spend = toFiniteNumber(item.spend_myr);
  return spend > 0 ? toFiniteNumber(item.gmv_myr) / spend : 0;
}

export function isShopProductCardItem(itemId: string | undefined | null): boolean {
  const clean = String(itemId || '').trim();
  return clean === '-1' || clean === '' || !/^\d+$/.test(clean);
}

export function getVideoSalesTitle(
  item: TikTokVideoSalesItem | null | undefined
): string {
  const trimmed = String(item?.title || '').trim();
  if (trimmed) return trimmed;
  if (isShopProductCardItem(item?.item_id)) {
    return 'TikTok Shop Product Card / Shop Tab';
  }
  return `Video #${String(item?.item_id || '').trim()}`;
}

/**
 * Classifies a GMV Max creative's commercial efficiency:
 * - 'winner': strong multi-order ROAS (>= 6x) or high-ticket standout (>= 10x & RM 100+ GMV)
 * - 'leak': meaningful spend with zero sales (RM 15+) or heavy spend (RM 30+) below 2.5x ROAS
 * - 'steady': normal delivering / learning creatives
 */
export function classifyVideoSalesPerformance(
  item: TikTokVideoSalesItem | null | undefined
): VideoSalesPerformanceTag {
  if (!item) return 'steady';
  const orders = toFiniteNumber(item.orders);
  const gmv = toFiniteNumber(item.gmv_myr);
  const spend = toFiniteNumber(item.spend_myr);
  const roas = getVideoSalesRoas(item);

  if (orders === 0 && spend >= 15) return 'leak';
  if (spend >= 30 && roas < 2.5) return 'leak';
  if (orders >= 2 && roas >= 6) return 'winner';
  if (orders >= 1 && roas >= 10 && gmv >= 100) return 'winner';
  return 'steady';
}

export function summarizeVideoSalesWindow(
  items: TikTokVideoSalesItem[] | null | undefined
) {
  const list = Array.isArray(items)
    ? items.filter((it): it is TikTokVideoSalesItem => Boolean(it && typeof it === 'object'))
    : [];

  let totalOrders = 0;
  let totalGmv = 0;
  let totalSpend = 0;
  let winnersCount = 0;
  let leaksCount = 0;
  let topWinner: TikTokVideoSalesItem | null = null;
  let topLeak: TikTokVideoSalesItem | null = null;

  for (const item of list) {
    const orders = toFiniteNumber(item.orders);
    const gmv = toFiniteNumber(item.gmv_myr);
    const spend = toFiniteNumber(item.spend_myr);
    totalOrders += orders;
    totalGmv += gmv;
    totalSpend += spend;

    const tag = classifyVideoSalesPerformance(item);
    if (tag === 'winner') {
      winnersCount += 1;
      if (
        !topWinner ||
        gmv > toFiniteNumber(topWinner.gmv_myr) ||
        (gmv === toFiniteNumber(topWinner.gmv_myr) && orders > toFiniteNumber(topWinner.orders))
      ) {
        topWinner = item;
      }
    } else if (tag === 'leak') {
      leaksCount += 1;
      if (!topLeak || spend > toFiniteNumber(topLeak.spend_myr)) {
        topLeak = item;
      }
    }
  }

  // Fallback top converter if there are healthy orders but none crossed the strict winner threshold.
  // Never crown a 'leak' creative as Top Converter.
  if (!topWinner) {
    for (const item of list) {
      if (classifyVideoSalesPerformance(item) === 'leak') continue;
      const orders = toFiniteNumber(item.orders);
      if (orders <= 0) continue;
      const gmv = toFiniteNumber(item.gmv_myr);
      if (
        !topWinner ||
        gmv > toFiniteNumber(topWinner.gmv_myr) ||
        (gmv === toFiniteNumber(topWinner.gmv_myr) && orders > toFiniteNumber(topWinner.orders))
      ) {
        topWinner = item;
      }
    }
  }

  const blendedRoas = totalSpend > 0 ? totalGmv / totalSpend : 0;
  const blendedCpa = totalOrders > 0 ? totalSpend / totalOrders : 0;

  return {
    count: list.length,
    totalOrders,
    totalGmv,
    totalSpend,
    blendedRoas,
    blendedCpa,
    winnersCount,
    leaksCount,
    topWinner,
    topLeak,
  };
}
