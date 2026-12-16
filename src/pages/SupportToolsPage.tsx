import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  Phone,
  RotateCcw,
  AlertTriangle,
  ShieldCheck,
  Store,
  User,
  Clock,
  Loader2,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { formatDateTime } from '../lib/format';
import { useToast } from '../context/ToastContext';

export const SupportToolsPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Phone / ID lookup
  const [lookupInput, setLookupInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [lookupResult, setLookupResult] = useState<{
    users: any[];
    merchants: any[];
    cards: any[];
  } | null>(null);

  // Test store reset
  const [resetMerchantId, setResetMerchantId] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<any | null>(null);
  const [confirmStoreName, setConfirmStoreName] = useState('');
  const [deleteOrphanShadow, setDeleteOrphanShadow] = useState(true);
  const [executingReset, setExecutingReset] = useState(false);

  // Audit logs
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  const loadAuditLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const page = await pb
        .collection('admin_audit_logs')
        .getList(1, 30, { sort: '-created', requestKey: null })
        .catch(() => ({ items: [] }));
      setAuditLogs(page.items);
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    loadAuditLogs();
  }, [loadAuditLogs]);

  const handleDryRun = useCallback(
    async (targetId?: string) => {
      const mid = (targetId ?? resetMerchantId).trim();
      if (!mid) {
        toast.error('Enter a Merchant ID first');
        return;
      }
      setPreviewLoading(true);
      setDryRunResult(null);
      setConfirmStoreName('');
      try {
        const res: any = await pb.send('/api/risev/admin/support/reset-test-store', {
          method: 'POST',
          body: {
            merchant_id: mid,
            dry_run: true,
            delete_orphan_shadow_users: deleteOrphanShadow,
          },
          requestKey: null,
        });
        setDryRunResult(res);
      } catch (err: any) {
        toast.error('Dry-run failed', err?.response?.message || err?.message);
      } finally {
        setPreviewLoading(false);
      }
    },
    [resetMerchantId, deleteOrphanShadow, toast]
  );

  // Pre-fill reset tool if navigated from MerchantDetailDrawer
  useEffect(() => {
    const mid = searchParams.get('resetMerchant');
    if (mid) {
      setResetMerchantId(mid);
      const next = new URLSearchParams(searchParams);
      next.delete('resetMerchant');
      setSearchParams(next, { replace: true });
      handleDryRun(mid);
    }
  }, [searchParams, setSearchParams, handleDryRun]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = lookupInput.trim();
    if (!raw) return;
    setSearching(true);
    try {
      const digits = raw.replace(/\D/g, '');
      const phoneTail = digits.length >= 8 ? digits.slice(-9) : raw;

      const [usersRes, merchantsDirect] = await Promise.all([
        pb
          .collection('users')
          .getList(1, 10, {
            filter: pb.filter('phone ~ {:tail} || email ~ {:raw} || name ~ {:raw} || id = {:raw}', {
              tail: phoneTail,
              raw,
            }),
            sort: '-created',
            requestKey: null,
          })
          .catch(() => ({ items: [] })),
        pb
          .collection('merchants')
          .getList(1, 10, {
            filter: pb.filter('id = {:raw} || name ~ {:raw} || pwa_slug ~ {:raw}', { raw }),
            expand: 'owner',
            requestKey: null,
          })
          .catch(() => ({ items: [] })),
      ]);

      const ownerIds = usersRes.items.map((u) => u.id);
      let ownerMerchants: any[] = [];
      let userCards: any[] = [];

      if (ownerIds.length > 0) {
        const ownerFilter = ownerIds
          .map((id) => pb.filter('owner = {:id}', { id }))
          .join(' || ');
        const custFilter = ownerIds
          .map((id) => pb.filter('customer = {:id}', { id }))
          .join(' || ');
        const [om, uc] = await Promise.all([
          pb
            .collection('merchants')
            .getList(1, 10, { filter: ownerFilter, expand: 'owner', requestKey: null })
            .catch(() => ({ items: [] })),
          pb
            .collection('loyalty_cards')
            .getList(1, 12, { filter: custFilter, expand: 'merchant', requestKey: null })
            .catch(() => ({ items: [] })),
        ]);
        ownerMerchants = om.items;
        userCards = uc.items;
      }

      const merchantMap = new Map<string, any>();
      for (const m of [...merchantsDirect.items, ...ownerMerchants]) {
        merchantMap.set(m.id, m);
      }

      setLookupResult({
        users: usersRes.items,
        merchants: Array.from(merchantMap.values()),
        cards: userCards,
      });
    } catch (err: any) {
      toast.error('Lookup failed', err?.message);
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!dryRunResult?.merchant_id) return;
    setExecutingReset(true);
    try {
      const res: any = await pb.send('/api/risev/admin/support/reset-test-store', {
        method: 'POST',
        body: {
          merchant_id: dryRunResult.merchant_id,
          dry_run: false,
          confirm_store_name: confirmStoreName.trim(),
          delete_orphan_shadow_users: deleteOrphanShadow,
        },
        requestKey: null,
      });
      toast.success(
        `Reset ${res.store_name}`,
        `Deleted ${res.deleted_total || 0} test record(s) cleanly.`
      );
      setDryRunResult(null);
      setConfirmStoreName('');
      await loadAuditLogs();
    } catch (err: any) {
      toast.error('Reset failed', err?.response?.message || err?.message);
    } finally {
      setExecutingReset(false);
    }
  };

  const totalPendingDelete: number = dryRunResult?.counts
    ? Object.values(dryRunResult.counts as Record<string, number>).reduce(
        (s: number, v: number) => s + Number(v || 0),
        0
      )
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-ink">
            Support &amp; Audit Trail
          </h1>
          <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-paper/90 border border-black/[0.045] text-ink-secondary">
            Safe Operations
          </span>
        </div>

        <button
          type="button"
          onClick={loadAuditLogs}
          disabled={loadingLogs}
          className="btn-secondary text-xs py-2 px-3.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
          <span>Refresh Logs</span>
        </button>
      </div>

      {/* 2-Column Bento Operations Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT: Instant Phone / ID Lookup */}
        <section className="lg:col-span-6 editorial-card p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-risev-soft flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-ink">Instant Phone / Store Lookup</h2>
              <p className="text-xs text-ink-muted">
                Cross-checks users, owned stores, and customer loyalty cards
              </p>
            </div>
          </div>

          <form onSubmit={handleLookup} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="e.g. 01110209669, +6012…, or store name"
                className="pill-input pl-10 py-2.5 text-xs"
              />
            </div>
            <button type="submit" disabled={searching} className="btn-dark text-xs px-5">
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
            </button>
          </form>

          {lookupResult && (
            <div className="space-y-4 pt-3 border-t border-hairline">
              {/* Merchants */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-2">
                  Stores ({lookupResult.merchants.length})
                </p>
                {lookupResult.merchants.length === 0 ? (
                  <p className="text-xs text-ink-muted">No matching merchants.</p>
                ) : (
                  <div className="space-y-2">
                    {lookupResult.merchants.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-2xl bg-subtle/70 border border-hairline px-4 py-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ink flex items-center gap-1.5">
                            <Store className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                            <span className="truncate">{m.name}</span>
                          </p>
                          <p className="text-[11px] font-mono text-ink-muted mt-0.5">{m.id}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => navigate(`/merchants?open=${encodeURIComponent(m.id)}`)}
                            className="btn-secondary text-[11px] py-1.5 px-3"
                          >
                            Inspect <ArrowUpRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetMerchantId(m.id);
                              handleDryRun(m.id);
                            }}
                            className="btn-secondary text-[11px] py-1.5 px-3 text-rose-600"
                          >
                            Dry-Run Reset
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Users */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-2">
                  Users ({lookupResult.users.length})
                </p>
                {lookupResult.users.length === 0 ? (
                  <p className="text-xs text-ink-muted">No matching user accounts.</p>
                ) : (
                  <div className="space-y-1.5">
                    {lookupResult.users.map((u) => (
                      <div
                        key={u.id}
                        className="rounded-2xl bg-subtle/70 border border-hairline px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-ink flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                            <span className="truncate">{u.name || 'Unnamed User'}</span>
                          </p>
                          <p className="font-mono text-[11px] text-ink-muted">{u.phone || u.email}</p>
                        </div>
                        <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-paper border border-hairline text-ink-secondary">
                          {u.role || 'customer'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Loyalty Cards */}
              {lookupResult.cards.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-2">
                    Customer Loyalty Cards ({lookupResult.cards.length})
                  </p>
                  <div className="space-y-1.5">
                    {lookupResult.cards.map((card) => (
                      <div
                        key={card.id}
                        className="rounded-2xl bg-subtle/70 border border-hairline px-4 py-2.5 flex items-center justify-between text-xs"
                      >
                        <span className="font-semibold text-ink">
                          {card.expand?.merchant?.name || card.merchant}
                        </span>
                        <span className="font-mono text-ink-secondary num">
                          {card.stamps || 0} stamps · {card.points || 0} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* RIGHT: Safe Test Store Reset */}
        <section className="lg:col-span-6 editorial-card p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-50 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5 text-rose-600" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-ink">Safe Test Store Reset</h2>
              <p className="text-xs text-ink-muted">
                Wipes test activity while preserving store config, catalogue, rewards &amp; multi-store customers
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={resetMerchantId}
              onChange={(e) => setResetMerchantId(e.target.value)}
              placeholder="Paste Merchant ID (e.g. z9i3elgvhj9vhzq)"
              className="pill-input font-mono py-2.5 flex-1"
            />
            <button
              type="button"
              disabled={previewLoading || !resetMerchantId.trim()}
              onClick={() => handleDryRun()}
              className="btn-secondary text-xs shrink-0"
            >
              {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Dry-Run Preview'}
            </button>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-ink-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={deleteOrphanShadow}
              onChange={(e) => setDeleteOrphanShadow(e.target.checked)}
              className="rounded accent-ink"
            />
            <span>Also delete orphan shadow customer accounts created only at this store</span>
          </label>

          {dryRunResult && (
            <div className="rounded-3xl bg-subtle/70 border border-hairline p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-ink">{dryRunResult.store_name}</p>
                  <p className="text-[11px] font-mono text-ink-muted">{dryRunResult.merchant_id}</p>
                </div>
                <span
                  className={`text-xs font-semibold px-3 py-1 rounded-full num ${
                    totalPendingDelete > 0
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {totalPendingDelete} record{totalPendingDelete === 1 ? '' : 's'} to clear
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {Object.entries(dryRunResult.counts || {}).map(([col, count]) => (
                  <div
                    key={col}
                    className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-paper border border-hairline"
                  >
                    <span className="font-mono text-[11px] text-ink-secondary truncate">{col}</span>
                    <span
                      className={`font-bold num ${Number(count) > 0 ? 'text-rose-600' : 'text-ink-muted'}`}
                    >
                      {Number(count)}
                    </span>
                  </div>
                ))}
              </div>

              {totalPendingDelete > 0 ? (
                <div className="pt-3 border-t border-hairline space-y-3">
                  <div className="flex items-start gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-2xl p-3">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Type exact store name{' '}
                      <strong className="font-semibold">{dryRunResult.store_name}</strong> below to
                      permanently wipe these test records.
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={confirmStoreName}
                      onChange={(e) => setConfirmStoreName(e.target.value)}
                      placeholder={dryRunResult.store_name}
                      className="pill-input flex-1"
                    />
                    <button
                      type="button"
                      disabled={
                        executingReset ||
                        confirmStoreName.trim().toLowerCase() !==
                          String(dryRunResult.store_name || '').trim().toLowerCase()
                      }
                      onClick={handleConfirmReset}
                      className="btn-danger text-xs shrink-0"
                    >
                      {executingReset ? 'Wiping…' : 'Confirm Wipe'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>This store is already completely clean (0 test records).</span>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Admin Audit Logs */}
      <section className="editorial-card overflow-hidden">
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-subtle flex items-center justify-center">
              <Clock className="w-4 h-4 text-ink-secondary" />
            </div>
            <h2 className="font-display text-base font-bold text-ink">Recent Admin Audit Trail</h2>
          </div>
          <span className="text-xs font-medium text-ink-muted num">
            Latest {auditLogs.length} events
          </span>
        </div>

        <div className="divide-y divide-hairline">
          {loadingLogs ? (
            <div className="py-10 text-center text-xs text-ink-muted">Loading audit logs…</div>
          ) : auditLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-ink-muted">
              No admin actions recorded yet. Finance exports, stand swaps, PRO overrides, and store resets
              will appear here.
            </div>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-subtle/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-subtle border border-hairline text-ink-secondary">
                      {log.action}
                    </span>
                    <span className="text-xs font-semibold text-ink truncate">{log.summary}</span>
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    by {log.actor_email || 'superuser'}
                    {log.target_id ? ` · ${log.target_type}/${log.target_id}` : ''}
                  </p>
                </div>
                <span className="text-xs text-ink-muted num shrink-0">{formatDateTime(log.created)}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
