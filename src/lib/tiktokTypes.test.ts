import { describe, it, expect } from 'vitest';
import {
  computeProfileWindowStats,
  formatCompactCount,
  formatTikTokTimestamp,
  sanitizeTikTokUrl,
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
});
