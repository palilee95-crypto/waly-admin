import { describe, it, expect } from 'vitest';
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
} from './tiktokTypes';

describe('tiktokTypes helpers', () => {
  it('coerces numeric strings safely and guards malformed numbers', () => {
    expect(toFiniteNumber('2.45')).toBe(2.45);
    expect(toFiniteNumber('not-a-num')).toBe(0);
    expect(toFiniteNumber(null, -1)).toBe(-1);
    expect(formatTikTokTimestamp('1797363783', 'YYYY')).toBe('2026');
    expect(formatTikTokTimestamp('2026-12-15T10:00:00Z', 'YYYY-MM-DD')).toBe('2026-12-15');
    expect(formatTikTokTimestamp('bad-date')).toBe('—');
  });

  it('formats compact counts cleanly across thousands and millions', () => {
    expect(formatCompactCount(0)).toBe('0');
    expect(formatCompactCount(950)).toBe('950');
    expect(formatCompactCount(5228)).toBe('5.2K');
    expect(formatCompactCount(1446837)).toBe('1.45M');
  });

  it('sanitizes TikTok URLs and rejects unsafe schemes or non-TikTok hosts', () => {
    expect(
      sanitizeTikTokUrl('https://www.tiktok.com/@risev.loyalty/video/7719618623161027841')
    ).toBe('https://www.tiktok.com/@risev.loyalty/video/7719618623161027841');
    expect(
      sanitizeTikTokUrl('javascript:alert(1)', '7719618623161027841', '@risev.loyalty')
    ).toBe('https://www.tiktok.com/@risev.loyalty/video/7719618623161027841');
    expect(
      sanitizeTikTokUrl('https://evil.example/phish', '12345', 'risev.loyalty')
    ).toBe('https://www.tiktok.com/@risev.loyalty/video/12345');
  });

  it('computes 7d views and follower growth cleanly regardless of input metric order', () => {
    const stats = computeProfileWindowStats({
      followers_count: 5228,
      daily_metrics: [
        { date: '2026-12-15', followers_count: 3393, daily_new_followers: 0, video_views: 1446837, profile_views: 6656, likes: 85486, comments: 1854, shares: 11170 },
        { date: '2026-12-09', followers_count: 874, daily_new_followers: 0, video_views: 12790, profile_views: 53, likes: 156, comments: 1, shares: 14 },
        { date: '2026-12-14', followers_count: 1085, daily_new_followers: 0, video_views: 42867, profile_views: 226, likes: 2084, comments: 26, shares: 388 },
      ],
    });
    expect(stats.sortedMetrics.map((m) => m.date)).toEqual([
      '2026-12-09',
      '2026-12-14',
      '2026-12-15',
    ]);
    expect(stats.views7d).toBe(1446837 + 12790 + 42867);
    expect(stats.followerGrowth7d).toBe(5228 - 874);
  });

  it('classifies GMV Max video winners vs spend leaks and summarizes window totals', () => {
    const items = [
      {
        item_id: '7681917403340606741',
        title: 'Kita pon boleh ada apps mcm company besar !',
        orders: 4,
        gmv_myr: 590.63,
        spend_myr: 27.25,
        roas: 21.68,
      },
      {
        item_id: '7719077439090986260',
        title: 'Ada pos system ribu2...',
        orders: 1,
        gmv_myr: 122.02,
        spend_myr: 64.23,
        roas: 1.9,
      },
      {
        item_id: '7719807927950806293',
        title: 'Nak urus customer gaya TEALIVE ?',
        orders: 0,
        gmv_myr: 0,
        spend_myr: 18.75,
        roas: 0,
      },
      {
        item_id: '-1',
        title: 'Product Card / Shop Tab',
        orders: 2,
        gmv_myr: 388.05,
        spend_myr: 45.65,
        roas: 8.5,
      },
    ];

    expect(classifyVideoSalesPerformance(items[0])).toBe('winner');
    expect(classifyVideoSalesPerformance(items[1])).toBe('leak');
    expect(classifyVideoSalesPerformance(items[2])).toBe('leak');
    expect(classifyVideoSalesPerformance(items[3])).toBe('winner');
    expect(isShopProductCardItem('-1')).toBe(true);
    expect(isShopProductCardItem('7681917403340606741')).toBe(false);

    const summary = summarizeVideoSalesWindow(items);
    expect(summary.totalOrders).toBe(7);
    expect(summary.totalGmv).toBeCloseTo(1100.7, 2);
    expect(summary.winnersCount).toBe(2);
    expect(summary.leaksCount).toBe(2);
    expect(summary.topWinner?.item_id).toBe('7681917403340606741');
    expect(summary.topLeak?.item_id).toBe('7719077439090986260');
  });

  it('handles edge cases: empty arrays, missing ROAS fallback, -1 URLs, and never crowns a leak as topWinner', () => {
    const empty = summarizeVideoSalesWindow(null);
    expect(empty.totalOrders).toBe(0);
    expect(empty.blendedRoas).toBe(0);
    expect(empty.blendedCpa).toBe(0);
    expect(empty.topWinner).toBeNull();

    // Missing explicit roas falls back cleanly to gmv / spend
    const derived = {
      item_id: '7719999999999999999',
      title: '   ',
      orders: '4' as unknown as number,
      gmv_myr: '500' as unknown as number,
      spend_myr: '50' as unknown as number,
      roas: 0,
    };
    expect(getVideoSalesRoas(derived)).toBe(10);
    expect(classifyVideoSalesPerformance(derived)).toBe('winner');
    expect(getVideoSalesTitle(derived)).toBe('Video #7719999999999999999');
    expect(getVideoSalesTitle({ ...derived, item_id: '-1' })).toBe(
      'TikTok Shop Product Card / Shop Tab'
    );

    // '-1' must not be turned into '/video/1'
    expect(sanitizeTikTokUrl(undefined, '-1', '@risev.loyalty')).toBe(
      'https://www.tiktok.com/@risev.loyalty'
    );

    // When only a leak and a steady item have orders, fallback topWinner picks the steady item, never the leak
    const leakVsSteady = summarizeVideoSalesWindow([
      {
        item_id: '111',
        title: 'Heavy leak with 1 order',
        orders: 1,
        gmv_myr: 122,
        spend_myr: 64,
        roas: 1.9,
      },
      {
        item_id: '222',
        title: 'Steady healthy video',
        orders: 1,
        gmv_myr: 80,
        spend_myr: 15,
        roas: 5.33,
      },
    ]);
    expect(leakVsSteady.topWinner?.item_id).toBe('222');
    expect(leakVsSteady.topLeak?.item_id).toBe('111');
  });
});
