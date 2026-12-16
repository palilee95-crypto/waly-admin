import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Plus,
  RefreshCw,
  Download,
  FileSpreadsheet,
  AlertTriangle,
  Search,
  Paperclip,
  CheckCircle2,
  Loader2,
  Receipt,
  Sparkles,
  Wallet,
  BarChart3,
  Layers,
  ArrowUpRight,
  Calendar,
  Pencil,
  Check,
  FileText,
  SlidersHorizontal,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import {
  CATEGORY_BY_ID,
  estimateBorangBTax,
  estimateSdnBhdSmeTax,
  FINANCE_CATEGORIES,
  getCategoryLabel,
} from '../lib/financeCategories';
import type { TxnType } from '../lib/financeCategories';
import {
  ADMIN_SETTINGS_EVENT,
  loadAdminSettings,
  saveAdminSettings,
} from '../lib/adminSettings';
import type { TaxFilingMode } from '../lib/adminSettings';
import { exportLhdnTaxPack } from '../lib/taxPackExport';
import type { TaxPackProgress } from '../lib/taxPackExport';
import { formatDate, formatMYR } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { TransactionDrawer } from '../components/TransactionDrawer';
import { TikTokImportModal } from '../components/TikTokImportModal';

type FilterTab = 'all' | 'income' | 'expense' | 'owner_draw' | 'missing';

