import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import dayjs from 'dayjs';
import { pb } from './pocketbase';
import {
  CATEGORY_BY_ID,
  estimateBorangBTax,
  estimateSdnBhdSmeTax,
  getCategoryLabel,
} from './financeCategories';
import { downloadBlob, getPbFileUrl, writeAdminAudit } from './format';
import { loadAdminSettings } from './adminSettings';
import type { AdminEntitySettings } from './adminSettings';

export interface TaxPackProgress {
  stage: 'workbook' | 'receipts' | 'zipping';
  done: number;
  total: number;
}

function sanitizeFilename(input: string, maxLen = 40): string {
  return String(input || 'Receipt')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen) || 'Receipt';
}

function getFileExtension(filename: string): string {
  const m = /\.([a-zA-Z0-9]{2,5})$/.exec(filename || '');
  return m ? m[1].toLowerCase() : 'jpg';
}

export async function exportLhdnTaxPack(params: {
  taxYear: number;
  transactions: any[];
  personalRelief?: number;
  entitySettings?: AdminEntitySettings;
  onProgress?: (progress: TaxPackProgress) => void;
}): Promise<{ receiptCount: number; failedReceipts: number; filename: string }> {
  const { taxYear, transactions, onProgress } = params;
  const entity = params.entitySettings || loadAdminSettings();
  const reliefUsed =
    typeof params.personalRelief === 'number' && Number.isFinite(params.personalRelief) && params.personalRelief >= 0
      ? Math.round(params.personalRelief)
      : entity.defaultPersonalRelief;
  const yearTxns = transactions
    .filter((t) => Number(t.tax_year || String(t.txn_date || '').slice(0, 4)) === taxYear)
    .sort((a, b) => String(a.txn_date || '').localeCompare(String(b.txn_date || '')));

  onProgress?.({ stage: 'workbook', done: 0, total: 1 });

  const zip = new JSZip();
  const receiptFileLinks = new Map<string, string[]>();

  // Prepare deterministic ZIP paths for all receipts first so Excel links match exact ZIP paths
  const downloadQueue: Array<{ txn: any; file: string; zipPath: string }> = [];
  const usedPaths = new Set<string>();

  for (const t of yearTxns) {
    const files: string[] = Array.isArray(t.receipt_file)
      ? t.receipt_file
      : t.receipt_file
        ? [String(t.receipt_file)]
        : [];
    if (!files.length) continue;

    const dateStr = String(t.txn_date || `${taxYear}-01-01`).slice(0, 10);
    const monthFolder = dateStr.slice(0, 7);
    const cleanVendor = sanitizeFilename(t.vendor_or_payer || 'Vendor', 28);
    const amtStr = Number(t.amount_myr || 0).toFixed(2);
    const pathsForTxn: string[] = [];

    files.forEach((file, idx) => {
      const ext = getFileExtension(file);
      const suffix = files.length > 1 ? `_${idx + 1}` : '';
      let candidate = `Receipts/${monthFolder}/${dateStr}_${cleanVendor}_RM${amtStr}${suffix}.${ext}`;
      let bump = 2;
      while (usedPaths.has(candidate)) {
        candidate = `Receipts/${monthFolder}/${dateStr}_${cleanVendor}_RM${amtStr}${suffix}_${bump}.${ext}`;
        bump += 1;
      }
      usedPaths.add(candidate);
      pathsForTxn.push(candidate);
      downloadQueue.push({ txn: t, file, zipPath: candidate });
    });

    receiptFileLinks.set(t.id, pathsForTxn);
  }

  // ── Aggregate Summary Metrics ───────────────────────────────────────────
  const incomeRows = yearTxns.filter((t) => t.txn_type === 'income');
  const expenseRows = yearTxns.filter((t) => t.txn_type === 'expense');
  const drawRows = yearTxns.filter((t) => t.txn_type === 'owner_draw');
  const missingReceiptRows = expenseRows.filter((t) => {
    const files = receiptFileLinks.get(t.id) || [];
    return files.length === 0 && t.receipt_status !== 'not_required';
  });

  const totalIncome = incomeRows.reduce((s, t) => s + Number(t.amount_myr || 0), 0);
  const deductibleExpenses = expenseRows
    .filter((t) => t.tax_deductible !== false)
    .reduce((s, t) => s + Number(t.amount_myr || 0), 0);
  const nonDeductibleExpenses = expenseRows
    .filter((t) => t.tax_deductible === false)
    .reduce((s, t) => s + Number(t.amount_myr || 0), 0);
  const totalExpenses = deductibleExpenses + nonDeductibleExpenses;
  const totalDraws = drawRows.reduce((s, t) => s + Number(t.amount_myr || 0), 0);
  const netProfitAccounting = totalIncome - totalExpenses;
  const adjustedBusinessIncome = Math.max(0, totalIncome - deductibleExpenses);

  const borangB = estimateBorangBTax(adjustedBusinessIncome, reliefUsed);
  const sdnBhd = estimateSdnBhdSmeTax(adjustedBusinessIncome);

  // Category breakdown (keyed by deductibility so deductible & non-deductible rows never merge)
  const catSums = new Map<string, { coa: string; label: string; type: string; deductible: string; total: number }>();
  for (const t of yearTxns) {
    if (t.txn_type === 'owner_draw') continue;
    const catId = String(t.category || 'uncategorized');
    const def = CATEGORY_BY_ID[catId];
    const deductKey = t.txn_type === 'income' ? 'na' : t.tax_deductible !== false ? 'yes' : 'no';
    const key = `${t.txn_type}:${catId}:${deductKey}`;
    const existing = catSums.get(key) || {
      coa: String(t.coa_code || def?.coaCode || ''),
      label: getCategoryLabel(catId),
      type: t.txn_type === 'income' ? 'Income' : 'Expense',
      deductible: deductKey === 'na' ? 'N/A' : deductKey === 'yes' ? 'Yes' : 'No',
      total: 0,
    };
    existing.total = Math.round((existing.total + Number(t.amount_myr || 0)) * 100) / 100;
    catSums.set(key, existing);
  }

  // ── Sheet 1: Executive P&L Summary ──────────────────────────────────────
  const summaryAoa: Array<Array<string | number>> = [
    [`${entity.businessName} (RISEV) — MALAYSIA LHDN TAX & ACCOUNTING PACK (YA ${taxYear})`],
    [
      'Entity / SSM / TIN',
      `${entity.businessName}${entity.ssmNumber ? ` · SSM ${entity.ssmNumber}` : ''}${entity.taxIdTin ? ` · TIN ${entity.taxIdTin}` : ''}`,
      'Generated',
      `${dayjs().format('DD MMM YYYY HH:mm')} (${yearTxns.length} records)`,
    ],
    [],
    ['1. PROFIT & LOSS SUMMARY', 'Amount (MYR)', 'Notes'],
    ['Gross Business Income', Number(totalIncome.toFixed(2)), `${incomeRows.length} income entries`],
    ['Less: Deductible Business Expenses', Number(deductibleExpenses.toFixed(2)), 'Allowable business deductions'],
    ['Adjusted Business Profit (Tax Basis)', Number(adjustedBusinessIncome.toFixed(2)), 'Gross Income minus Deductible Expenses'],
    ['Less: Non-Deductible Expenses', Number(nonDeductibleExpenses.toFixed(2)), 'Not deductible for LHDN'],
    ['Net Accounting Profit', Number(netProfitAccounting.toFixed(2)), 'All income minus all business expenses'],
    [],
    ['2. OWNER DRAWINGS (BALANCE SHEET / EQUITY)', 'Amount (MYR)', 'Notes'],
    ['Total Owner Drawings', Number(totalDraws.toFixed(2)), `${drawRows.length} withdrawals — excluded from P&L`],
    [],
    ['3. ESTIMATED MALAYSIA TAX REFERENCE (ESTIMATE ONLY)', 'Amount (MYR)', 'Notes'],
    [
      `Borang B (SSM Enterprise, RM ${reliefUsed.toLocaleString()} Relief)`,
      borangB.estimatedTax,
      `Chargeable: RM ${borangB.chargeableIncome.toLocaleString()} · Effective rate: ${borangB.effectiveRatePct}%`,
    ],
    ['Form C (Sdn Bhd SME 15%/17% Tier)', sdnBhd.estimatedTax, `Effective rate: ${sdnBhd.effectiveRatePct}%`],
    [],
    ['4. LHDN 7-YEAR RECEIPT AUDIT', 'Count', 'Status'],
    ['Total Expense Entries', expenseRows.length, ''],
    ['Attached Receipt Files in ZIP', downloadQueue.length, 'Stored in /Receipts/YYYY-MM/'],
    ['Expenses Missing Receipts', missingReceiptRows.length, missingReceiptRows.length === 0 ? 'COMPLETE' : 'ACTION REQUIRED'],
    [],
    ['5. CATEGORY BREAKDOWN (BY COA)', 'COA', 'Type', 'Deductible', 'Total (MYR)'],
    ...Array.from(catSums.values())
      .sort((a, b) => a.coa.localeCompare(b.coa))
      .map((c) => [c.label, c.coa, c.type, c.deductible, c.total]),
  ];

  const toLedgerRow = (t: any) => ({
    Date: String(t.txn_date || '').slice(0, 10),
    COA: t.coa_code || CATEGORY_BY_ID[t.category]?.coaCode || '',
    Category: getCategoryLabel(t.category),
    'Vendor / Payer': t.vendor_or_payer || '',
    Description: t.description || '',
    'Amount (MYR)': Number(Number(t.amount_myr || 0).toFixed(2)),
    Currency: t.currency || 'MYR',
    'Original Amt': t.original_amount ? Number(t.original_amount) : '',
    'Tax Deductible': t.txn_type === 'expense' ? (t.tax_deductible !== false ? 'Yes' : 'No') : 'N/A',
    'Payment Method': t.payment_method || '',
    'Invoice / Ref': t.invoice_number || t.external_ref || '',
    Source: t.source || 'manual',
    'Receipt Status': t.receipt_status || '',
    'Receipt File in ZIP': (receiptFileLinks.get(t.id) || []).join('; '),
    Notes: t.notes || '',
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
  wsSummary['!cols'] = [{ wch: 44 }, { wch: 18 }, { wch: 40 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive P&L');

  const appendJsonSheet = (rows: any[], name: string) => {
    const mapped = rows.length ? rows.map(toLedgerRow) : [{ Info: `No records for YA ${taxYear}` }];
    const ws = XLSX.utils.json_to_sheet(mapped);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 8 },
      { wch: 30 },
      { wch: 26 },
      { wch: 36 },
      { wch: 14 },
      { wch: 10 },
      { wch: 12 },
      { wch: 14 },
      { wch: 16 },
      { wch: 22 },
      { wch: 15 },
      { wch: 14 },
      { wch: 48 },
      { wch: 30 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  appendJsonSheet(incomeRows, 'Income Ledger');
  appendJsonSheet(expenseRows, 'Expenses Ledger');
  appendJsonSheet(drawRows, 'Owner Drawings');
  appendJsonSheet(missingReceiptRows, 'Missing Receipts');

  const xlsxBytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  zip.file(`Risev_LHDN_Ledger_YA${taxYear}.xlsx`, xlsxBytes);

  // ── Download Receipt Attachments into ZIP (using short-lived protected file token) ─
  let receiptCount = 0;
  let failedReceipts = 0;
  const totalFiles = downloadQueue.length;
  let fileToken = '';
  if (totalFiles > 0) {
    try {
      fileToken = await pb.files.getToken({ requestKey: null });
    } catch (tokErr) {
      console.warn('[TaxPack] failed to acquire protected file token:', tokErr);
    }
  }

  for (let i = 0; i < totalFiles; i++) {
    const item = downloadQueue[i];
    onProgress?.({ stage: 'receipts', done: i, total: totalFiles });
    try {
      const url = getPbFileUrl(item.txn, item.file, fileToken ? { token: fileToken } : undefined);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      zip.file(item.zipPath, buf);
      receiptCount += 1;
    } catch (err) {
      console.warn('[TaxPack] failed to fetch receipt:', item.file, err);
      failedReceipts += 1;
    }
  }

  onProgress?.({ stage: 'zipping', done: totalFiles, total: totalFiles });
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const filename = `Risev_LHDN_TaxPack_YA${taxYear}_${dayjs().format('YYYYMMDD')}.zip`;
  downloadBlob(zipBlob, filename);

  await writeAdminAudit({
    action: 'export_lhdn_tax_pack',
    targetType: 'company_transactions',
    targetId: String(taxYear),
    summary: `Exported YA ${taxYear} LHDN Tax Pack (${yearTxns.length} ledger rows, ${receiptCount} receipts)`,
    details: { taxYear, totalRows: yearTxns.length, receiptCount, failedReceipts },
  });

  return { receiptCount, failedReceipts, filename };
}
