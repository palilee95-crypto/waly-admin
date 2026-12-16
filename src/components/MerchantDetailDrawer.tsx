import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  X,
  Copy,
  ExternalLink,
  Crown,
  Users,
  QrCode,
  Calendar,
  RotateCcw,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { formatDate, getEnvInfo, writeAdminAudit } from '../lib/format';
import { useToast } from '../context/ToastContext';

interface MerchantDetailDrawerProps {
  merchantId: string | null;
  onClose: () => void;
  onUpdated: () => void;
}

export const MerchantDetailDrawer: React.FC<MerchantDetailDrawerProps> = ({
  merchantId,
  onClose,
  onUpdated,
}) => {
  const toast = useToast();
  const navigate = useNavigate();
  const env = getEnvInfo();

  const [loading, setLoading] = useState(false);
  const [merchant, setMerchant] = useState<any | null>(null);
  const [sub, setSub] = useState<any | null>(null);
  const [codes, setCodes] = useState<any[]>([]);
  const [addonsQuota, setAddonsQuota] = useState<number>(0);
  const [branches, setBranches] = useState<any[]>([]);
  const [customerCount, setCustomerCount] = useState(0);

  // Controls
  const [proDays, setProDays] = useState('30');
  const [proStatus, setProStatus] = useState<'active' | 'trialing'>('active');
  const [savingPro, setSavingPro] = useState(false);

  const [quotaAdd, setQuotaAdd] = useState('500');
  const [quotaRemark, setQuotaRemark] = useState('');
  const [savingQuota, setSavingQuota] = useState(false);

  const [bookingCapInput, setBookingCapInput] = useState('');
  const [savingCap, setSavingCap] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!merchantId) return;
    setLoading(true);
    try {
      const [m, subRes, codesRes, addonsRes, branchesRes, cardsRes] = await Promise.all([
        pb.collection('merchants').getOne(merchantId, { expand: 'owner', requestKey: null }),
        pb
          .collection('subscriptions')
          .getList(1, 1, {
            filter: pb.filter('merchant = {:id}', { id: merchantId }),
            sort: '-updated',
            requestKey: null,
          })
          .catch(() => ({ items: [] })),
        pb
          .collection('activation_codes')
          .getFullList({
            filter: pb.filter('redeemed_by = {:id} && is_redeemed = true', { id: merchantId }),
            sort: '-created',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('merchant_addons')
          .getFullList({
            filter: pb.filter('merchant = {:id} && type = "customer_quota" && status = "active"', {
              id: merchantId,
            }),
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('branches')
          .getFullList({
            filter: pb.filter('merchant = {:id}', { id: merchantId }),
            sort: 'created',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('loyalty_cards')
          .getList(1, 1, {
            filter: pb.filter('merchant = {:id}', { id: merchantId }),
            requestKey: null,
          })
          .catch(() => ({ totalItems: 0 })),
      ]);

      setMerchant(m);
      setSub(subRes.items[0] || null);
      setCodes(codesRes);
      setAddonsQuota(
        (addonsRes as any[]).reduce((s, a) => s + Math.max(0, Number(a.quantity || 0)), 0)
      );
      setBranches(branchesRes);
      setCustomerCount(cardsRes.totalItems || 0);
      const override = m?.metadata?.booking_cap_override;
      setBookingCapInput(override != null && override !== '' ? String(override) : '');
    } catch (err: any) {
      toast.error('Failed to load merchant', err?.message);
    } finally {
      setLoading(false);
    }
  }, [merchantId, toast]);

  useEffect(() => {
    if (merchantId) loadDetail();
  }, [merchantId, loadDetail]);

  useEffect(() => {
    if (!merchantId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [merchantId, onClose]);

  if (!merchantId) return null;

  const periodNotExpired =
    !sub?.current_period_end || dayjs(sub.current_period_end).isAfter(dayjs());
  const isPro =
    (sub?.plan === 'pro' || sub?.plan === 'business' || sub?.plan === 'enterprise') &&
    (sub?.status === 'active' || sub?.status === 'trialing') &&
    periodNotExpired;

  const totalStandQuota = codes.reduce((sum, c) => sum + (Number(c.quota) > 0 ? Number(c.quota) : 500), 0);
  const quotaLimit = (totalStandQuota || 500) + addonsQuota;
  const pct = isPro ? 100 : Math.min(100, Math.round((customerCount / quotaLimit) * 100));

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${label}`);
    } catch {
      toast.error('Copy failed');
    }
  };

  const handleGrantPro = async () => {
    if (!merchant) return;
    const days = Math.max(1, Number(proDays) || 30);
    const expiryStr = dayjs().add(days, 'day').toISOString().replace('T', ' ').slice(0, 19);
    setSavingPro(true);
    try {
      const payload = {
        merchant: merchant.id,
        plan: 'pro',
        status: proStatus,
        grant_source: 'admin_comp',
        current_period_end: expiryStr,
        chipin_payment_id: `COMP_ADMIN_${proStatus.toUpperCase()}_${Date.now()}`,
      };
      if (sub?.id) {
        await pb.collection('subscriptions').update(sub.id, payload, { requestKey: null });
      } else {
        await pb.collection('subscriptions').create(payload, { requestKey: null });
      }
      await writeAdminAudit({
        action: 'merchant_grant_pro',
        targetType: 'merchants',
        targetId: merchant.id,
        summary: `Set ${merchant.name} to PRO (${proStatus}) for ${days} days`,
        details: { days, status: proStatus, current_period_end: expiryStr },
      });
      toast.success(`PRO (${proStatus}) active for ${days} days`);
      await loadDetail();
      onUpdated();
    } catch (err: any) {
      toast.error('Failed to update subscription', err?.message);
    } finally {
      setSavingPro(false);
    }
  };

  const handleRevertStandBundle = async () => {
    if (!merchant || !sub?.id) return;
    setSavingPro(true);
    try {
      await pb.collection('subscriptions').update(
        sub.id,
        {
          plan: 'stand_bundle',
          status: 'active',
        },
        { requestKey: null }
      );
      await writeAdminAudit({
        action: 'merchant_revert_stand_bundle',
        targetType: 'merchants',
        targetId: merchant.id,
        summary: `Reverted ${merchant.name} from ${sub.plan} to stand_bundle`,
      });
      toast.success('Reverted to Stand Bundle');
      await loadDetail();
      onUpdated();
    } catch (err: any) {
      toast.error('Failed to revert plan', err?.message);
    } finally {
      setSavingPro(false);
    }
  };

  const handleTopUpQuota = async () => {
    if (!merchant) return;
    const amount = Math.max(1, Math.round(Number(quotaAdd) || 500));
    setSavingQuota(true);
    try {
      const suffix = Math.random().toString(36).slice(2, 10).toUpperCase();
      await pb.collection('activation_codes').create(
        {
          code: `TOPUP-${suffix}`,
          plan: 'stand_bundle',
          quota: amount,
          is_redeemed: true,
          redeemed_by: merchant.id,
          redeemed_at: dayjs().toISOString().replace('T', ' ').slice(0, 19),
          channel: 'manual',
          remark: quotaRemark.trim() || `Admin top-up +${amount}`,
        },
        { requestKey: null }
      );
      await writeAdminAudit({
        action: 'merchant_quota_topup',
        targetType: 'merchants',
        targetId: merchant.id,
        summary: `Added +${amount.toLocaleString()} customer quota to ${merchant.name}`,
        details: { added: amount, remark: quotaRemark.trim() },
      });
      toast.success(`Added +${amount.toLocaleString()} customer quota`);
      setQuotaRemark('');
      await loadDetail();
      onUpdated();
    } catch (err: any) {
      toast.error('Quota top-up failed', err?.message);
    } finally {
      setSavingQuota(false);
    }
  };

  const handleSaveBookingCap = async () => {
    if (!merchant) return;
    setSavingCap(true);
    try {
      const nextMeta = { ...(merchant.metadata || {}) };
      const trimmed = bookingCapInput.trim();
      if (!trimmed) {
        delete nextMeta.booking_cap_override;
      } else {
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed < 0) {
          toast.error('Enter a valid non-negative number (or leave blank for default 50)');
          setSavingCap(false);
          return;
        }
        nextMeta.booking_cap_override = Math.round(parsed);
      }
      await pb.collection('merchants').update(merchant.id, { metadata: nextMeta }, { requestKey: null });
      await writeAdminAudit({
        action: 'merchant_booking_cap_override',
        targetType: 'merchants',
        targetId: merchant.id,
        summary: `Updated booking cap override for ${merchant.name} to ${trimmed || 'default (50)'}`,
        details: { booking_cap_override: nextMeta.booking_cap_override ?? null },
      });
      toast.success('Booking cap updated');
      await loadDetail();
      onUpdated();
    } catch (err: any) {
      toast.error('Failed to save booking cap', err?.message);
    } finally {
      setSavingCap(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-ink/40 backdrop-blur-[2px] flex justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Merchant detail drawer"
        className="w-full max-w-2xl bg-paper h-full shadow-drawer flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-ink truncate">
              {merchant?.name || 'Loading merchant…'}
            </h2>
            <p className="text-xs text-ink-muted font-mono truncate mt-0.5">{merchantId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-ink-muted hover:text-ink hover:bg-subtle"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading || !merchant ? (
            <div className="py-20 flex items-center justify-center text-ink-muted text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading store details…
            </div>
          ) : (
            <>
              {/* Profile & Quick Links */}
              <div className="rounded-2xl bg-canvas border border-hairline p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-ink-muted">Owner</p>
                    <p className="text-sm font-semibold text-ink">
                      {merchant.expand?.owner?.name || 'Store Owner'}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs font-mono text-ink-secondary">
                        {merchant.expand?.owner?.phone || 'No phone'}
                      </span>
                      {merchant.expand?.owner?.phone && (
                        <button
                          type="button"
                          onClick={() => handleCopy(merchant.expand.owner.phone, 'phone')}
                          className="text-ink-muted hover:text-ink"
                          title="Copy phone"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border ${
                        isPro
                          ? 'bg-risev-soft text-risev-ink border-risev/50'
                          : 'bg-paper text-ink-secondary border-hairline'
                      }`}
                    >
                      {isPro && <Crown className="w-3 h-3" />}
                      {isPro
                        ? `PRO (${sub?.status === 'trialing' ? 'Trial' : 'Active'})`
                        : 'Stand Bundle'}
                    </span>
                    <p className="text-[11px] text-ink-muted mt-1">
                      Joined {formatDate(merchant.created)} · {branches.length || 1} branch
                      {branches.length === 1 ? '' : 'es'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-hairline flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(`${env.webBaseUrl}/nfc?m=${merchant.id}`, 'NFC link')}
                    className="btn-secondary text-xs py-1.5"
                  >
                    <Copy className="w-3 h-3" /> Copy NFC Link
                  </button>
                  {merchant.pwa_slug && (
                    <a
                      href={`${env.webBaseUrl}/b/${merchant.pwa_slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary text-xs py-1.5"
                    >
                      <ExternalLink className="w-3 h-3" /> Booking Page (/b/{merchant.pwa_slug})
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/support?resetMerchant=${encodeURIComponent(merchant.id)}`);
                    }}
                    className="btn-secondary text-xs py-1.5 text-rose-700 hover:bg-rose-50"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset Test Data
                  </button>
                </div>
              </div>

              {/* Customer Quota Card */}
              <div className="editorial-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-ink-secondary" />
                    <h3 className="text-sm font-bold text-ink">Customer Quota</h3>
                  </div>
                  <span className="text-sm font-bold text-ink num">
                    {customerCount.toLocaleString()} / {isPro ? 'Unlimited' : quotaLimit.toLocaleString()}
                  </span>
                </div>

                {!isPro && (
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-subtle overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 90 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-500' : 'bg-ink'
                        }`}
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-ink-muted num">
                      {pct}% used · {Math.max(0, quotaLimit - customerCount).toLocaleString()} slots left
                    </p>
                  </div>
                )}

                <div className="pt-3 border-t border-hairline grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <select
                    value={quotaAdd}
                    onChange={(e) => setQuotaAdd(e.target.value)}
                    className="editorial-select sm:col-span-4 py-2 text-xs"
                  >
                    <option value="500">+500 slots</option>
                    <option value="1000">+1,000 slots</option>
                    <option value="3000">+3,000 slots</option>
                    <option value="5000">+5,000 slots</option>
                  </select>
                  <input
                    type="text"
                    value={quotaRemark}
                    onChange={(e) => setQuotaRemark(e.target.value)}
                    placeholder="Reason (e.g. Paid bank transfer)"
                    className="editorial-input sm:col-span-5 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleTopUpQuota}
                    disabled={savingQuota}
                    className="btn-dark sm:col-span-3 py-2 text-xs"
                  >
                    {savingQuota ? 'Adding…' : 'Top Up'}
                  </button>
                </div>
              </div>

              {/* Subscription & PRO Controls */}
              <div className="editorial-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Crown className="w-4 h-4 text-risev-ink" />
                    <h3 className="text-sm font-bold text-ink">PRO Plan Override</h3>
                  </div>
                  {sub?.current_period_end && isPro && (
                    <span className="text-xs text-ink-muted num">
                      Ends {formatDate(sub.current_period_end)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <select
                    value={proStatus}
                    onChange={(e) => setProStatus(e.target.value as 'active' | 'trialing')}
                    className="editorial-select sm:col-span-4 py-2 text-xs"
                  >
                    <option value="active">Active PRO</option>
                    <option value="trialing">Free Trial</option>
                  </select>
                  <select
                    value={proDays}
                    onChange={(e) => setProDays(e.target.value)}
                    className="editorial-select sm:col-span-4 py-2 text-xs"
                  >
                    <option value="7">7 days</option>
                    <option value="14">14 days</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">1 year (365d)</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleGrantPro}
                    disabled={savingPro}
                    className="btn-primary sm:col-span-4 py-2 text-xs"
                  >
                    {savingPro ? 'Saving…' : 'Grant / Extend PRO'}
                  </button>
                </div>

                {isPro && (
                  <button
                    type="button"
                    onClick={handleRevertStandBundle}
                    disabled={savingPro}
                    className="text-xs text-rose-700 hover:underline font-medium"
                  >
                    Revert merchant back to Stand Bundle
                  </button>
                )}
              </div>

              {/* Monthly Booking Cap Override */}
              <div className="editorial-card p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-ink-secondary" />
                  <h3 className="text-sm font-bold text-ink">Monthly Online Booking Cap Override</h3>
                </div>
                <p className="text-xs text-ink-muted">
                  Default non-PRO limit is 50 bookings/month. Leave blank for default, or enter a custom
                  override stored in <code className="font-mono">metadata.booking_cap_override</code>.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    value={bookingCapInput}
                    onChange={(e) => setBookingCapInput(e.target.value)}
                    placeholder="Default (50)"
                    className="editorial-input py-2 text-xs num max-w-[180px]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveBookingCap}
                    disabled={savingCap}
                    className="btn-secondary py-2 text-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{savingCap ? 'Saving…' : 'Save Cap'}</span>
                  </button>
                </div>
              </div>

              {/* Linked Stands */}
              <div className="editorial-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-ink-secondary" />
                    <h3 className="text-sm font-bold text-ink">Linked Stands &amp; Top-ups ({codes.length})</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate('/stands?tab=replace');
                    }}
                    className="text-xs font-semibold text-ink-secondary hover:text-ink"
                  >
                    Swap broken stand →
                  </button>
                </div>

                {codes.length === 0 ? (
                  <p className="text-xs text-ink-muted">No redeemed activation codes found.</p>
                ) : (
                  <div className="divide-y divide-hairline">
                    {codes.map((c) => (
                      <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-ink">{c.code}</span>
                          {c.remark && <p className="text-ink-muted truncate mt-0.5">{c.remark}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-semibold text-ink num">
                            +{(Number(c.quota) || 500).toLocaleString()} quota
                          </span>
                          <p className="text-[11px] text-ink-muted">{formatDate(c.redeemed_at || c.created)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
