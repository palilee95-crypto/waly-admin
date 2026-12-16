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
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { appendNonDemoFilter, isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';
import { formatDate, formatMYR } from '../lib/format';
import { useToast } from '../context/ToastContext';

interface OverviewState {
  loading: boolean;
  totalMerchants: number;
  activeProCount: number;
  mrrMyr: number;
  availableStands: number;
  recentMerchants: any[];
  transactions: any[];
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
  });

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const hasDemoCol = await supportsIsDemoFilter();
      const nonDemoMerchant = appendNonDemoFilter('', 'is_demo', hasDemoCol);
      const nonDemoSub = appendNonDemoFilter('', 'merchant.is_demo', hasDemoCol);
      const currentYear = dayjs().year();

      const [merchantsPage, subsList, standsPage, txnsList, pricingRec] = await Promise.all([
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
      chartData: Object.values(buckets),
    };
  }, [state.transactions]);

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
            {dayjs().format('dddd, DD MMMM YYYY')}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink mt-1">
            Executive Overview
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Live Risev operations, company cashflow, and Malaysia LHDN receipt readiness.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={load} disabled={state.loading} className="btn-secondary text-xs">
            <RefreshCw className={`w-3.5 h-3.5 ${state.loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/finance?new=expense')}
            className="btn-primary text-xs"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Upload Receipt</span>
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Live MRR */}
        <div className="editorial-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              Live SaaS MRR
            </span>
            <div className="w-8 h-8 rounded-xl bg-risev-soft flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-risev-ink" />
            </div>
          </div>
          <div className="mt-4">
            <p className="font-display text-2xl font-bold text-ink num">
              {state.loading ? '—' : formatMYR(state.mrrMyr)}
            </p>
            <p className="text-xs text-ink-muted mt-1">
              {state.activeProCount} active paid PRO store{state.activeProCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {/* Real Stores */}
        <button
          type="button"
          onClick={() => navigate('/merchants')}
          className="editorial-card p-5 flex flex-col justify-between text-left hover:shadow-card-hover transition-shadow"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              Real Stores
            </span>
            <div className="w-8 h-8 rounded-xl bg-subtle flex items-center justify-center">
              <Store className="w-4 h-4 text-ink-secondary" />
            </div>
          </div>
          <div className="mt-4">
            <p className="font-display text-2xl font-bold text-ink num">
              {state.loading ? '—' : state.totalMerchants.toLocaleString()}
            </p>
            <p className="text-xs text-ink-muted mt-1">
              Demo-isolated · {state.availableStands.toLocaleString()} stands in stock
            </p>
          </div>
        </button>

        {/* Net Profit MTD */}
        <button
          type="button"
          onClick={() => navigate('/finance')}
          className="editorial-card p-5 flex flex-col justify-between text-left hover:shadow-card-hover transition-shadow"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              Net Profit ({dayjs().format('MMM')})
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center">
              <Wallet className="w-4 h-4 text-emerald-700" />
            </div>
          </div>
          <div className="mt-4">
            <p
              className={`font-display text-2xl font-bold num ${
                financeMetrics.mtdProfit < 0 ? 'text-rose-700' : 'text-ink'
              }`}
            >
              {state.loading ? '—' : formatMYR(financeMetrics.mtdProfit, { signed: financeMetrics.mtdProfit < 0 })}
            </p>
            <p className="text-xs text-ink-muted mt-1 num">
              YTD {formatMYR(financeMetrics.ytdProfit)} · In {formatMYR(financeMetrics.mtdIncome)}
            </p>
          </div>
        </button>

        {/* LHDN Receipt Compliance */}
        <button
          type="button"
          onClick={() =>
            navigate(financeMetrics.missingReceiptsCount > 0 ? '/finance?filter=missing' : '/finance')
          }
          className="editorial-card p-5 flex flex-col justify-between text-left hover:shadow-card-hover transition-shadow"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              LHDN Vault Score
            </span>
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                financeMetrics.missingReceiptsCount > 0 ? 'bg-amber-50' : 'bg-emerald-50'
              }`}
            >
              {financeMetrics.missingReceiptsCount > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-700" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
              )}
            </div>
          </div>
          <div className="mt-4">
            <p className="font-display text-2xl font-bold text-ink num">
              {state.loading ? '—' : `${financeMetrics.compliancePct}%`}
            </p>
            <p className="text-xs mt-1">
              {financeMetrics.missingReceiptsCount > 0 ? (
                <span className="text-amber-700 font-medium">
                  {financeMetrics.missingReceiptsCount} expense
                  {financeMetrics.missingReceiptsCount === 1 ? '' : 's'} missing receipt
                </span>
              ) : (
                <span className="text-emerald-700 font-medium">
                  All {dayjs().year()} expenses documented
                </span>
              )}
            </p>
          </div>
        </button>
      </div>

      {/* Quick Actions Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: 'Upload Receipt',
            desc: 'Snap photo or AI-scan bill',
            icon: Receipt,
            onClick: () => navigate('/finance?new=expense'),
          },
          {
            label: 'Generate QR Batch',
            desc: 'Codes + 29mm sticker PDF',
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
              className="group editorial-card px-4 py-3.5 flex items-center gap-3 text-left hover:border-hairline-strong hover:shadow-card-hover transition-all"
            >
              <div className="w-9 h-9 rounded-xl bg-canvas border border-hairline group-hover:bg-risev-soft group-hover:border-risev/50 flex items-center justify-center shrink-0 transition-colors">
                <Icon className="w-4 h-4 text-ink-secondary group-hover:text-ink" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{item.label}</p>
                <p className="text-xs text-ink-muted truncate">{item.desc}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Cashflow Chart + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 6-Month Cashflow */}
        <section className="lg:col-span-7 editorial-card p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-display text-base font-bold text-ink">Company Cashflow (6 Months)</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Income vs business expenses (owner drawings excluded)
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/finance')}
              className="text-xs font-semibold text-ink-secondary hover:text-ink inline-flex items-center gap-1"
            >
              <span>Open Ledger</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={financeMetrics.chartData} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE4" vertical={false} />
                <XAxis
                  dataKey="month"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#78716C', fontSize: 12 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: '#F4F2EC' }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E7E5E4',
                    borderRadius: '12px',
                    boxShadow: '0 8px 24px rgba(17,17,17,0.08)',
                    fontSize: '12px',
                  }}
                  formatter={(value: any, name: string) => [
                    formatMYR(Number(value || 0)),
                    name === 'income' ? 'Income' : 'Expenses',
                  ]}
                />
                <Bar dataKey="income" fill="#111111" radius={[6, 6, 0, 0]} maxBarSize={26} />
                <Bar dataKey="expense" fill="#FFC700" radius={[6, 6, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 pt-4 border-t border-hairline flex items-center justify-between text-xs text-ink-muted">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-ink" /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-risev" /> Expenses
              </span>
            </div>
            <span className="num">
              {dayjs().year()} YTD: In {formatMYR(financeMetrics.ytdIncome)} · Out{' '}
              {formatMYR(financeMetrics.ytdExpense)}
            </span>
          </div>
        </section>

        {/* Recent Real Store Signups */}
        <section className="lg:col-span-5 editorial-card p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-ink">Latest Real Stores</h2>
              <p className="text-xs text-ink-muted mt-0.5">Demo accounts filtered out</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/merchants')}
              className="text-xs font-semibold text-ink-secondary hover:text-ink inline-flex items-center gap-1"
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
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-canvas/70 -mx-2 px-2 rounded-xl transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{m.name || 'Unnamed Store'}</p>
                    <p className="text-xs text-ink-muted truncate mt-0.5">
                      {m.expand?.owner?.phone || m.category || 'General'} · {formatDate(m.created)}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${
                      m.status === 'active'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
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
    </div>
  );
};
