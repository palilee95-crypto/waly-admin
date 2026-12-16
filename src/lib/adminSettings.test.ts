import { describe, expect, it } from 'vitest';
import { DEFAULT_ADMIN_SETTINGS, sanitizeAdminSettings } from './adminSettings';

describe('adminSettings', () => {
  it('returns NIXTY DIGITAL defaults when input is empty or invalid', () => {
    expect(sanitizeAdminSettings(null)).toEqual(DEFAULT_ADMIN_SETTINGS);
    expect(sanitizeAdminSettings({})).toEqual(DEFAULT_ADMIN_SETTINGS);
  });

  it('clamps negative reliefs and validates tax filing mode', () => {
    const out = sanitizeAdminSettings({
      businessName: '  Risev Sdn Bhd  ',
      defaultTaxMode: 'sdn_bhd',
      defaultPersonalRelief: -500,
      lowStandThreshold: 25.4,
    });
    expect(out.businessName).toBe('Risev Sdn Bhd');
    expect(out.defaultTaxMode).toBe('sdn_bhd');
    expect(out.defaultPersonalRelief).toBe(9000);
    expect(out.lowStandThreshold).toBe(25);
  });

  it('falls back to borang_b for unknown tax mode', () => {
    const out = sanitizeAdminSettings({
      defaultTaxMode: 'invalid' as any,
      defaultPersonalRelief: 12500,
    });
    expect(out.defaultTaxMode).toBe('borang_b');
    expect(out.defaultPersonalRelief).toBe(12500);
  });

  it('does not coerce null or empty strings to 0 for numeric fields', () => {
    const out = sanitizeAdminSettings({
      defaultPersonalRelief: null as any,
      lowStandThreshold: '' as any,
    });
    expect(out.defaultPersonalRelief).toBe(DEFAULT_ADMIN_SETTINGS.defaultPersonalRelief);
    expect(out.lowStandThreshold).toBe(DEFAULT_ADMIN_SETTINGS.lowStandThreshold);
  });
});
