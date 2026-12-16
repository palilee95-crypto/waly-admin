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
  const cleanId = String(videoId || '').replace(/[^0-9]/g, '');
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
