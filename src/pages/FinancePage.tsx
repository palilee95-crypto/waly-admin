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
  Building2,
  User,
  Loader2,
  Receipt,
  Sparkles,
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
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [taxMode, setTaxMode] = useState<'borang_b' | 'sdn_bhd'>('borang_b');
  const [personalRelief, setPersonalRelief] = useState<number>(9000);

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
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
              Company Finance &amp; LHDN 7-Year Vault
            </span>
            {ocrConfigured && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-risev-soft text-risev-ink border border-risev/40">
                <Sparkles className="w-2.5 h-2.5" /> AI OCR Active
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink mt-1">
            Finance &amp; Tax Ledger
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            SSM Enterprise (Borang B) ready today · Chart of Accounts structured for Sdn Bhd (Form C).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Tax Year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="editorial-select w-auto font-semibold text-xs py-2 num"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                YA {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleSyncSubscriptions}
            disabled={syncingSubs}
            className="btn-secondary text-xs py-2 px-3"
            title="Import verified paid Risev PRO subscriptions into ledger"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingSubs ? 'animate-spin' : ''}`} />
            <span>Sync PRO</span>
          </button>

          <button
            type="button"
            onClick={() => setTiktokOpen(true)}
            className="btn-secondary text-xs py-2 px-3"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>TikTok CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportTaxPack}
            disabled={exportingPack || yearTxns.length === 0}
            className="btn-dark text-xs py-2 px-3.5"
          >
            {exportingPack ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-risev" />
            )}
            <span>
              {exportingPack && exportProgress
                ? exportProgress.stage === 'receipts'
                  ? `Packing (${exportProgress.done}/${exportProgress.total})…`
                  : 'Zipping…'
                : `LHDN Pack (${selectedYear})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openNewDrawer('expense')}
            className="btn-primary text-xs py-2 px-3.5"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Receipt</span>
          </button>
        </div>
      </div>

      {/* Missing Receipts Compliance Banner */}
      {summary.missingReceipts > 0 && (
        <div className="rounded-2xl bg-amber-50/90 border border-amber-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                {summary.missingReceipts} expense{summary.missingReceipts === 1 ? '' : 's'} in YA{' '}
                {selectedYear} missing receipt proof
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                LHDN requires supporting invoices/receipts for 7 years to claim tax deductions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'missing' ? 'all' : 'missing')}
            className="text-xs font-semibold px-3.5 py-2 rounded-xl bg-amber-900 text-white hover:bg-amber-950 transition-colors shrink-0"
          >
            {activeTab === 'missing' ? 'Show All Entries' : 'Fix Missing Receipts'}
          </button>
        </div>
      )}

      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Gross Income (YA {selectedYear})
          </p>
          <p className="font-display text-2xl font-bold text-ink num mt-3">
            {formatMYR(summary.grossIncome)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            Stands, SaaS PRO &amp; direct transfers
          </p>
        </div>

        <div className="editorial-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Deductible Expenses
          </p>
          <p className="font-display text-2xl font-bold text-ink num mt-3">
            {formatMYR(summary.deductibleExpenses)}
          </p>
          <p className="text-xs text-ink-muted mt-1 num">
            {summary.nonDeductibleExpenses > 0
              ? `+ ${formatMYR(summary.nonDeductibleExpenses)} non-deductible`
              : `${summary.attachedReceipts}/${summary.totalExpenseRows} expenses with receipts`}
          </p>
        </div>

        <div className="editorial-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Net Business Profit
          </p>
          <p
            className={`font-display text-2xl font-bold num mt-3 ${
              summary.netProfit < 0 ? 'text-rose-700' : 'text-emerald-800'
            }`}
          >
            {formatMYR(summary.netProfit, { signed: summary.netProfit < 0 })}
          </p>
          <p className="text-xs text-ink-muted mt-1 num">
            Taxable basis: {formatMYR(summary.taxableProfit)}
          </p>
        </div>

        <div className="editorial-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Owner Drawings
          </p>
          <p className="font-display text-2xl font-bold text-ink num mt-3">
            {formatMYR(summary.ownerDraws)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            Separated from P&amp;L (COA 3200)
          </p>
        </div>
      </div>

      {/* Monthly Chart + Malaysia Tax Estimator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 editorial-card p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Monthly Cashflow — YA {selectedYear}
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Business income vs expenses across all 12 months
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-ink" /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-risev" /> Expenses
              </span>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.months} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE4" vertical={false} />
                <XAxis
                  dataKey="month"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                  width={40}
                />
                <Tooltip
                  cursor={{ fill: '#F4F2EC' }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E7E5E4',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  formatter={(value: any, name: string) => [
                    formatMYR(Number(value || 0)),
                    name === 'income' ? 'Income' : 'Expenses',
                  ]}
                />
                <Bar dataKey="income" fill="#111111" radius={[5, 5, 0, 0]} maxBarSize={18} />
                <Bar dataKey="expense" fill="#FFC700" radius={[5, 5, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Malaysia LHDN Tax Estimator Card */}
        <section className="lg:col-span-5 editorial-card p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-base font-bold text-ink">Malaysia LHDN Tax Estimate</h2>
              <div className="inline-flex p-0.5 rounded-xl bg-subtle border border-hairline">
                <button
                  type="button"
                  aria-pressed={taxMode === 'borang_b'}
                  onClick={() => setTaxMode('borang_b')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                    taxMode === 'borang_b' ? 'bg-paper text-ink shadow-sm' : 'text-ink-muted'
                  }`}
                >
                  <User className="w-3 h-3" /> Borang B
                </button>
                <button
                  type="button"
                  aria-pressed={taxMode === 'sdn_bhd'}
                  onClick={() => setTaxMode('sdn_bhd')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                    taxMode === 'sdn_bhd' ? 'bg-paper text-ink shadow-sm' : 'text-ink-muted'
                  }`}
                >
                  <Building2 className="w-3 h-3" /> Sdn Bhd
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-canvas border border-hairline p-4 space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-ink-muted">Estimated Tax Payable</span>
                <span className="font-display text-2xl font-bold text-ink num">
                  {formatMYR(activeTax.estimatedTax)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-hairline text-xs">
                <div>
                  <span className="text-ink-muted block">Chargeable Income</span>
                  <span className="font-semibold text-ink num">{formatMYR(activeTax.chargeableIncome)}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Set Aside Monthly</span>
                  <span className="font-semibold text-ink num">
                    {formatMYR(activeTax.monthlyReserve)}/mo
                  </span>
                </div>
              </div>
            </div>

            {taxMode === 'borang_b' ? (
              <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                <label htmlFor="personal-relief" className="text-ink-secondary font-medium">
                  Personal Reliefs (MYR)
                </label>
                <input
                  id="personal-relief"
                  type="number"
                  min={0}
                  step={500}
                  value={personalRelief}
                  onChange={(e) => setPersonalRelief(Math.max(0, Number(e.target.value) || 0))}
                  className="editorial-input w-28 py-1.5 text-right text-xs num"
                />
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink-muted leading-relaxed">
                SME Tier: 15% on first RM150k, 17% on RM150k–RM600k, 24% above.
              </p>
            )}
          </div>

          <p className="text-[11px] text-ink-muted mt-4 pt-3 border-t border-hairline">
            Planning estimate only (effective rate {activeTax.effectiveRatePct}%). Export your Tax Pack ZIP
            for final submission via MyTax or a licensed tax agent.
          </p>
        </section>
      </div>

      {/* Unified Ledger Section */}
      <section className="editorial-card overflow-hidden">
        {/* Tabs & Search Toolbar */}
        <div className="px-5 py-4 border-b border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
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
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  activeTab === t.id
                    ? 'bg-ink text-white'
                    : t.id === 'missing' && summary.missingReceipts > 0
                      ? 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                      : 'text-ink-secondary hover:bg-subtle'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor, invoice, COA…"
                className="editorial-input pl-8 py-2 text-xs sm:w-56"
              />
            </div>
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="editorial-select py-2 text-xs sm:w-48"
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

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas/80 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="text-left px-5 py-3 font-semibold">Date</th>
                <th className="text-left px-4 py-3 font-semibold">Vendor / Description</th>
                <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">Category &amp; COA</th>
                <th className="text-left px-4 py-3 font-semibold hidden sm:table-cell">Receipt</th>
                <th className="text-right px-5 py-3 font-semibold">Amount (MYR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-14 text-center text-xs text-ink-muted">
                    Loading YA {selectedYear} ledger…
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-16 text-center">
                    <Receipt className="w-8 h-8 text-ink-muted/60 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-ink">No ledger entries yet</p>
                    <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
                      Upload your first receipt, sync Risev PRO subscriptions, or import your TikTok Shop
                      CSV to build your LHDN audit trail.
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openNewDrawer('expense')}
                        className="btn-primary text-xs"
                      >
                        <Plus className="w-3.5 h-3.5" /> Upload Receipt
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
                      className="hover:bg-canvas/70 cursor-pointer transition-colors"
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span className="text-xs font-medium text-ink num">{formatDate(row.txn_date)}</span>
                        {row.invoice_number && (
                          <span className="block text-[11px] font-mono text-ink-muted truncate max-w-[120px]">
                            {row.invoice_number}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 min-w-[200px]">
                        <p className="text-sm font-semibold text-ink truncate max-w-[300px]">
                          {row.vendor_or_payer || '—'}
                        </p>
                        {row.description && (
                          <p className="text-xs text-ink-muted truncate max-w-[320px] mt-0.5">
                            {row.description}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 hidden md:table-cell">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-subtle border border-hairline text-ink-secondary">
                            {row.coa_code || catDef?.coaCode || '—'}
                          </span>
                          <span className="text-xs text-ink-secondary truncate max-w-[200px]">
                            {getCategoryLabel(row.category)}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 hidden sm:table-cell whitespace-nowrap">
                        {hasReceipt ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <Paperclip className="w-3 h-3" />
                            {files.length} file{files.length > 1 ? 's' : ''}
                          </span>
                        ) : isMissing ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                            <AlertTriangle className="w-3 h-3" /> Missing
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                            <CheckCircle2 className="w-3 h-3" /> N/A
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <span
                          className={`text-sm font-semibold num ${
                            row.txn_type === 'income'
                              ? 'text-emerald-700'
                              : row.txn_type === 'owner_draw'
                                ? 'text-ink-muted'
                                : 'text-ink'
                          }`}
                        >
                          {row.txn_type === 'income' ? '+' : row.txn_type === 'expense' ? '-' : ''}
                          {formatMYR(row.amount_myr)}
                        </span>
                        <span className="block text-[10px] uppercase tracking-wider text-ink-muted">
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
