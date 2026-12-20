import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Truck,
  Package,
  CheckCircle2,
  Copy,
  MessageCircle,
  RefreshCw,
  Loader2,
  Search,
  MapPin,
  Send,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { formatDate } from '../lib/format';
import { ADMIN_SETTINGS_EVENT } from '../lib/adminSettings';
import { useToast } from '../context/ToastContext';

export interface StandShipmentRow {
  id: string;
  merchant: string;
  merchant_name: string;
  merchant_slug: string;
  owner_email: string;
  owner_phone: string;
  order_ref: string;
  source: 'pro_checkout' | 'extra_branch_addon' | string;
  payment_ref: string;
  quantity: number;
  shipping_region: 'west_my' | 'east_my' | string;
  shipping_fee: number;
  recipient_name: string;
  recipient_phone: string;
  address: string;
  postcode: string;
  delivery_note: string;
  status: 'pending_shipment' | 'shipped' | 'delivered' | 'cancelled' | string;
  courier: string;
  tracking_number: string;
  shipped_at: string;
  delivered_at: string;
  alert_sent_at: string;
  created: string;
}

const COURIER_PRESETS = ['J&T Express', 'Shopee Express', 'PosLaju', 'Ninja Van', 'DHL eCommerce', 'Flash Express'];

function toWhatsAppUrl(phone: string, text: string): string {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  const intl = digits.startsWith('0') ? `60${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

interface StandShipmentsTabProps {
  onCountsChange?: (pendingCount: number) => void;
  refreshKey?: number;
}

export const StandShipmentsTab: React.FC<StandShipmentsTabProps> = ({ onCountsChange, refreshKey = 0 }) => {
  const toast = useToast();
  const [items, setItems] = useState<StandShipmentRow[]>([]);
  const [counts, setCounts] = useState({ pending_shipment: 0, shipped: 0, delivered: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_shipment' | 'shipped' | 'delivered'>('pending_shipment');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { courier: string; tracking_number: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await pb.send<{
        ok: boolean;
        counts?: { pending_shipment: number; shipped: number; delivered: number; total: number };
        items?: StandShipmentRow[];
      }>('/api/risev/admin/stand-shipments', { method: 'GET', requestKey: null });
      const list = Array.isArray(res?.items) ? res.items : [];
      const nextCounts = res?.counts || {
        pending_shipment: list.filter((x) => x.status === 'pending_shipment').length,
        shipped: list.filter((x) => x.status === 'shipped').length,
        delivered: list.filter((x) => x.status === 'delivered').length,
        total: list.length,
      };
      setItems(list);
      setCounts(nextCounts);
      onCountsChange?.(nextCounts.pending_shipment);
      setDrafts((prev) => {
        const merged = { ...prev };
        for (const row of list) {
          if (!merged[row.id]) {
            merged[row.id] = {
              courier: row.courier || 'J&T Express',
              tracking_number: row.tracking_number || '',
            };
          }
        }
        return merged;
      });
    } catch (err: any) {
      toast.error('Could not load stand shipments', err?.data?.message || err?.message);
    } finally {
      setLoading(false);
    }
  }, [onCountsChange, toast]);

  useEffect(() => {
    void loadShipments();
  }, [loadShipments, refreshKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.merchant_name.toLowerCase().includes(q) ||
        row.recipient_name.toLowerCase().includes(q) ||
        row.recipient_phone.toLowerCase().includes(q) ||
        row.order_ref.toLowerCase().includes(q) ||
        row.tracking_number.toLowerCase().includes(q) ||
        row.address.toLowerCase().includes(q)
      );
    });
  }, [items, statusFilter, search]);

  const handleCopyAddress = async (row: StandShipmentRow) => {
    const lines = [
      `${row.recipient_name} (${row.recipient_phone})`,
      `${row.address}${row.postcode ? `, ${row.postcode}` : ''}`,
      row.delivery_note ? `Note: ${row.delivery_note}` : '',
      `Items: ${row.quantity}x Risev NFC Stand (${row.order_ref})`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success('Shipping address copied');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleUpdateStatus = async (
    row: StandShipmentRow,
    nextStatus: 'shipped' | 'delivered' | 'pending_shipment'
  ) => {
    const draft = drafts[row.id] || { courier: row.courier || 'J&T Express', tracking_number: row.tracking_number || '' };
    const courier = draft.courier.trim();
    const tracking = draft.tracking_number.trim();
    if (nextStatus === 'shipped' && (!courier || !tracking)) {
      toast.error('Courier and tracking number required', 'Enter both courier and tracking number before marking as shipped.');
      return;
    }
    setSavingId(row.id);
    try {
      const payload: Record<string, string> = {
        id: row.id,
        status: nextStatus,
      };
      if (nextStatus !== 'delivered') {
        payload.courier = courier;
        payload.tracking_number = tracking;
      }
      await pb.send('/api/risev/admin/stand-shipments/update', {
        method: 'POST',
        body: payload,
        requestKey: null,
      });
      toast.success(
        nextStatus === 'shipped'
          ? row.status === 'shipped'
            ? 'Tracking details updated'
            : 'Marked shipped & notified merchant'
          : nextStatus === 'delivered'
            ? 'Marked as delivered'
            : 'Moved back to pending'
      );
      await loadShipments();
      window.dispatchEvent(new Event(ADMIN_SETTINGS_EVENT));
    } catch (err: any) {
      toast.error('Update failed', err?.data?.message || err?.message);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 3 Compact KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          aria-pressed={statusFilter === 'pending_shipment'}
          onClick={() => setStatusFilter('pending_shipment')}
          className={`text-left bento-kpi-gold p-5 flex items-center gap-4 transition-all ${
            statusFilter === 'pending_shipment' ? 'ring-2 ring-ink' : ''
          }`}
        >
          <div className="w-11 h-11 rounded-2xl bg-risev text-ink flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-ink-secondary">Pending Shipment</p>
            <p className="font-display text-2xl font-extrabold text-ink num mt-0.5">{counts.pending_shipment}</p>
          </div>
        </button>

        <button
          type="button"
          aria-pressed={statusFilter === 'shipped'}
          onClick={() => setStatusFilter('shipped')}
          className={`text-left bento-kpi-white p-5 flex items-center gap-4 transition-all ${
            statusFilter === 'shipped' ? 'ring-2 ring-ink' : ''
          }`}
        >
          <div className="w-11 h-11 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-ink-secondary">Shipped</p>
            <p className="font-display text-2xl font-extrabold text-ink num mt-0.5">{counts.shipped}</p>
          </div>
        </button>

        <button
          type="button"
          aria-pressed={statusFilter === 'delivered'}
          onClick={() => setStatusFilter('delivered')}
          className={`text-left bento-kpi-mint p-5 flex items-center gap-4 transition-all ${
            statusFilter === 'delivered' ? 'ring-2 ring-ink' : ''
          }`}
        >
          <div className="w-11 h-11 rounded-2xl bg-emerald-100/90 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-ink-secondary">Delivered</p>
            <p className="font-display text-2xl font-extrabold text-emerald-700 num mt-0.5">{counts.delivered}</p>
          </div>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-paper border border-black/[0.06] self-start">
          {(
            [
              { id: 'pending_shipment', label: `Pending (${counts.pending_shipment})` },
              { id: 'shipped', label: `Shipped (${counts.shipped})` },
              { id: 'delivered', label: `Delivered (${counts.delivered})` },
              { id: 'all', label: `All (${counts.total})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={statusFilter === f.id}
              onClick={() => setStatusFilter(f.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                statusFilter === f.id ? 'bg-[#1C1D22] text-white' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search stand shipments"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search store, recipient, ref, tracking…"
              className="editorial-input pl-8 py-2 text-xs w-full"
            />
          </div>
          <button
            type="button"
            aria-label="Refresh stand shipments"
            title="Refresh"
            onClick={() => void loadShipments()}
            disabled={loading}
            className="btn-secondary text-xs py-2 px-3"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Shipments Queue */}
      {loading && items.length === 0 ? (
        <div className="editorial-card p-10 flex items-center justify-center gap-2 text-sm text-ink-secondary">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading stand shipments…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="editorial-card p-10 text-center space-y-2">
          <Package className="w-8 h-8 text-ink-muted mx-auto" />
          <p className="text-sm font-semibold text-ink">No stand shipments in this view</p>
          <p className="text-xs text-ink-secondary">
            Paid extra-branch orders appear here automatically as soon as Chip-In confirms payment.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => {
            const draft = drafts[row.id] || {
              courier: row.courier || 'J&T Express',
              tracking_number: row.tracking_number || '',
            };
            const isSaving = savingId === row.id;
            const waMsg =
              row.status === 'shipped' && row.tracking_number
                ? `Hi ${row.recipient_name || row.merchant_name}, ${row.quantity}x Risev NFC Stand anda telah dipos melalui ${row.courier} (Tracking: ${row.tracking_number}). Terima kasih!`
                : `Hi ${row.recipient_name || row.merchant_name}, kami dah terima pesanan ${row.quantity}x Risev NFC Stand (${row.order_ref}) dan sedang uruskan penghantaran ke alamat anda.`;
            const waUrl = toWhatsAppUrl(row.recipient_phone || row.owner_phone, waMsg);

            return (
              <div key={row.id} className="editorial-card p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-extrabold text-base text-ink">
                        {row.merchant_name || row.recipient_name}
                      </span>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#1C1D22] text-[#FFC700]">
                        {row.quantity}× Free NFC Stand
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-subtle text-ink">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            row.status === 'delivered'
                              ? 'bg-emerald-500'
                              : row.status === 'shipped'
                                ? 'bg-blue-500'
                                : row.status === 'cancelled'
                                  ? 'bg-ink-muted'
                                  : 'bg-amber-500'
                          }`}
                        />
                        {row.status === 'pending_shipment'
                          ? 'Pending Shipment'
                          : row.status === 'shipped'
                            ? 'Shipped'
                            : row.status === 'delivered'
                              ? 'Delivered'
                              : row.status}
                      </span>
                    </div>
                    <p className="text-xs text-ink-secondary font-mono">
                      {row.order_ref} · Postage RM{Number(row.shipping_fee || 0).toFixed(2)} (
                      {row.shipping_region === 'east_my' ? 'Sabah & Sarawak' : 'Semenanjung'}) · {formatDate(row.created)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyAddress(row)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Address</span>
                    </button>
                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    ) : null}
                  </div>
                </div>

                {/* Shipping Details */}
                <div className="rounded-xl bg-subtle/70 border border-black/[0.045] p-3.5 text-xs space-y-1">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-ink-secondary shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-ink">
                        {row.recipient_name} · {row.recipient_phone}
                      </p>
                      <p className="text-ink-secondary">
                        {row.address}
                        {row.postcode ? `, ${row.postcode}` : ''}
                      </p>
                      {row.delivery_note ? (
                        <p className="text-ink-secondary italic">Note: {row.delivery_note}</p>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Fulfillment Action Bar */}
                {row.status === 'pending_shipment' || row.status === 'shipped' ? (
                  <div className="flex flex-col lg:flex-row lg:items-end gap-3 pt-1">
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor={`courier-${row.id}`}
                          className="block text-[11px] font-semibold text-ink-secondary mb-1"
                        >
                          Courier
                        </label>
                        <input
                          id={`courier-${row.id}`}
                          type="text"
                          list={`couriers-${row.id}`}
                          value={draft.courier}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [row.id]: { ...draft, courier: e.target.value },
                            }))
                          }
                          placeholder="e.g. J&T Express"
                          className="editorial-input text-xs py-2 w-full"
                        />
                        <datalist id={`couriers-${row.id}`}>
                          {COURIER_PRESETS.map((c) => (
                            <option key={c} value={c} />
                          ))}
                        </datalist>
                      </div>
                      <div>
                        <label
                          htmlFor={`tracking-${row.id}`}
                          className="block text-[11px] font-semibold text-ink-secondary mb-1"
                        >
                          Tracking Number
                        </label>
                        <input
                          id={`tracking-${row.id}`}
                          type="text"
                          value={draft.tracking_number}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [row.id]: { ...draft, tracking_number: e.target.value },
                            }))
                          }
                          placeholder="Paste tracking no."
                          className="editorial-input font-mono text-xs py-2 w-full"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {row.status === 'pending_shipment' ? (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleUpdateStatus(row, 'shipped')}
                          className="btn-primary text-xs py-2 px-4"
                        >
                          {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          <span>Mark Shipped &amp; Notify</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleUpdateStatus(row, 'shipped')}
                            className="btn-secondary text-xs py-2 px-3"
                          >
                            Update Tracking
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleUpdateStatus(row, 'delivered')}
                            className="btn-primary text-xs py-2 px-4"
                          >
                            {isSaving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>Mark Delivered</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-ink-secondary flex flex-wrap items-center gap-3">
                    {row.courier ? (
                      <span>
                        Courier: <strong className="text-ink">{row.courier}</strong>
                      </span>
                    ) : null}
                    {row.tracking_number ? (
                      <span>
                        Tracking: <strong className="font-mono text-ink">{row.tracking_number}</strong>
                      </span>
                    ) : null}
                    {row.delivered_at ? <span>Delivered {formatDate(row.delivered_at)}</span> : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
