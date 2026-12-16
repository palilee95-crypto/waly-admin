export type TxnType = 'income' | 'expense' | 'owner_draw';
export type ReceiptStatus = 'attached' | 'missing' | 'not_required';
export type TxnSource = 'manual' | 'tiktok_csv' | 'whatsapp_order' | 'subscription_sync' | 'ocr_upload';

export interface FinanceCategoryDef {
  id: string;
  label: string;
  txnType: TxnType;
  coaCode: string;
  taxDeductible: boolean;
  lhdnNote: string;
}

/**
 * Exact category taxonomy & Chart of Accounts aligned with pb_hooks/admin_finance_helper.js
 * (SSM Enterprise Borang B ready today, Sdn Bhd Form C compatible).
 */
export const FINANCE_CATEGORIES: FinanceCategoryDef[] = [
  // ── Income (4xxx) ───────────────────────────────────────────────────────
  {
    id: 'stand_sales',
    label: 'Stand & Hardware Sales (TikTok / Direct)',
    txnType: 'income',
    coaCode: '4000',
    taxDeductible: false,
    lhdnNote: 'TikTok Shop payouts, WhatsApp direct bank transfers & stand orders',
  },
  {
    id: 'subscription_pro',
    label: 'SaaS — Risev PRO Subscriptions',
    txnType: 'income',
    coaCode: '4100',
    taxDeductible: false,
    lhdnNote: 'Recurring Risev PRO plan revenue (auto-synced from PocketBase)',
  },
  {
    id: 'quota_addon',
    label: 'SaaS — Customer Quota Add-ons',
    txnType: 'income',
    coaCode: '4110',
    taxDeductible: false,
    lhdnNote: 'One-off customer quota top-ups (auto-synced from PocketBase)',
  },
  {
    id: 'custom_service',
    label: 'Custom Setup & Table QR Services',
    txnType: 'income',
    coaCode: '4200',
    taxDeductible: false,
    lhdnNote: 'Custom branding, onboarding fees, table QR packs',
  },
  {
    id: 'other_income',
    label: 'Other Business Income',
    txnType: 'income',
    coaCode: '4900',
    taxDeductible: false,
    lhdnNote: 'Miscellaneous business revenue',
  },

  // ── COGS & Direct Fulfillment (5xxx) ────────────────────────────────────
  {
    id: 'hardware_cogs',
    label: 'COGS — NFC Stands & Hardware',
    txnType: 'expense',
    coaCode: '5000',
    taxDeductible: true,
    lhdnNote: 'Acrylic stands, NFC chips/tags, QR plates (100% deductible)',
  },
  {
    id: 'shipping_courier',
    label: 'Shipping, Packaging & Printing',
    txnType: 'expense',
    coaCode: '5100',
    taxDeductible: true,
    lhdnNote: 'Boxes, bubble wrap, sticker printing, J&T / PosLaju / Flash',
  },
  {
    id: 'bank_platform_fees',
    label: 'Platform, Gateway & Bank Fees',
    txnType: 'expense',
    coaCode: '5200',
    taxDeductible: true,
    lhdnNote: 'TikTok Shop commission, Chip-In / FPX / bank charges',
  },

  // ── Operating Expenses & Assets (6xxx / 1500) ───────────────────────────
  {
    id: 'marketing_ads',
    label: 'Marketing & Paid Ads',
    txnType: 'expense',
    coaCode: '6100',
    taxDeductible: true,
    lhdnNote: 'TikTok Ads, Meta Ads, creator affiliate promos',
  },
  {
    id: 'software_cloud',
    label: 'Software, Cloud & AI Tools',
    txnType: 'expense',
    coaCode: '6200',
    taxDeductible: true,
    lhdnNote: 'VPS, Vercel, Cloudflare, Domains, AI APIs (keep USD/MYR invoice)',
  },
  {
    id: 'staff_contractor',
    label: 'Staff, Freelancers & Commissions',
    txnType: 'expense',
    coaCode: '6300',
    taxDeductible: true,
    lhdnNote: 'Designers, developers, part-timers, sales commissions',
  },
  {
    id: 'office_utilities',
    label: 'Office Supplies, Internet & Utilities',
    txnType: 'expense',
    coaCode: '6400',
    taxDeductible: true,
    lhdnNote: 'Stationery, business WiFi/telco, workspace utilities',
  },
  {
    id: 'professional_fees',
    label: 'SSM, Accounting & Legal Fees',
    txnType: 'expense',
    coaCode: '6500',
    taxDeductible: true,
    lhdnNote: 'SSM renewal, tax agent, company secretary, legal fees',
  },
  {
    id: 'travel_transport',
    label: 'Travel, Petrol, Toll & Parking',
    txnType: 'expense',
    coaCode: '6600',
    taxDeductible: true,
    lhdnNote: 'Merchant site visits, stand delivery trips (keep TNG/petrol receipts)',
  },
  {
    id: 'equipment_asset',
    label: 'Equipment & Small Assets (Capital Allowance)',
    txnType: 'expense',
    coaCode: '1500',
    taxDeductible: true,
    lhdnNote: 'Printers, laptops, phones (small value assets <= RM2,000 qualify for 100% CA)',
  },
  {
    id: 'other_expense',
    label: 'Other Expenses / Non-Deductible',
    txnType: 'expense',
    coaCode: '6900',
    taxDeductible: true,
    lhdnNote: 'Untick "Tax-Deductible" below for fines, summons, or personal items',
  },

  // ── Equity / Drawings (3xxx) ────────────────────────────────────────────
  {
    id: 'owner_drawing',
    label: 'Owner Drawings / Founder Transfer',
    txnType: 'owner_draw',
    coaCode: '3200',
    taxDeductible: false,
    lhdnNote: 'Personal withdrawals — excluded from P&L & not tax deductible',
  },
];