export const FinancePage: React.FC = () => {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const currentYear = dayjs().year();
  const initialSettings = useMemo(() => loadAdminSettings(), []);

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [taxMode, setTaxMode] = useState<TaxFilingMode>(initialSettings.defaultTaxMode);
  const [personalRelief, setPersonalRelief] = useState<number>(initialSettings.defaultPersonalRelief);
  const [editingRelief, setEditingRelief] = useState(false);
  const [reliefDraft, setReliefDraft] = useState(String(initialSettings.defaultPersonalRelief));

  const [transactions, setTransactions] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingSubs, setSyncingSubs] = useState(false);
  const [exportingPack, setExportingPack] = useState(false);
  const [exportProgress, setExportProgress] = useState<TaxPackProgress | null>(null);
  const [ocrConfigured, setOcrConfigured] = useState<boolean | null>(null);

  // Drawer & Modal states
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<any | null>(null);
  const [drawerDefaultType, setDrawerDefaultType] = useState<TxnType>('expense');
  const [tiktokOpen, setTiktokOpen] = useState(false);

  // Sync if SettingsModal updates LHDN defaults
  useEffect(() => {
    const onSettingsChanged = () => {
      const s = loadAdminSettings();
      setTaxMode(s.defaultTaxMode);
      setPersonalRelief(s.defaultPersonalRelief);
      setReliefDraft(String(s.defaultPersonalRelief));
    };
    window.addEventListener(ADMIN_SETTINGS_EVENT, onSettingsChanged);
    return () => window.removeEventListener(ADMIN_SETTINGS_EVENT, onSettingsChanged);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [txns, accts, ocrStatus] = await Promise.all([
        pb
          .collection('company_transactions')
          .getFullList({
            sort: '-txn_date,-created',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('company_accounts')
          .getFullList({
            sort: 'name',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .send('/api/risev/admin/ocr-status', { method: 'GET', requestKey: null })
          .catch(() => ({ configured: false })),
      ]);

      setTransactions(txns);
      setAccounts(accts);
      setOcrConfigured(Boolean(ocrStatus?.configured));
    } catch (err: any) {
      toast.error('Failed to load finance ledger', err?.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Honor URL query deep-links (?new=expense | ?new=income | ?filter=missing)
  useEffect(() => {
    const newParam = searchParams.get('new');
    const filterParam = searchParams.get('filter');

    if (newParam === 'expense' || newParam === 'income' || newParam === 'owner_draw') {
      setEditingRecord(null);
      setDrawerDefaultType(newParam);
      setDrawerOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
    if (filterParam === 'missing') {
      setActiveTab('missing');
      const next = new URLSearchParams(searchParams);
      next.delete('filter');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const yearOptions = useMemo(() => {
    const yrs = new Set<number>([currentYear, currentYear - 1]);
    for (const t of transactions) {
      const y = Number(t.tax_year || String(t.txn_date || '').slice(0, 4));
      if (y >= 2020 && y <= 2035) yrs.add(y);
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [transactions, currentYear]);

  const yearTxns = useMemo(
    () =>
      transactions.filter(
        (t) => Number(t.tax_year || String(t.txn_date || '').slice(0, 4)) === selectedYear
      ),
    [transactions, selectedYear]
  );

  const existingExternalRefs = useMemo(() => {
    const s = new Set<string>();
    for (const t of transactions) {
      if (t.external_ref) s.add(String(t.external_ref));
    }
    return s;
  }, [transactions]);

  const summary = useMemo(() => {
    let grossIncome = 0;
    let deductibleExpenses = 0;
    let nonDeductibleExpenses = 0;
    let ownerDraws = 0;
    let missingReceipts = 0;
    let attachedReceipts = 0;
    let totalExpenseRows = 0;

    const months = Array.from({ length: 12 }, (_, idx) => ({
      month: dayjs().month(idx).format('MMM'),
      income: 0,
      expense: 0,
    }));

    for (const t of yearTxns) {
      const amt = Number(t.amount_myr || 0);
      const mIdx = Math.max(0, Math.min(11, Number(String(t.txn_date || '').slice(5, 7)) - 1 || 0));

      if (t.txn_type === 'income') {
        grossIncome += amt;
        months[mIdx].income += amt;
      } else if (t.txn_type === 'expense') {
        totalExpenseRows += 1;
        months[mIdx].expense += amt;
        if (t.tax_deductible !== false) {
          deductibleExpenses += amt;
        } else {
          nonDeductibleExpenses += amt;
        }
        const files = Array.isArray(t.receipt_file) ? t.receipt_file : t.receipt_file ? [t.receipt_file] : [];
        if (files.length > 0 || t.receipt_status === 'attached') {
          attachedReceipts += 1;
        } else if (t.receipt_status !== 'not_required') {
          missingReceipts += 1;
        }
      } else if (t.txn_type === 'owner_draw') {
        ownerDraws += amt;
      }
    }

    const totalExpenses = deductibleExpenses + nonDeductibleExpenses;
    const netProfit = grossIncome - totalExpenses;
    const taxableProfit = Math.max(0, grossIncome - deductibleExpenses);
    const hasChartData = months.some((m) => m.income > 0 || m.expense > 0);

    return {
      grossIncome,
      deductibleExpenses,
      nonDeductibleExpenses,
      totalExpenses,
      ownerDraws,
      netProfit,
      taxableProfit,
      missingReceipts,
      attachedReceipts,
      totalExpenseRows,
      months,
      hasChartData,
      borangB: estimateBorangBTax(taxableProfit, personalRelief),
      sdnBhd: estimateSdnBhdSmeTax(taxableProfit),
    };
  }, [yearTxns, personalRelief]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return yearTxns.filter((t) => {
      if (activeTab === 'income' && t.txn_type !== 'income') return false;
      if (activeTab === 'expense' && t.txn_type !== 'expense') return false;
      if (activeTab === 'owner_draw' && t.txn_type !== 'owner_draw') return false;
      if (activeTab === 'missing') {
        if (t.txn_type !== 'expense') return false;
        const files = Array.isArray(t.receipt_file) ? t.receipt_file : t.receipt_file ? [t.receipt_file] : [];
        if (files.length > 0 || t.receipt_status === 'not_required') return false;
      }
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;

      if (!q) return true;
      return (
        String(t.vendor_or_payer || '').toLowerCase().includes(q) ||
        String(t.description || '').toLowerCase().includes(q) ||
        String(t.invoice_number || '').toLowerCase().includes(q) ||
        String(t.coa_code || '').toLowerCase().includes(q) ||
        getCategoryLabel(t.category).toLowerCase().includes(q)
      );
    });
  }, [yearTxns, activeTab, categoryFilter, search]);

  const handleSyncSubscriptions = async () => {
    setSyncingSubs(true);
    try {
      const res: any = await pb.send('/api/risev/admin/finance/sync-subscriptions', {
        method: 'POST',
        body: {},
        requestKey: null,
      });
      if (Array.isArray(res?.warnings) && res.warnings.length > 0) {
        toast.warning(
          `Synced ${res?.synced || 0} entries with warnings`,
          res.warnings.join(' · ')
        );
      } else {
        toast.success(
          `Synced ${res?.synced || 0} subscription payment${res?.synced === 1 ? '' : 's'}`,
          `${formatMYR(res?.total_myr || 0)} added (${res?.skipped || 0} already recorded).`
        );
      }
      await loadData();
    } catch (err: any) {
      toast.error('Subscription sync failed', err?.response?.message || err?.message);
    } finally {
      setSyncingSubs(false);
    }
  };

  const handleExportTaxPack = async () => {
    setExportingPack(true);
    setExportProgress({ stage: 'workbook', done: 0, total: 1 });
    try {
      const res = await exportLhdnTaxPack({
        taxYear: selectedYear,
        transactions,
        personalRelief,
        entitySettings: loadAdminSettings(),
        onProgress: setExportProgress,
      });
      if (res.failedReceipts > 0) {
        toast.warning(
          `Downloaded YA ${selectedYear} Pack with ${res.failedReceipts} missing file${res.failedReceipts === 1 ? '' : 's'}`,
          `Bundled ${res.receiptCount} receipt(s) into ${res.filename}. Re-export if needed.`
        );
      } else {
        toast.success(
          `Downloaded YA ${selectedYear} LHDN Tax Pack`,
          `${res.receiptCount} receipt file${res.receiptCount === 1 ? '' : 's'} bundled into ${res.filename}`
        );
      }
    } catch (err: any) {
      toast.error('Export failed', err?.message);
    } finally {
      setExportingPack(false);
      setExportProgress(null);
    }
  };

  const handleTaxModeSwitch = (mode: TaxFilingMode) => {
    setTaxMode(mode);
    saveAdminSettings({ defaultTaxMode: mode });
  };

  const commitReliefEdit = () => {
    const val = Math.max(0, Math.round(Number(reliefDraft) || 0));
    setPersonalRelief(val);
    setReliefDraft(String(val));
    setEditingRelief(false);
    saveAdminSettings({ defaultPersonalRelief: val });
  };

  const openNewDrawer = (type: TxnType) => {
    setEditingRecord(null);
    setDrawerDefaultType(type);
    setDrawerOpen(true);
  };

  const activeTax = taxMode === 'borang_b' ? summary.borangB : summary.sdnBhd;
  const tiktokAccountId =
    accounts.find((a) => String(a.name || '').toLowerCase().includes('tiktok'))?.id ||
    accounts.find((a) => a.account_type === 'bank')?.id ||
    accounts[0]?.id ||
    '';

  return (
    <div className="space-y-6">
      {/* Header Row matching mockup */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-ink">
            Finance &amp; Tax Ledger
          </h1>
          {ocrConfigured && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-risev-soft text-risev-ink border border-risev/40">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              AI OCR Active
            </span>
          )}
        </div>

        {/* Action Pill Toolbar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative inline-flex items-center">
            <Calendar className="w-3.5 h-3.5 text-ink-secondary absolute left-3.5 pointer-events-none" />
            <select
              aria-label="Tax Year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="pill-select pl-9 pr-8 py-2 num cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  YA {y}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleSyncSubscriptions}
            disabled={syncingSubs}
            className="btn-secondary text-xs py-2 px-3.5"
            title="Import verified paid Risev PRO subscriptions into ledger"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingSubs ? 'animate-spin' : ''}`} />
            <span>Sync PRO</span>
          </button>

          <button
            type="button"
            onClick={() => setTiktokOpen(true)}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>TikTok CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportTaxPack}
            disabled={exportingPack || yearTxns.length === 0}
            className="btn-dark text-xs py-2 px-4"
          >
            {exportingPack ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-risev" />
            ) : (
              <Download className="w-3.5 h-3.5 text-risev" />
            )}
            <span>
              {exportingPack && exportProgress
                ? exportProgress.stage === 'receipts'
                  ? `Packing (${exportProgress.done}/${exportProgress.total})…`
                  : 'Zipping…'
                : 'LHDN Pack'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openNewDrawer('expense')}
            className="btn-primary text-xs py-2 px-4"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>Upload Receipt</span>
          </button>
        </div>
      </div>

      {/* Missing Receipts Compliance Banner */}
      {summary.missingReceipts > 0 && (
        <div className="rounded-3xl bg-amber-50/95 border border-amber-200/80 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-card">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-amber-100 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">
                {summary.missingReceipts} expense{summary.missingReceipts === 1 ? '' : 's'} in YA{' '}
                {selectedYear} missing receipt proof
              </p>
              <p className="text-xs text-amber-800/90 mt-0.5">
                LHDN requires supporting invoices/receipts for 7 years to claim tax deductions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'missing' ? 'all' : 'missing')}
            className="btn-dark text-xs py-2 px-4 shrink-0"
          >
            {activeTab === 'missing' ? 'Show All Entries' : 'Fix Missing Receipts'}
          </button>
        </div>
      )}

      {/* 4 Signature Bento KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Gross Income — Golden Hero Card */}
        <div className="bento-kpi-gold p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0 relative z-10">
            <Wallet className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Gross Income</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight truncate">
              {formatMYR(summary.grossIncome)}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-amber-700/70 absolute top-4 right-4 z-10" />
          {/* Soft decorative wave accent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-risev/35 blur-md"
          />
        </div>

        {/* Expenses — Crisp White Card */}
        <div className="bento-kpi-white p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Expenses</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight truncate">
              {formatMYR(summary.totalExpenses)}
            </p>
            {summary.totalExpenseRows > 0 && (
              <p className="text-[11px] text-ink-muted mt-0.5 num truncate">
                {summary.attachedReceipts}/{summary.totalExpenseRows} with receipt
              </p>
            )}
          </div>
        </div>

        {/* Net Profit — Mint Green Hero Card */}
        <div className="bento-kpi-mint p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0 relative z-10">
            <BarChart3 className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Net Profit</p>
            <p
              className={`font-display text-[22px] sm:text-2xl font-extrabold num mt-0.5 leading-tight truncate ${
                summary.netProfit < 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {formatMYR(summary.netProfit, { signed: summary.netProfit < 0 })}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-emerald-700/70 absolute top-4 right-4 z-10" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-emerald-300/25 blur-md"
          />
        </div>

        {/* Owner Drawings — Crisp White Card */}
        <div className="bento-kpi-white p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Owner Drawings</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight truncate">
              {formatMYR(summary.ownerDraws)}
            </p>
          </div>
        </div>
      </div>

      {/* Middle 2-Column Bento Row: Monthly Cashflow + LHDN Tax Estimate */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Monthly Cashflow Chart */}
        <section className="lg:col-span-7 editorial-card p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-risev-soft flex items-center justify-center">
                <BarChart3 className="w-4 h-4 text-amber-600" />
              </div>
              <h2 className="font-display text-base font-bold text-ink">Monthly Cashflow</h2>
            </div>

            <div className="flex items-center gap-4 text-xs font-medium text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-risev" />
                Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#D8DAE2]" />
                Expenses
              </span>
            </div>
          </div>

          <div className="h-60 w-full relative">
            {!loading && !summary.hasChartData && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none">
                <div className="w-12 h-12 rounded-2xl bg-subtle/90 border border-hairline flex items-center justify-center mb-2">
                  <BarChart3 className="w-5 h-5 text-ink-muted" />
                </div>
                <p className="text-sm font-bold text-ink">No data yet</p>
                <p className="text-xs text-ink-muted mt-0.5">
                  YA {selectedYear} entries will chart here automatically
                </p>
              </div>
            )}

            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.months} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFEFF4" vertical={false} />
                <XAxis
                  dataKey="month"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#7C7C88', fontSize: 11, fontWeight: 500 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#7C7C88', fontSize: 11 }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                  width={38}
                />
                <Tooltip
                  cursor={{ fill: '#F6F6F9', radius: 8 }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #ECECEF',
                    borderRadius: '16px',
                    boxShadow: '0 10px 30px -8px rgba(20,20,22,0.12)',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                  formatter={(value: any, name: string) => [
                    formatMYR(Number(value || 0)),
                    name === 'income' ? 'Income' : 'Expenses',
                  ]}
                />
                <Bar dataKey="income" fill="#FFD014" radius={[6, 6, 0, 0]} maxBarSize={18} />
                <Bar dataKey="expense" fill="#D8DAE2" radius={[6, 6, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* LHDN Tax Estimate Card */}
        <section className="lg:col-span-5 editorial-card p-6 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            {/* Title + Borang B / Sdn Bhd Toggle */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-risev-soft flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-amber-600" />
                </div>
                <h2 className="font-display text-base font-bold text-ink truncate">
                  LHDN Tax Estimate
                </h2>
              </div>

              <div className="inline-flex p-1 rounded-full bg-subtle border border-black/[0.04] shrink-0">
                <button
                  type="button"
                  aria-pressed={taxMode === 'borang_b'}
                  onClick={() => handleTaxModeSwitch('borang_b')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                    taxMode === 'borang_b'
                      ? 'bg-risev-soft text-ink shadow-sm ring-1 ring-risev/70'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Borang B
                </button>
                <button
                  type="button"
                  aria-pressed={taxMode === 'sdn_bhd'}
                  onClick={() => handleTaxModeSwitch('sdn_bhd')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                    taxMode === 'sdn_bhd'
                      ? 'bg-risev-soft text-ink shadow-sm ring-1 ring-risev/70'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Sdn Bhd
                </button>
              </div>
            </div>

            {/* Warm Cream Estimated Tax Hero Box */}
            <div className="rounded-3xl bg-gradient-to-br from-[#FFFDF2] via-[#FFF9E2] to-[#FAF7EC] border border-amber-100/90 p-5 space-y-3">
              <div>
                <p className="text-xs font-medium text-ink-secondary">Estimated Tax Payable</p>
                <p className="font-display text-3xl font-extrabold text-ink num mt-1">
                  {formatMYR(activeTax.estimatedTax)}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-amber-200/50 text-xs">
                <div>
                  <span className="text-[11px] text-ink-muted block">Chargeable</span>
                  <span className="font-bold text-ink num">{formatMYR(activeTax.chargeableIncome)}</span>
                </div>
                <div>
                  <span className="text-[11px] text-ink-muted block">Set Aside</span>
                  <span className="font-bold text-ink num">{formatMYR(activeTax.monthlyReserve)}/mo</span>
                </div>
                <div>
                  <span className="text-[11px] text-ink-muted block">Eff. Rate</span>
                  <span className="font-bold text-ink num">{activeTax.effectiveRatePct}%</span>
                </div>
              </div>
            </div>

            {/* Personal Reliefs Row (with inline pencil edit) */}
            {taxMode === 'borang_b' ? (
              <div className="rounded-2xl bg-subtle/75 border border-black/[0.03] px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-ink-secondary">Personal Reliefs</span>

                {editingRelief ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-ink-muted">RM</span>
                    <input
                      aria-label="Personal Reliefs MYR"
                      type="number"
                      min={0}
                      step={500}
                      autoFocus
                      value={reliefDraft}
                      onChange={(e) => setReliefDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitReliefEdit();
                        if (e.key === 'Escape') {
                          setReliefDraft(String(personalRelief));
                          setEditingRelief(false);
                        }
                      }}
                      className="w-24 bg-paper border border-hairline-strong rounded-full px-3 py-1 text-right text-xs font-bold text-ink num focus:outline-none focus:ring-2 focus:ring-risev"
                    />
                    <button
                      type="button"
                      onClick={commitReliefEdit}
                      aria-label="Save personal reliefs"
                      className="w-7 h-7 rounded-full bg-risev text-ink flex items-center justify-center shadow-sm"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <span className="font-display text-sm font-extrabold text-ink num">
                      RM {personalRelief.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReliefDraft(String(personalRelief));
                        setEditingRelief(true);
                      }}
                      aria-label="Edit personal reliefs"
                      className="w-7 h-7 rounded-full bg-paper hover:bg-risev-soft border border-hairline flex items-center justify-center text-ink-secondary hover:text-ink transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-subtle/75 border border-black/[0.03] px-4 py-3 text-xs text-ink-secondary leading-relaxed">
                <strong className="text-ink">SME Form C Tiers:</strong> 15% on first RM 150k · 17% on
                RM 150k–600k · 24% above.
              </div>
            )}
          </div>

          <p className="text-[11px] text-ink-muted leading-relaxed">
            YA {selectedYear} Malaysia planning estimate (incl. RM 400 rebate if Borang B chargeable
            income ≤ RM 35k). Export LHDN Pack for final MyTax filing.
          </p>
        </section>
      </div>

      {/* Unified Ledger Bento Card */}
      <section className="editorial-card overflow-hidden">
        {/* Pill Filter Tabs & Search Toolbar */}
        <div className="px-5 py-4 border-b border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {(
              [
                { id: 'all', label: `All (${yearTxns.length})` },
                { id: 'income', label: 'Income' },
                { id: 'expense', label: 'Expenses' },
                { id: 'owner_draw', label: 'Owner Draws' },
                {
                  id: 'missing',
                  label: `Missing Receipts${summary.missingReceipts ? ` (${summary.missingReceipts})` : ''}`,
                },
              ] as Array<{ id: FilterTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={activeTab === t.id}
                onClick={() => setActiveTab(t.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  activeTab === t.id
                    ? 'bg-[#1C1D22] text-white shadow-sm'
                    : t.id === 'missing' && summary.missingReceipts > 0
                      ? 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
                className="pill-input pl-9 sm:w-52"
              />
            </div>

            <div className="relative inline-flex items-center">
              <SlidersHorizontal className="w-3.5 h-3.5 text-ink-muted absolute left-3.5 pointer-events-none" />
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="pill-select pl-9 pr-8 py-2 w-full sm:w-48 cursor-pointer"
              >
                <option value="all">All categories</option>
                {FINANCE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.coaCode} · {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            {filteredRows.length > 0 && (
              <thead className="bg-canvas/70 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="text-left px-6 py-3 font-semibold">Date</th>
                  <th className="text-left px-4 py-3 font-semibold">Vendor / Description</th>
                  <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">Category &amp; COA</th>
                  <th className="text-left px-4 py-3 font-semibold hidden sm:table-cell">Receipt</th>
                  <th className="text-right px-6 py-3 font-semibold">Amount (MYR)</th>
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-16 text-center text-xs text-ink-muted">
                    Loading YA {selectedYear} ledger…
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-16 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-subtle flex items-center justify-center mx-auto mb-3">
                      <Receipt className="w-6 h-6 text-ink-muted" />
                    </div>
                    <p className="text-sm font-bold text-ink">No ledger entries yet</p>
                    <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
                      Upload a receipt, sync Risev PRO subscriptions, or import your TikTok Shop CSV.
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openNewDrawer('expense')}
                        className="btn-primary text-xs px-5"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                        Upload Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => openNewDrawer('income')}
                        className="btn-secondary text-xs"
                      >
                        Log Income
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const files = Array.isArray(row.receipt_file)
                    ? row.receipt_file
                    : row.receipt_file
                      ? [row.receipt_file]
                      : [];
                  const hasReceipt = files.length > 0;
                  const isMissing =
                    row.txn_type === 'expense' && !hasReceipt && row.receipt_status !== 'not_required';
                  const catDef = CATEGORY_BY_ID[row.category];

                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setEditingRecord(row);
                        setDrawerOpen(true);
                      }}
                      className="hover:bg-subtle/50 cursor-pointer transition-colors"
                    >
                      <td className="px-6 py-3.5 whitespace-nowrap">
                        <span className="text-xs font-semibold text-ink num">{formatDate(row.txn_date)}</span>
                        {row.invoice_number && (
                          <span className="block text-[11px] font-mono text-ink-muted truncate max-w-[135px] mt-0.5">
                            {row.invoice_number}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 min-w-[200px]">
                        <p className="text-sm font-semibold text-ink truncate max-w-[320px]">
                          {row.vendor_or_payer || '—'}
                        </p>
                        {row.description && (
                          <p className="text-xs text-ink-muted truncate max-w-[340px] mt-0.5">
                            {row.description}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 hidden md:table-cell">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-subtle border border-hairline text-ink-secondary">
                            {row.coa_code || catDef?.coaCode || '—'}
                          </span>
                          <span className="text-xs text-ink-secondary truncate max-w-[210px]">
                            {getCategoryLabel(row.category)}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 hidden sm:table-cell whitespace-nowrap">
                        {hasReceipt ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                            <Paperclip className="w-3 h-3" />
                            {files.length} file{files.length > 1 ? 's' : ''}
                          </span>
                        ) : isMissing ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80">
                            <AlertTriangle className="w-3 h-3" /> Missing
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                            <CheckCircle2 className="w-3 h-3" /> N/A
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        <span
                          className={`text-sm font-bold num ${
                            row.txn_type === 'income'
                              ? 'text-emerald-600'
                              : row.txn_type === 'owner_draw'
                                ? 'text-ink-muted'
                                : 'text-ink'
                          }`}
                        >
                          {row.txn_type === 'income' ? '+' : row.txn_type === 'expense' ? '-' : ''}
                          {formatMYR(row.amount_myr)}
                        </span>
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mt-0.5">
                          {row.txn_type === 'owner_draw'
                            ? 'Owner Draw'
                            : row.txn_type === 'expense' && row.tax_deductible === false
                              ? 'Non-Deductible'
                              : row.txn_type}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Split-Screen Receipt Drawer */}
      <TransactionDrawer
        open={drawerOpen}
        record={editingRecord}
        defaultType={drawerDefaultType}
        accounts={accounts}
        ocrConfigured={ocrConfigured}
        onClose={() => setDrawerOpen(false)}
        onSaved={loadData}
      />

      {/* TikTok CSV Import Modal */}
      <TikTokImportModal
        open={tiktokOpen}
        existingRefs={existingExternalRefs}
        defaultAccountId={tiktokAccountId}
        onClose={() => setTiktokOpen(false)}
        onImported={loadData}
      />
    </div>
  );
};
