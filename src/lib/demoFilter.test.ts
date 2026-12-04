import { describe, expect, it } from 'vitest';
import { appendNonDemoFilter, demoExclusionField, isDemoRecord } from './demoFilter';

describe('demoFilter', () => {
  it('maps core resources to their is_demo exclusion paths', () => {
    expect(demoExclusionField('merchants')).toBe('is_demo');
    expect(demoExclusionField('users')).toBe('is_demo');
    expect(demoExclusionField('transactions')).toBe('merchant.is_demo');
    expect(demoExclusionField('vouchers')).toBe('reward.merchant.is_demo');
    expect(demoExclusionField('activation_codes')).toBeNull();
  });

  it('appends non-demo filter only when server supports is_demo', () => {
    expect(appendNonDemoFilter('', 'is_demo', true)).toBe('is_demo != true');
    expect(appendNonDemoFilter('role = "customer"', 'is_demo', true)).toBe(
      '(role = "customer") && is_demo != true',
    );
    expect(appendNonDemoFilter('role = "customer"', 'is_demo', false)).toBe('role = "customer"');
  });

  it('detects demo records from top-level flag or metadata fallback', () => {
    expect(isDemoRecord({ is_demo: true })).toBe(true);
    expect(isDemoRecord({ is_demo: false, metadata: { is_demo: true } })).toBe(true);
    expect(isDemoRecord({ is_demo: false, metadata: {} })).toBe(false);
    expect(isDemoRecord(null)).toBe(false);
  });
});