export const CATEGORY_BY_ID: Record<string, FinanceCategoryDef> = Object.fromEntries(
  FINANCE_CATEGORIES.map((c) => [c.id, c])
);

export function getCategoriesForType(txnType: TxnType): FinanceCategoryDef[] {
  return FINANCE_CATEGORIES.filter((c) => c.txnType === txnType);
}

export function getCategoryLabel(categoryId: string): string {
  return CATEGORY_BY_ID[categoryId]?.label || categoryId || 'Uncategorized';
}

export const PAYMENT_METHODS = [
  { id: 'bank_transfer', label: 'Bank Transfer / FPX' },
  { id: 'duitnow_qr', label: 'DuitNow QR / E-Wallet' },
  { id: 'card', label: 'Debit / Credit Card' },
  { id: 'cash', label: 'Petty Cash' },
  { id: 'tiktok_payout', label: 'TikTok Shop Payout' },
  { id: 'chipin', label: 'Chip-In Payout' },
  { id: 'other', label: 'Other' },
];

export interface TaxEstimateResult {
  chargeableIncome: number;
  estimatedTax: number;
  effectiveRatePct: number;
  monthlyReserve: number;
}

/**
 * Malaysia YA 2024–2026 Resident Individual (Borang B / SSM Enterprise)
 * progressive income tax schedule.
 */
export function estimateBorangBTax(netBusinessProfit: number, personalReliefs = 9000): TaxEstimateResult {
  const chargeable = Math.max(0, netBusinessProfit - Math.max(0, personalReliefs));
  if (chargeable <= 5000) {
    return { chargeableIncome: chargeable, estimatedTax: 0, effectiveRatePct: 0, monthlyReserve: 0 };
  }

  const brackets: Array<[number, number]> = [
    [5000, 0.0],
    [20000, 0.01],
    [35000, 0.03],
    [50000, 0.06],
    [70000, 0.11],
    [100000, 0.19],
    [400000, 0.25],
    [600000, 0.26],
    [2000000, 0.28],
    [Infinity, 0.3],
  ];

  let tax = 0;
  let prev = 0;
  for (const [upper, rate] of brackets) {
    if (chargeable <= prev) break;
    const slice = Math.min(chargeable, upper) - prev;
    tax += slice * rate;
    prev = upper;
  }

  // RM 400 individual tax rebate if chargeable income <= RM 35,000
  if (chargeable <= 35000) {
    tax = Math.max(0, tax - 400);
  }

  const rounded = Math.round(tax * 100) / 100;
  const eff = netBusinessProfit > 0 ? Math.round((rounded / netBusinessProfit) * 1000) / 10 : 0;

  return {
    chargeableIncome: Math.round(chargeable * 100) / 100,
    estimatedTax: rounded,
    effectiveRatePct: eff,
    monthlyReserve: Math.round((rounded / 12) * 100) / 100,
  };
}

/**
 * Malaysia YA 2024–2026 SME Corporate Tax (Form C / Sdn Bhd):
 * 15% on first RM 150,000, 17% on RM 150,001–RM 600,000, 24% above.
 */
export function estimateSdnBhdSmeTax(netBusinessProfit: number): TaxEstimateResult {
  const chargeable = Math.max(0, netBusinessProfit);
  let tax = 0;
  if (chargeable <= 150000) {
    tax = chargeable * 0.15;
  } else if (chargeable <= 600000) {
    tax = 150000 * 0.15 + (chargeable - 150000) * 0.17;
  } else {
    tax = 150000 * 0.15 + 450000 * 0.17 + (chargeable - 600000) * 0.24;
  }
  const rounded = Math.round(tax * 100) / 100;
  const eff = chargeable > 0 ? Math.round((rounded / chargeable) * 1000) / 10 : 0;

  return {
    chargeableIncome: Math.round(chargeable * 100) / 100,
    estimatedTax: rounded,
    effectiveRatePct: eff,
    monthlyReserve: Math.round((rounded / 12) * 100) / 100,
  };
}
