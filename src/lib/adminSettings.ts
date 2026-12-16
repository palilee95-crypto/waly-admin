export type TaxFilingMode = 'borang_b' | 'sdn_bhd';

export interface AdminEntitySettings {
  businessName: string;
  ssmNumber: string;
  taxIdTin: string;
  defaultTaxMode: TaxFilingMode;
  defaultPersonalRelief: number;
  lowStandThreshold: number;
}

export const ADMIN_SETTINGS_STORAGE_KEY = 'risev_admin_settings_v1';
export const ADMIN_SETTINGS_EVENT = 'risev-admin-settings-changed';

export const DEFAULT_ADMIN_SETTINGS: AdminEntitySettings = {
  businessName: 'NIXTY DIGITAL',
  ssmNumber: '202603217757 (003880191-P)',
  taxIdTin: 'IG50269690070',
  defaultTaxMode: 'borang_b',
  defaultPersonalRelief: 9000,
  lowStandThreshold: 50,
};

export function sanitizeAdminSettings(raw: Partial<AdminEntitySettings> | null | undefined): AdminEntitySettings {
  const input = raw && typeof raw === 'object' ? raw : {};
  const mode: TaxFilingMode = input.defaultTaxMode === 'sdn_bhd' ? 'sdn_bhd' : 'borang_b';
  const parseNonNegativeInt = (v: unknown, fallback: number): number => {
    if (v === null || v === undefined || v === '') return fallback;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
  };

  return {
    businessName: String(input.businessName || DEFAULT_ADMIN_SETTINGS.businessName).trim().slice(0, 120) || DEFAULT_ADMIN_SETTINGS.businessName,
    ssmNumber: String(input.ssmNumber ?? DEFAULT_ADMIN_SETTINGS.ssmNumber).trim().slice(0, 80),
    taxIdTin: String(input.taxIdTin ?? DEFAULT_ADMIN_SETTINGS.taxIdTin).trim().slice(0, 60),
    defaultTaxMode: mode,
    defaultPersonalRelief: parseNonNegativeInt(input.defaultPersonalRelief, DEFAULT_ADMIN_SETTINGS.defaultPersonalRelief),
    lowStandThreshold: parseNonNegativeInt(input.lowStandThreshold, DEFAULT_ADMIN_SETTINGS.lowStandThreshold),
  };
}

export function loadAdminSettings(): AdminEntitySettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return { ...DEFAULT_ADMIN_SETTINGS };
    const raw = window.localStorage.getItem(ADMIN_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ADMIN_SETTINGS };
    return sanitizeAdminSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ADMIN_SETTINGS };
  }
}

export function saveAdminSettings(patch: Partial<AdminEntitySettings>): AdminEntitySettings {
  const merged = sanitizeAdminSettings({ ...loadAdminSettings(), ...patch });
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ADMIN_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent<AdminEntitySettings>(ADMIN_SETTINGS_EVENT, { detail: merged }));
    }
  } catch {
    // ignore quota / privacy-mode errors
  }
  return merged;
}
