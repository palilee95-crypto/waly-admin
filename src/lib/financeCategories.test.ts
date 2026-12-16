import { describe, expect, it } from 'vitest';
import {
  CATEGORY_BY_ID,
  estimateBorangBTax,
  estimateSdnBhdSmeTax,
  FINANCE_CATEGORIES,
} from './financeCategories';

describe('financeCategories & Malaysia LHDN tax estimators', () => {
  it('maps every category to a valid COA code and unique id', () => {
    const ids = new Set(FINANCE_CATEGORIES.map((c) => c.id));
    expect(ids.size).toBe(FINANCE_CATEGORIES.length);
    expect(CATEGORY_BY_ID.stand_sales.coaCode).toBe('4000');
    expect(CATEGORY_BY_ID.subscription_pro.coaCode).toBe('4100');
    expect(CATEGORY_BY_ID.hardware_cogs.coaCode).toBe('5000');
    expect(CATEGORY_BY_ID.software_cloud.coaCode).toBe('6200');
    expect(CATEGORY_BY_ID.owner_drawing.coaCode).toBe('3200');
    expect(CATEGORY_BY_ID.owner_drawing.taxDeductible).toBe(false);
  });

  it('computes Borang B tax with RM400 rebate when chargeable <= RM35,000', () => {
    // Net profit 44,000 - 9,000 relief = 35,000 chargeable
    // Tax before rebate: 15,000 * 1% (150) + 15,000 * 3% (450) = 600; minus 400 rebate = 200
    const res = estimateBorangBTax(44000, 9000);
    expect(res.chargeableIncome).toBe(35000);
    expect(res.estimatedTax).toBe(200);
  });

  it('computes Borang B tax at RM0 for small chargeable income under RM5,000', () => {
    const res = estimateBorangBTax(12000, 9000);
    expect(res.chargeableIncome).toBe(3000);
    expect(res.estimatedTax).toBe(0);
  });

  it('computes Borang B progressive tax above RM70,000 chargeable accurately', () => {
    // Chargeable 100,000:
    // 0-5k: 0, 5k-20k: 150, 20k-35k: 450, 35k-50k: 900, 50k-70k: 2200, 70k-100k: 5700 => 9,400
    const res = estimateBorangBTax(109000, 9000);
    expect(res.chargeableIncome).toBe(100000);
    expect(res.estimatedTax).toBe(9400);
  });

  it('computes Malaysia Sdn Bhd SME 15% / 17% / 24% tiers accurately', () => {
    expect(estimateSdnBhdSmeTax(100000).estimatedTax).toBe(15000);
    // 150k * 15% (22,500) + 50k * 17% (8,500) = 31,000
    expect(estimateSdnBhdSmeTax(200000).estimatedTax).toBe(31000);
    // 150k * 15% (22,500) + 450k * 17% (76,500) + 100k * 24% (24,000) = 123,000
    expect(estimateSdnBhdSmeTax(700000).estimatedTax).toBe(123000);
  });
});
