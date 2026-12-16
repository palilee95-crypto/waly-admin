import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  TrendingUp,
  Store,
  Wallet,
  ShieldCheck,
  AlertTriangle,
  Receipt,
  QrCode,
  Repeat,
  Phone,
  ArrowUpRight,
  RefreshCw,
  BarChart3,
  Plus,
  Flame,
  Sparkles,
  PlayCircle,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { appendNonDemoFilter, isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';
import { formatDate, formatMYR } from '../lib/format';
import { useToast } from '../context/ToastContext';
import type { GrowthRadarItem } from '../components/WhatsAppFollowUpModal';
import {
  computeProfileWindowStats,
  formatCompactCount,
  toFiniteNumber,
} from '../lib/tiktokTypes';
import type { TikTokOverviewResponse } from '../lib/tiktokTypes';

interface OverviewState {
  loading: boolean;
  totalMerchants: number;
  activeProCount: number;
  mrrMyr: number;
  availableStands: number;
  recentMerchants: any[];
  transactions: any[];
  radarCounts: { hot_pro: number; onboarding_rescue: number; silent_churn: number };
  radarTopItems: GrowthRadarItem[];
  tiktokOverview: TikTokOverviewResponse | null;
}

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [state, setState] = useState<OverviewState>({
    loading: true,
    totalMerchants: 0,
    activeProCount: 0,
    mrrMyr: 0,
    availableStands: 0,
    recentMerchants: [],
    transactions: [],
    radarCounts: { hot_pro: 0, onboarding_rescue: 0, silent_churn: 0 },
    radarTopItems: [],
    tiktokOverview: null,
  });

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const hasDemoCol = await supportsIsDemoFilter();
      const nonDemoMerchant = appendNonDemoFilter('', 'is_demo', hasDemoCol);
      const nonDemoSub = appendNonDemoFilter('', 'merchant.is_demo', hasDemoCol);
      const currentYear = dayjs().year();

      const [merchantsPage, subsList, standsPage, txnsList, pricingRec, radarRes, tiktokRes] =
        await Promise.all([
          pb
            .collection('merchants')
            .getList(1, 6, {
              filter: nonDemoMerchant,
              sort: '-created',
              expand: 'owner',
              requestKey: null,
            })
            .catch(() => ({ totalItems: 0, items: [] })),
          pb
            .collection('subscriptions')
            .getFullList({
              filter: nonDemoSub,
              requestKey: null,
            })
            .catch(() => []),
          pb
            .collection('activation_codes')
            .getList(1, 1, {
              filter: 'is_redeemed = false && plan != "affiliate_demo"',
              requestKey: null,
            })
            .catch(() => ({ totalItems: 0 })),
          pb
            .collection('company_transactions')
            .getFullList({
              filter: `tax_year >= ${currentYear - 1}`,
              sort: '-txn_date,-created',
              requestKey: null,
            })
            .catch(() => []),
          pb
            .collection('pricing_settings')
            .getOne('pricesettings02', { requestKey: null })
            .catch(() => null),
          pb
            .send('/api/risev/admin/growth/radar', { method: 'GET', requestKey: null })
            .catch(() => null),
          pb
            .send('/api/risev/admin/tiktok/overview', { method: 'GET', requestKey: null })
            .catch(() => null),
        ]);

      const proMonthlyPrice =
        pricingRec && Number((pricingRec as any).base_price_1m) > 0
          ? Number((pricingRec as any).base_price_1m)
          : 97;
      const now = dayjs();

      let activeProCount = 0;
      let mrrMyr = 0;
      for (const s of subsList as any[]) {
        if (s.status !== 'active' || s.is_test === true) continue;
        if (s.grant_source === 'admin_comp' || s.grant_source === 'activation_code') continue;
        if (s.current_period_end && dayjs(s.current_period_end).isBefore(now)) continue;
        const payId = String(s.chipin_payment_id || '').trim().toUpperCase();
        if (
          !payId ||
          payId.startsWith('CODE_') ||
          payId.startsWith('COMP_') ||
          payId.startsWith('ADMIN_') ||
          payId.startsWith('FREE_TRIAL_') ||
          payId.startsWith('SUB-')
        ) {
          continue;
        }
        if (s.plan === 'pro') {
          activeProCount += 1;
          mrrMyr += proMonthlyPrice;
        } else if (s.plan === 'business' || s.plan === 'enterprise') {
          activeProCount += 1;
          mrrMyr += 199;
        }
      }

      const realMerchants = (merchantsPage.items || []).filter((m: any) => !isDemoRecord(m));
      setState({
        loading: false,
        totalMerchants: hasDemoCol ? merchantsPage.totalItems : realMerchants.length,
        activeProCount,
        mrrMyr,
        availableStands: standsPage.totalItems,
        recentMerchants: realMerchants,
        transactions: txnsList,
        radarCounts: {
          hot_pro: Number(radarRes?.counts?.hot_pro || 0),
          onboarding_rescue: Number(radarRes?.counts?.onboarding_rescue || 0),
          silent_churn: Number(radarRes?.counts?.silent_churn || 0),
        },
        radarTopItems: Array.isArray(radarRes?.items) ? radarRes.items.slice(0, 4) : [],
        tiktokOverview: tiktokRes && tiktokRes.ok ? (tiktokRes as TikTokOverviewResponse) : null,
      });
    } catch (err: any) {
      toast.error('Failed to load overview', err?.message);
      setState((prev) => ({ ...prev, loading: false }));
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const financeMetrics = useMemo(() => {
    const now = dayjs();
    const thisMonth = now.format('YYYY-MM');
    const thisYear = now.year();

    let mtdIncome = 0;
    let mtdExpense = 0;
    let ytdIncome = 0;
    let ytdExpense = 0;
    let totalExpensesCount = 0;
    let attachedReceiptsCount = 0;
    let missingReceiptsCount = 0;

    // 6-month chart buckets
    const buckets: Record<string, { month: string; key: string; income: number; expense: number }> = {};
    for (let i = 5; i >= 0; i--) {
      const m = now.subtract(i, 'month');
      const key = m.format('YYYY-MM');
      buckets[key] = { month: m.format('MMM'), key, income: 0, expense: 0 };
    }

    for (const t of state.transactions) {
      const amt = Number(t.amount_myr || 0);
      const dateStr = String(t.txn_date || '');
      const ym = dateStr.slice(0, 7);
      const yr = Number(t.tax_year || dateStr.slice(0, 4) || 0);

      if (t.txn_type === 'income') {
        if (ym === thisMonth) mtdIncome += amt;
        if (yr === thisYear) ytdIncome += amt;
        if (buckets[ym]) buckets[ym].income += amt;
      } else if (t.txn_type === 'expense') {
        if (ym === thisMonth) mtdExpense += amt;
        if (yr === thisYear) ytdExpense += amt;
        if (buckets[ym]) buckets[ym].expense += amt;
        if (yr === thisYear) {
          totalExpensesCount += 1;
          const hasFiles = Array.isArray(t.receipt_file) && t.receipt_file.length > 0;
          if (hasFiles || t.receipt_status === 'attached') {
            attachedReceiptsCount += 1;
          } else if (t.receipt_status !== 'not_required') {
            missingReceiptsCount += 1;
          }
        }
      }
    }

    const compliancePct =
      totalExpensesCount === 0
        ? 100
        : Math.round(((totalExpensesCount - missingReceiptsCount) / totalExpensesCount) * 100);
    const chartData = Object.values(buckets);
    const hasChartData = chartData.some((b) => b.income > 0 || b.expense > 0);

    return {
      mtdProfit: mtdIncome - mtdExpense,
      mtdIncome,
      mtdExpense,
      ytdProfit: ytdIncome - ytdExpense,
      ytdIncome,
      ytdExpense,
      missingReceiptsCount,
      attachedReceiptsCount,
      totalExpensesCount,
      compliancePct,
      chartData,
      hasChartData,
    };
  }, [state.transactions]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-ink">
            Dashboard
          </h1>
          <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-paper/90 border border-black/[0.045] text-ink-secondary">
            {dayjs().format('ddd, DD MMM YYYY')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            disabled={state.loading}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${state.loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/finance?new=expense')}
            className="btn-primary text-xs py-2 px-4"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>Upload Receipt</span>
          </button>
        </div>
      </div>

      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Live SaaS MRR — Gold Hero */}
        <div className="bento-kpi-gold p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0 relative z-10">
            <TrendingUp className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">Live SaaS MRR</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight truncate">
              {state.loading ? '—' : formatMYR(state.mrrMyr)}
            </p>
            <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
              {state.activeProCount} paid PRO store{state.activeProCount === 1 ? '' : 's'}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-amber-700/70 absolute top-4 right-4 z-10" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-risev/35 blur-md"
          />
        </div>

        {/* Real Stores — Crisp White */}
        <button
          type="button"
          onClick={() => navigate('/merchants')}
          className="bento-kpi-white p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
        >
          <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Real Stores</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight truncate">
              {state.loading ? '—' : state.totalMerchants.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5 truncate">
              {state.availableStands.toLocaleString()} stands in stock
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-ink-muted/60 absolute top-4 right-4" />
        </button>

        {/* YTD Net Profit — Mint Hero */}
        <button
          type="button"
          onClick={() => navigate('/finance')}
          className="bento-kpi-mint p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
        >
          <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0 relative z-10">
            <Wallet className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 relative z-10">
            <p className="text-xs font-medium text-ink-secondary">
              Net Profit (YA {dayjs().year()})
            </p>
            <p
              className={`font-display text-[22px] sm:text-2xl font-extrabold num mt-0.5 leading-tight truncate ${
                financeMetrics.ytdProfit < 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {state.loading
                ? '—'
                : formatMYR(financeMetrics.ytdProfit, { signed: financeMetrics.ytdProfit < 0 })}
            </p>
            <p className="text-[11px] text-ink-secondary mt-0.5 num truncate">
              {dayjs().format('MMM')} MTD {formatMYR(financeMetrics.mtdProfit)}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-emerald-700/70 absolute top-4 right-4 z-10" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-emerald-300/25 blur-md"
          />
        </button>

        {/* LHDN Vault Score — Crisp White */}
        <button
          type="button"
          onClick={() =>
            navigate(financeMetrics.missingReceiptsCount > 0 ? '/finance?filter=missing' : '/finance')
          }
          className="bento-kpi-white p-5 flex items-center gap-4 text-left hover:shadow-card-hover"
        >
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              financeMetrics.missingReceiptsCount > 0
                ? 'bg-amber-50 text-amber-600'
                : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            {financeMetrics.missingReceiptsCount > 0 ? (
              <AlertTriangle className="w-5 h-5" strokeWidth={2} />
            ) : (
              <ShieldCheck className="w-5 h-5" strokeWidth={2} />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">LHDN Vault Score</p>
            <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
              {state.loading ? '—' : `${financeMetrics.compliancePct}%`}
            </p>
            <p className="text-[11px] mt-0.5 truncate">
              {financeMetrics.missingReceiptsCount > 0 ? (
                <span className="text-amber-700 font-semibold">
                  {financeMetrics.missingReceiptsCount} missing receipt
                  {financeMetrics.missingReceiptsCount === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="text-emerald-600 font-semibold">100% documented</span>
              )}
            </p>
          </div>
        </button>
      </div>

      {/* Quick Actions Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          {
            label: 'Upload Receipt',
            desc: 'Snap photo or AI-scan bill',
            icon: Receipt,
            onClick: () => navigate('/finance?new=expense'),
          },
          {
            label: 'Generate QR Batch',
            desc: 'Up to 528 full-A4 stickers',
            icon: QrCode,
            onClick: () => navigate('/stands?action=generate'),
          },
          {
            label: 'Swap Broken Stand',
            desc: 'Bind replacement QR safely',
            icon: Repeat,
            onClick: () => navigate('/stands?tab=replace'),
          },
          {
            label: 'Phone Lookup',
            desc: 'Inspect store or reset test data',
            icon: Phone,
            onClick: () => navigate('/support'),
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="group editorial-card px-4 py-3.5 flex items-center gap-3.5 text-left hover:shadow-card-hover transition-all"
            >
              <div className="w-10 h-10 rounded-2xl bg-subtle group-hover:bg-risev group-hover:shadow-pill flex items-center justify-center shrink-0 transition-all">
                <Icon className="w-4 h-4 text-ink-secondary group-hover:text-ink transition-colors" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink truncate">{item.label}</p>
                <p className="text-xs text-ink-muted truncate">{item.desc}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Cashflow Chart + Latest Real Stores */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 6-Month Cashflow */}
        <section className="lg:col-span-7 editorial-card p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-risev-soft flex items-center justify-center">
                <BarChart3 className="w-4 h-4 text-amber-600" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-ink">Company Cashflow (6M)</h2>
                <p className="text-[11px] text-ink-muted">Income vs business expenses</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-3 text-xs font-medium text-ink-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-risev" /> Income
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D8DAE2]" /> Expenses
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/finance')}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                <span>Open Ledger</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="h-60 w-full relative">
            {!state.loading && !financeMetrics.hasChartData && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none">
                <div className="w-12 h-12 rounded-2xl bg-subtle border border-hairline flex items-center justify-center mb-2">
                  <BarChart3 className="w-5 h-5 text-ink-muted" />
                </div>
                <p className="text-sm font-bold text-ink">No data yet</p>
              </div>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={financeMetrics.chartData} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFEFF4" vertical={false} />
                <XAxis
                  dataKey="month"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#7C7C88', fontSize: 12, fontWeight: 500 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#7C7C88', fontSize: 11 }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                  width={40}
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
                <Bar dataKey="income" fill="#FFD014" radius={[6, 6, 0, 0]} maxBarSize={24} />
                <Bar dataKey="expense" fill="#D8DAE2" radius={[6, 6, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 pt-3.5 border-t border-hairline flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Owner drawings excluded from operating P&amp;L</span>
            <span className="num font-semibold text-ink-secondary">
              YA {dayjs().year()} · In {formatMYR(financeMetrics.ytdIncome)} · Out{' '}
              {formatMYR(financeMetrics.ytdExpense)}
            </span>
          </div>
        </section>

        {/* Latest Real Stores */}
        <section className="lg:col-span-5 editorial-card p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-subtle flex items-center justify-center">
                <Store className="w-4 h-4 text-ink-secondary" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-ink">Latest Real Stores</h2>
                <p className="text-[11px] text-ink-muted">Demo accounts filtered out</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/merchants')}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <span>All stores</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-hairline flex-1">
            {state.loading ? (
              <div className="py-12 text-center text-xs text-ink-muted">Loading stores…</div>
            ) : state.recentMerchants.length === 0 ? (
              <div className="py-12 text-center text-xs text-ink-muted">No real merchants yet.</div>
            ) : (
              state.recentMerchants.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => navigate(`/merchants?open=${encodeURIComponent(m.id)}`)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-subtle/60 -mx-2 px-2.5 rounded-2xl transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{m.name || 'Unnamed Store'}</p>
                    <p className="text-xs text-ink-muted truncate mt-0.5">
                      {m.expand?.owner?.phone || m.category || 'General'} · {formatDate(m.created)}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${
                      m.status === 'active'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                        : 'bg-subtle text-ink-muted border-hairline'
                    }`}
                  >
                    {m.status || 'active'}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Hot PRO Leads & Stuck Stores Bento Strip */}
      <section className="editorial-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-risev-soft flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4 text-amber-600" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Growth &amp; PRO Upsell Radar
              </h2>
              <p className="text-xs text-ink-muted">
                {state.radarCounts.hot_pro} Hot PRO lead{state.radarCounts.hot_pro === 1 ? '' : 's'} ·{' '}
                {state.radarCounts.onboarding_rescue} onboarding rescue ·{' '}
                {state.radarCounts.silent_churn} silent store{state.radarCounts.silent_churn === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/merchants?tab=radar')}
            className="btn-primary text-xs py-2 px-4 self-start sm:self-auto"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Open Full Radar</span>
          </button>
        </div>

        {state.loading ? (
          <p className="text-xs text-ink-muted py-4">Scanning real stores…</p>
        ) : state.radarTopItems.length === 0 ? (
          <p className="text-xs text-ink-muted py-4">
            No urgent PRO leads or stuck stores detected right now.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {state.radarTopItems.map((it) => (
              <button
                key={it.merchant_id}
                type="button"
                onClick={() => navigate('/merchants?tab=radar')}
                className="rounded-2xl bg-subtle/60 hover:bg-subtle border border-hairline p-4 text-left transition-all flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                      it.segment === 'hot_pro'
                        ? 'bg-risev-soft text-risev-ink'
                        : it.segment === 'onboarding_rescue'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {it.segment === 'hot_pro'
                      ? 'Hot PRO'
                      : it.segment === 'onboarding_rescue'
                        ? 'Onboarding'
                        : 'Silent'}
                  </span>
                  <span className="text-[11px] font-bold text-ink num">
                    {it.is_pro
                      ? `${it.customers_used.toLocaleString()} · ${it.plan_label}`
                      : `${it.customers_used}/${it.customer_cap}`}
                  </span>
                </div>
                <div>
                  <p className="text-sm font-bold text-ink truncate">{it.store_name}</p>
                  <p className="text-[11px] text-ink-muted truncate mt-0.5">
                    {it.reasons[0] || (it.is_pro ? it.plan_label : `${it.quota_pct}% quota`)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Compact TikTok Pulse Bento Strip */}
      {(() => {
        const tt = state.tiktokOverview;
        const prof = tt?.snapshots?.profile?.payload || null;
        const ads = tt?.snapshots?.ads?.payload || null;
        const leadsCount = tt?.snapshots?.comments?.payload?.leads?.length || 0;
        const win = computeProfileWindowStats(prof);
        const handle = prof?.username
          ? `@${prof.username.replace(/^@+/, '')}`
          : tt?.snapshots?.profile?.handle || '@risev.loyalty';
        return (
          <section className="editorial-card p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
                  <PlayCircle className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    TikTok Pulse · {handle}
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Organic profile velocity, TikTok Shop ledger &amp; comment leads
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/tiktok')}
                className="btn-secondary text-xs py-2 px-4 self-start sm:self-auto"
              >
                <span>Open TikTok Hub</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => navigate('/tiktok')}
                className="rounded-2xl bg-subtle/60 hover:bg-subtle border border-hairline p-4 text-left transition-all"
              >
                <p className="text-[11px] font-medium text-ink-muted">Followers</p>
                <p className="font-display text-lg font-extrabold text-ink num mt-0.5">
                  {prof ? Number(prof.followers_count || 0).toLocaleString() : '—'}
                </p>
                <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                  {prof
                    ? `${win.followerGrowth7d >= 0 ? '+' : ''}${win.followerGrowth7d.toLocaleString()} (7d)`
                    : 'Not synced'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate('/tiktok?tab=videos')}
                className="rounded-2xl bg-subtle/60 hover:bg-subtle border border-hairline p-4 text-left transition-all"
              >
                <p className="text-[11px] font-medium text-ink-muted">Video Views (7d)</p>
                <p className="font-display text-lg font-extrabold text-ink num mt-0.5">
                  {prof ? formatCompactCount(win.views7d) : '—'}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  {prof ? `${formatCompactCount(win.comments7d)} comments (7d)` : 'Sync snapshot'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate('/tiktok')}
                className="rounded-2xl bg-subtle/60 hover:bg-subtle border border-hairline p-4 text-left transition-all"
              >
                <p className="text-[11px] font-medium text-ink-muted">TikTok Shop Net (YTD)</p>
                <p className="font-display text-lg font-extrabold text-ink num mt-0.5 truncate">
                  {tt ? formatMYR(tt.shop_ledger.ytd.net_myr) : '—'}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5 truncate">
                  {toFiniteNumber(ads?.totals?.roas) > 0
                    ? `${toFiniteNumber(ads?.totals?.roas).toFixed(2)}x Ads ROAS`
                    : tt
                      ? `Gross ${formatMYR(tt.shop_ledger.ytd.shop_gross_myr)}`
                      : 'Live Finance ledger'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate('/tiktok?tab=leads')}
                className="rounded-2xl bg-subtle/60 hover:bg-subtle border border-hairline p-4 text-left transition-all"
              >
                <p className="text-[11px] font-medium text-ink-muted">Comment Leads</p>
                <p className="font-display text-lg font-extrabold text-ink num mt-0.5">
                  {tt?.snapshots?.comments ? leadsCount.toLocaleString() : '—'}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  {tt?.acquisition
                    ? `${tt.acquisition.real_stores_7d} new stores (7d)`
                    : 'Buying-intent inbox'}
                </p>
              </button>
            </div>
          </section>
        );
      })()}
    </div>
  );
};
