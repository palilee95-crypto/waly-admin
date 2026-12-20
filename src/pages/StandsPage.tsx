import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  QrCode,
  Plus,
  Repeat,
  Download,
  Copy,
  Trash2,
  Search,
  RefreshCw,
  Check,
  X,
  Edit3,
  Loader2,
  RotateCcw,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Package,
  CheckSquare,
  ArrowUpRight,
  Truck,
} from 'lucide-react';
import { StandShipmentsTab } from '../components/StandShipmentsTab';
import { pb } from '../lib/pocketbase';
import { generateActivationQrSheetPdf } from '../lib/activationQrSheetPdf';
import { isDemoRecord, supportsIsDemoFilter } from '../lib/demoFilter';
import { downloadBlob, formatDate, getEnvInfo, writeAdminAudit } from '../lib/format';
import { useToast } from '../context/ToastContext';

type StandsTab = 'codes' | 'shipments' | 'replace' | 'demo';

const CHARSET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function randomBlock(len = 4): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CHARSET.charAt(Math.floor(Math.random() * CHARSET.length));
  }
  return out;
}
function generateCodeString(prefix = 'RSV'): string {
  const clean = (prefix || 'RSV').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'RSV';
  return `${clean}-${randomBlock(4)}-${randomBlock(4)}`;
}

function parseDemoRemark(remark: string): { standNum: string; standOrder: number; persona: string } {
  const m = /#(\d{1,3})(?:\s+(cafe|barber|salon))?/i.exec(remark || '');
  if (!m || !m[1]) return { standNum: '—', standOrder: 9999, persona: '' };
  const n = parseInt(m[1], 10);
  return {
    standNum: `#${String(n).padStart(3, '0')}`,
    standOrder: Number.isFinite(n) ? n : 9999,
    persona: (m[2] || '').toLowerCase(),
  };
}

export const StandsPage: React.FC = () => {
  const toast = useToast();
  const env = getEnvInfo();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<StandsTab>('codes');
  const [pendingShipmentsCount, setPendingShipmentsCount] = useState(0);
  const [codes, setCodes] = useState<any[]>([]);
  const [demoMerchants, setDemoMerchants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Codes tab filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'redeemed'>('all');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(120);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [buildingPdf, setBuildingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  const [revoking, setRevoking] = useState(false);

  // Inline remark edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [savingRemark, setSavingRemark] = useState(false);

  // Batch generator modal
  const [genOpen, setGenOpen] = useState(false);
  const [genPrefix, setGenPrefix] = useState('RSV');
  const [genQty, setGenQty] = useState('48');
  const [genQuota, setGenQuota] = useState('500');
  const [genChannel, setGenChannel] = useState('tiktok_shop');
  const [genRemark, setGenRemark] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastBatch, setLastBatch] = useState<{ codes: string[]; quota: number } | null>(null);

  // Replacement stand swap state
  const [oldCodeInput, setOldCodeInput] = useState('');
  const [newCodeInput, setNewCodeInput] = useState('');
  const [keepOldActive, setKeepOldActive] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [swapResult, setSwapResult] = useState<any | null>(null);

  // Demo reset state
  const [resettingDemoId, setResettingDemoId] = useState<string | null>(null);
  const [shipmentsRefreshKey, setShipmentsRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const hasDemoCol = await supportsIsDemoFilter();
      const [allCodes, dMerchants, shipRes] = await Promise.all([
        pb
          .collection('activation_codes')
          .getFullList({
            sort: '-created',
            expand: 'redeemed_by',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('merchants')
          .getFullList({
            filter: hasDemoCol ? 'is_demo = true' : '',
            sort: 'created',
            requestKey: null,
          })
          .then((list) => list.filter(isDemoRecord))
          .catch(() => []),
        pb
          .send<{ counts?: { pending_shipment?: number } }>('/api/risev/admin/stand-shipments', {
            method: 'GET',
            requestKey: null,
          })
          .catch(() => null),
      ]);
      setCodes(allCodes);
      setDemoMerchants(dMerchants);
      if (shipRes?.counts && typeof shipRes.counts.pending_shipment === 'number') {
        setPendingShipmentsCount(shipRes.counts.pending_shipment);
      }
    } catch (err: any) {
      toast.error('Failed to load stand codes', err?.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const t = searchParams.get('tab');
    const action = searchParams.get('action');
    const q = searchParams.get('search');
    let dirty = false;
    const next = new URLSearchParams(searchParams);

    if (t === 'replace' || t === 'demo' || t === 'codes' || t === 'shipments') {
      setTab(t);
      next.delete('tab');
      dirty = true;
    }
    if (action === 'generate') {
      setTab('codes');
      setLastBatch(null);
      setGenOpen(true);
      next.delete('action');
      dirty = true;
    }
    if (q) {
      setSearch(q);
      next.delete('search');
      dirty = true;
    }
    if (dirty) setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const regularCodes = useMemo(
    () => codes.filter((c) => !String(c.code || '').startsWith('RSVD-') && c.plan !== 'affiliate_demo'),
    [codes]
  );

  const availableCodes = useMemo(() => regularCodes.filter((c) => !c.is_redeemed), [regularCodes]);
  const redeemedCodes = useMemo(
    () => regularCodes.filter((c) => c.is_redeemed && c.redeemed_by),
    [regularCodes]
  );

  const filteredCodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return regularCodes.filter((c) => {
      if (statusFilter === 'available' && c.is_redeemed) return false;
      if (statusFilter === 'redeemed' && !c.is_redeemed) return false;
      if (!q) return true;
      return (
        String(c.code || '').toLowerCase().includes(q) ||
        String(c.remark || '').toLowerCase().includes(q) ||
        String(c.expand?.redeemed_by?.name || '').toLowerCase().includes(q) ||
        String(c.redeemed_by || '').toLowerCase().includes(q)
      );
    });
  }, [regularCodes, statusFilter, search]);

  useEffect(() => {
    setVisibleCount(120);
  }, [statusFilter, search]);

  useEffect(() => {
    if (!genOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !generating) setGenOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [genOpen, generating]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${label}`);
    } catch {
      toast.error('Copy failed');
    }
  };

  const handleDownloadQrSheet = async (codeStrings: string[], quota: number) => {
    if (!codeStrings.length) {
      toast.info('Select at least one activation code first');
      return;
    }
    setBuildingPdf(true);
    setPdfProgress({ done: 0, total: codeStrings.length });
    try {
      const bytes = await generateActivationQrSheetPdf({
        codes: codeStrings,
        quota,
        onProgress: (done, total) => setPdfProgress({ done, total }),
      });
      const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
      const fname = `Risev_29mm_QR_Sheet_${codeStrings.length}codes_${dayjs().format('YYYYMMDD')}.pdf`;
      downloadBlob(blob, fname);
      toast.success(`Downloaded 29mm QR PDF (${codeStrings.length} stickers)`);
    } catch (err: any) {
      toast.error('Failed to build QR PDF', err?.message);
    } finally {
      setBuildingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleGenerateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.min(528, Math.max(1, Number(genQty) || 1));
    const quota = Math.max(100, Number(genQuota) || 500);
    setGenerating(true);
    setGenProgress({ done: 0, total: qty });
    const createdCodes: string[] = [];
    const uniqueSet = new Set<string>();
    const planned: string[] = [];
    while (planned.length < qty) {
      const candidate = generateCodeString(genPrefix);
      if (!uniqueSet.has(candidate)) {
        uniqueSet.add(candidate);
        planned.push(candidate);
      }
    }
    const failedErrors: string[] = [];
    try {
      const concurrency = 10;
      for (let i = 0; i < planned.length; i += concurrency) {
        const chunk = planned.slice(i, i + concurrency);
        const results = await Promise.allSettled(
          chunk.map(async (codeStr) => {
            await pb.collection('activation_codes').create(
              {
                code: codeStr,
                plan: 'stand_bundle',
                quota,
                is_redeemed: false,
                channel: genChannel,
                remark: genRemark.trim(),
              },
              { requestKey: null }
            );
            return codeStr;
          })
        );
        for (const r of results) {
          if (r.status === 'fulfilled') {
            createdCodes.push(r.value);
          } else {
            failedErrors.push(r.reason?.message || 'Create failed');
          }
        }
        setGenProgress({ done: Math.min(planned.length, i + chunk.length), total: qty });
      }

      if (createdCodes.length > 0) {
        await writeAdminAudit({
          action: 'stands_generate_batch',
          targetType: 'activation_codes',
          summary: `Generated ${createdCodes.length}/${qty} activation codes (${quota} quota, ${genChannel})`,
          details: {
            count: createdCodes.length,
            requested: qty,
            failed: failedErrors.length,
            quota,
            channel: genChannel,
            prefix: genPrefix,
          },
        });
        setLastBatch({ codes: createdCodes, quota });
        await loadData();
      }

      if (failedErrors.length === 0) {
        toast.success(`Generated ${createdCodes.length} stand activation codes`);
      } else if (createdCodes.length > 0) {
        toast.warning(
          `Created ${createdCodes.length} of ${qty} codes (${failedErrors.length} failed)`,
          'Download the PDF for created codes below before retrying the remainder.'
        );
      } else {
        toast.error('Batch generation failed', failedErrors[0]);
      }
    } finally {
      setGenerating(false);
      setGenProgress(null);
    }
  };

  const handleBulkRevoke = async () => {
    const targets = regularCodes.filter((c) => selectedIds.has(c.id) && !c.is_redeemed);
    if (!targets.length) return;
    if (!window.confirm(`Permanently revoke ${targets.length} unredeemed activation code(s)?`)) return;
    setRevoking(true);
    let ok = 0;
    for (const item of targets) {
      try {
        await pb.collection('activation_codes').delete(item.id, { requestKey: null });
        ok += 1;
      } catch {
        // continue
      }
    }
    await writeAdminAudit({
      action: 'stands_bulk_revoke',
      targetType: 'activation_codes',
      summary: `Revoked ${ok} unredeemed activation codes`,
    });
    setSelectedIds(new Set());
    setRevoking(false);
    toast.success(`Revoked ${ok} code${ok === 1 ? '' : 's'}`);
    await loadData();
  };

  const handleSaveRemark = async (id: string) => {
    setSavingRemark(true);
    try {
      await pb.collection('activation_codes').update(id, { remark: remarkDraft.trim() }, { requestKey: null });
      setEditingId(null);
      toast.success('Remark updated');
      await loadData();
    } catch (err: any) {
      toast.error('Failed to save remark', err?.message);
    } finally {
      setSavingRemark(false);
    }
  };

  const selectedOldRecord = useMemo(
    () => redeemedCodes.find((c) => c.code.toUpperCase() === oldCodeInput.trim().toUpperCase()),
    [redeemedCodes, oldCodeInput]
  );
  const selectedNewRecord = useMemo(
    () => availableCodes.find((c) => c.code.toUpperCase() === newCodeInput.trim().toUpperCase()),
    [availableCodes, newCodeInput]
  );
  const canSplitQuota = Boolean(selectedOldRecord && Number(selectedOldRecord.quota || 500) > 500);
  const effectiveKeepOldActive = canSplitQuota && keepOldActive;

  const handleReplacementSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldCodeInput.trim() || !newCodeInput.trim()) {
      toast.error('Select both the broken stand code and the new replacement code');
      return;
    }
    setSwapping(true);
    setSwapResult(null);
    try {
      const res: any = await pb.send('/api/risev/admin/stands/replace', {
        method: 'POST',
        body: {
          old_code: oldCodeInput.trim().toUpperCase(),
          new_code: newCodeInput.trim().toUpperCase(),
          keep_old_active: effectiveKeepOldActive,
        },
        requestKey: null,
      });
      setSwapResult(res);
      toast.success(`Swapped stand for ${res.merchant_name}`, `${res.old_code} → ${res.new_code}`);
      setOldCodeInput('');
      setNewCodeInput('');
      setKeepOldActive(false);
      await loadData();
    } catch (err: any) {
      toast.error('Replacement swap failed', err?.response?.message || err?.message);
    } finally {
      setSwapping(false);
    }
  };

  const demoRows = useMemo(() => {
    const demoCodes = codes.filter(
      (c) => String(c.code || '').startsWith('RSVD-') || c.plan === 'affiliate_demo'
    );
    const byId = new Map<string, any>();
    demoMerchants.forEach((m) => byId.set(m.id, m));

    return demoCodes
      .map((c) => {
        const parsed = parseDemoRemark(c.remark || '');
        const linked = c.redeemed_by ? byId.get(c.redeemed_by) : null;
        const standDigits = String(linked?.metadata?.demo?.stand || parsed.standNum.replace('#', '') || '').padStart(
          3,
          '0'
        );
        const hasStand = /^\d{3}$/.test(standDigits);
        return {
          id: c.id,
          standNum: hasStand ? `#${standDigits}` : parsed.standNum,
          standOrder: hasStand ? parseInt(standDigits, 10) : parsed.standOrder,
          code: c.code,
          storeName: linked?.name || 'Unlinked Demo Code',
          persona: linked?.metadata?.demo?.persona || parsed.persona || 'cafe',
          posPhone: hasStand ? `011-9900 0${standDigits}` : '—',
          posPassword: hasStand ? `RisevDemo${standDigits}` : '—',
          merchantId: linked?.id || '',
        };
      })
      .sort((a, b) => a.standOrder - b.standOrder);
  }, [codes, demoMerchants]);

  const handleResetDemo = async (merchantId: string, label: string) => {
    setResettingDemoId(merchantId);
    try {
      await pb.send('/api/risev/demo/reset', {
        method: 'POST',
        body: { merchant_id: merchantId },
        requestKey: null,
      });
      toast.success(`Reset demo stand ${label}`);
      await loadData();
    } catch (err: any) {
      toast.error('Demo reset failed', err?.message);
    } finally {
      setResettingDemoId(null);
    }
  };

  const selectedRecords = regularCodes.filter((c) => selectedIds.has(c.id));
  const visibleCodes = useMemo(() => filteredCodes.slice(0, visibleCount), [filteredCodes, visibleCount]);
  const visibleAvailableCodes = useMemo(() => visibleCodes.filter((c) => !c.is_redeemed), [visibleCodes]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-ink">
            Stands &amp; QR Codes
          </h1>
          <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-paper/90 border border-black/[0.045] text-ink-secondary">
            29mm A4 Stickers · Up to 528/batch
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadData();
              setShipmentsRefreshKey((k) => k + 1);
            }}
            disabled={loading}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLastBatch(null);
              setGenOpen(true);
            }}
            className="btn-primary text-xs py-2 px-4"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>Generate Batch</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs Pill Bar */}
      <div className="inline-flex items-center gap-1 p-1 rounded-full bg-paper/90 border border-black/[0.045] shadow-card overflow-x-auto max-w-full">
        {(
          [
            { id: 'codes', label: `Activation Codes (${regularCodes.length})`, icon: QrCode },
            {
              id: 'shipments',
              label: pendingShipmentsCount > 0 ? `Stand Shipments (${pendingShipmentsCount})` : 'Stand Shipments',
              icon: Truck,
            },
            { id: 'replace', label: 'Replacement Swap', icon: Repeat },
            { id: 'demo', label: `Demo Stands (${demoRows.length})`, icon: Sparkles },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                active
                  ? 'bg-[#1C1D22] text-white shadow-sm'
                  : 'text-ink-secondary hover:bg-subtle hover:text-ink'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ACTIVATION CODES */}
      {tab === 'codes' && (
        <div className="space-y-5">
          {/* 4 Bento KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bento-kpi-gold p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0 relative z-10">
                <QrCode className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="min-w-0 relative z-10">
                <p className="text-xs font-medium text-ink-secondary">Total Codes</p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
                  {regularCodes.length.toLocaleString()}
                </p>
              </div>
              <ArrowUpRight className="w-4 h-4 text-amber-700/70 absolute top-4 right-4 z-10" />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-risev/35 blur-md"
              />
            </div>

            <div className="bento-kpi-mint p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0 relative z-10">
                <Package className="w-5 h-5" strokeWidth={2.2} />
              </div>
              <div className="min-w-0 relative z-10">
                <p className="text-xs font-medium text-ink-secondary">Available Stock</p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-emerald-600 num mt-0.5 leading-tight">
                  {availableCodes.length.toLocaleString()}
                </p>
              </div>
              <ArrowUpRight className="w-4 h-4 text-emerald-700/70 absolute top-4 right-4 z-10" />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-7 -right-6 w-28 h-20 rounded-full bg-emerald-300/25 blur-md"
              />
            </div>

            <div className="bento-kpi-white p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-muted">Redeemed</p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
                  {(regularCodes.length - availableCodes.length).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="bento-kpi-white p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-subtle text-ink flex items-center justify-center shrink-0">
                <CheckSquare className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-muted">Selected for PDF</p>
                <p className="font-display text-[22px] sm:text-2xl font-extrabold text-ink num mt-0.5 leading-tight">
                  {selectedIds.size}
                </p>
              </div>
            </div>
          </div>

          <section className="editorial-card overflow-hidden">
            {/* Toolbar */}
            <div className="px-5 py-4 border-b border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'available', 'redeemed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={statusFilter === st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-4 py-1.5 rounded-full text-xs font-semibold capitalize transition-all ${
                      statusFilter === st
                        ? 'bg-[#1C1D22] text-white shadow-sm'
                        : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    {st}
                  </button>
                ))}

                {selectedIds.size > 0 && (
                  <div className="flex items-center gap-2 ml-2 pl-2 border-l border-hairline">
                    <button
                      type="button"
                      disabled={buildingPdf}
                      onClick={() =>
                        handleDownloadQrSheet(
                          selectedRecords.map((r) => r.code),
                          Number(selectedRecords[0]?.quota) || 500
                        )
                      }
                      className="btn-primary text-xs py-1.5 px-3.5"
                    >
                      {buildingPdf ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>Print 29mm PDF ({selectedIds.size})</span>
                    </button>
                    <button
                      type="button"
                      disabled={revoking}
                      onClick={handleBulkRevoke}
                      className="btn-secondary text-xs py-1.5 px-3.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revoke</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search code, store, remark…"
                  className="pill-input pl-9 sm:w-64"
                />
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-canvas/80 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="w-10 px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label="Select visible available codes"
                        checked={
                          visibleAvailableCodes.length > 0 &&
                          visibleAvailableCodes.every((c) => selectedIds.has(c.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              visibleAvailableCodes.forEach((c) => next.add(c.id));
                              return next;
                            });
                          } else {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              visibleAvailableCodes.forEach((c) => next.delete(c.id));
                              return next;
                            });
                          }
                        }}
                        className="rounded accent-ink"
                      />
                    </th>
                    <th className="text-left px-4 py-3 font-semibold">Code</th>
                    <th className="text-left px-4 py-3 font-semibold">Status &amp; Store</th>
                    <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">Quota</th>
                    <th className="text-left px-4 py-3 font-semibold hidden lg:table-cell">Remark</th>
                    <th className="text-right px-5 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-14 text-center text-xs text-ink-muted">
                        Loading stand codes…
                      </td>
                    </tr>
                  ) : filteredCodes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-14 text-center text-xs text-ink-muted">
                        No activation codes match your filter.
                      </td>
                    </tr>
                  ) : (
                    visibleCodes.map((c) => {
                      const isChecked = selectedIds.has(c.id);
                      const isEditing = editingId === c.id;
                      return (
                        <tr key={c.id} className="hover:bg-canvas/60 transition-colors">
                          <td className="px-4 py-3 text-center">
                            {!c.is_redeemed && (
                              <input
                                type="checkbox"
                                aria-label={`Select code ${c.code}`}
                                checked={isChecked}
                                onChange={() => {
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(c.id)) next.delete(c.id);
                                    else next.add(c.id);
                                    return next;
                                  });
                                }}
                                className="rounded accent-ink"
                              />
                            )}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="font-mono font-semibold text-xs text-ink">{c.code}</span>
                            <span className="block text-[11px] text-ink-muted">
                              {c.channel || 'manual'} · {formatDate(c.created)}
                            </span>
                          </td>

                          <td className="px-4 py-3">
                            {c.is_redeemed ? (
                              <div>
                                <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full bg-subtle text-ink-secondary border border-hairline">
                                  Redeemed
                                </span>
                                <p className="text-xs font-medium text-ink mt-1 truncate max-w-[200px]">
                                  {c.expand?.redeemed_by?.name || (c.redeemed_by ? c.redeemed_by : 'Retired')}
                                </p>
                              </div>
                            ) : (
                              <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                                Available
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3 hidden md:table-cell text-xs font-semibold text-ink num">
                            {(Number(c.quota) || 500).toLocaleString()}
                          </td>

                          <td className="px-4 py-3 hidden lg:table-cell">
                            {isEditing ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={remarkDraft}
                                  onChange={(e) => setRemarkDraft(e.target.value)}
                                  className="editorial-input py-1 px-2 text-xs max-w-[200px]"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  disabled={savingRemark}
                                  onClick={() => handleSaveRemark(c.id)}
                                  aria-label={`Save remark for ${c.code}`}
                                  className="p-1 rounded bg-ink text-white"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  aria-label="Cancel remark edit"
                                  className="p-1 rounded bg-subtle text-ink-muted"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(c.id);
                                  setRemarkDraft(c.remark || '');
                                }}
                                className="group inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink max-w-[220px]"
                              >
                                <span className="truncate">{c.remark || 'Add remark…'}</span>
                                <Edit3 className="w-3 h-3 opacity-0 group-hover:opacity-100 shrink-0" />
                              </button>
                            )}
                          </td>

                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleCopy(`${env.webBaseUrl}/nfc?c=${c.code}`, 'Stand URL')}
                                aria-label={`Copy stand URL for ${c.code}`}
                                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle"
                                title="Copy NFC/QR URL"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={buildingPdf}
                                onClick={() => handleDownloadQrSheet([c.code], Number(c.quota) || 500)}
                                aria-label={`Download 29mm QR PDF for ${c.code}`}
                                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle"
                                title="Download 29mm QR PDF"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filteredCodes.length > 0 && (
              <div className="px-6 py-3.5 border-t border-hairline bg-canvas/50 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                <span className="num">
                  Showing <strong className="text-ink">{visibleCodes.length.toLocaleString()}</strong> of{' '}
                  <strong className="text-ink">{filteredCodes.length.toLocaleString()}</strong> codes
                  {selectedIds.size > 0 && ` · ${selectedIds.size.toLocaleString()} selected`}
                </span>
                {visibleCodes.length < filteredCodes.length && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + 120)}
                      className="btn-secondary text-xs py-1.5 px-3.5"
                    >
                      Load 120 More
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleCount(filteredCodes.length)}
                      className="btn-ghost text-xs py-1.5 px-3"
                    >
                      Show All ({filteredCodes.length.toLocaleString()})
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: REPLACEMENT STAND SWAP */}
      {tab === 'replace' && (
        <div className="max-w-3xl space-y-5">
          <div className="editorial-card p-6 space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                1-Click Broken Stand Replacement Swap
              </h2>
              <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                Atomically binds a new unredeemed QR stand to the merchant&apos;s exact store &amp; branch
                while preserving their exact customer quota (zero accidental +500 inflation).
              </p>
            </div>

            <form onSubmit={handleReplacementSwap} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                    1. Existing Broken Stand Code *
                  </label>
                  <input
                    list="redeemed-codes-list"
                    value={oldCodeInput}
                    onChange={(e) => setOldCodeInput(e.target.value)}
                    placeholder="e.g. RSV-T5AB-VUH6"
                    className="editorial-input font-mono text-xs uppercase"
                  />
                  <datalist id="redeemed-codes-list">
                    {redeemedCodes.slice(0, 150).map((c) => (
                      <option key={c.id} value={c.code}>
                        {c.expand?.redeemed_by?.name || c.redeemed_by} (Quota {c.quota || 500})
                      </option>
                    ))}
                  </datalist>
                  {selectedOldRecord && (
                    <p className="text-xs text-emerald-700 font-medium mt-1.5">
                      Store: {selectedOldRecord.expand?.redeemed_by?.name || selectedOldRecord.redeemed_by} ·
                      Quota: {(selectedOldRecord.quota || 500).toLocaleString()}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                    2. New Unredeemed Replacement Code *
                  </label>
                  <input
                    list="available-codes-list"
                    value={newCodeInput}
                    onChange={(e) => setNewCodeInput(e.target.value)}
                    placeholder="e.g. RSV-CB29-NB5T"
                    className="editorial-input font-mono text-xs uppercase"
                  />
                  <datalist id="available-codes-list">
                    {availableCodes.slice(0, 150).map((c) => (
                      <option key={c.id} value={c.code}>
                        Available · Base quota {c.quota || 500}
                      </option>
                    ))}
                  </datalist>
                  {selectedNewRecord && (
                    <p className="text-xs text-ink-secondary mt-1.5">
                      Unredeemed stock · Ready to bind
                    </p>
                  )}
                </div>
              </div>

              {/* Optional Split Mode when old quota > 500 */}
              {selectedOldRecord && Number(selectedOldRecord.quota || 500) > 500 && (
                <label className="flex items-start gap-3 p-4 rounded-xl bg-canvas border border-hairline cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepOldActive}
                    onChange={(e) => setKeepOldActive(e.target.checked)}
                    className="mt-0.5 accent-ink"
                  />
                  <div>
                    <span className="text-xs font-semibold text-ink block">
                      Keep old stand link active during transit (split quota)
                    </span>
                    <span className="text-xs text-ink-muted">
                      Splits {Number(selectedOldRecord.quota)} into{' '}
                      {Number(selectedOldRecord.quota) - 500} (old) + 500 (new) so both QR links work until
                      the replacement stand arrives.
                    </span>
                  </div>
                </label>
              )}

              {/* Live Preview Box */}
              {selectedOldRecord && selectedNewRecord && (
                <div className="rounded-2xl bg-risev-soft/70 border border-risev/40 p-4 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-ink">
                      {selectedOldRecord.expand?.redeemed_by?.name || 'Merchant'}
                    </p>
                    <p className="text-ink-secondary mt-0.5 flex items-center gap-1.5 font-mono">
                      <span>{selectedOldRecord.code}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span className="font-bold text-ink">{selectedNewRecord.code}</span>
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-ink num">
                      Preserved Quota: {(Number(selectedOldRecord.quota) || 500).toLocaleString()}
                    </span>
                    <span className="block text-[11px] text-ink-secondary">
                      {effectiveKeepOldActive ? 'Both stands active (split)' : 'Old stand retired'}
                    </span>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={swapping || !oldCodeInput.trim() || !newCodeInput.trim()}
                className="btn-primary text-xs px-5"
              >
                {swapping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5" />}
                <span>{swapping ? 'Swapping stand…' : 'Execute Replacement Swap'}</span>
              </button>
            </form>
          </div>

          {swapResult && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 space-y-2">
              <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span>Replacement Stand Bound — {swapResult.merchant_name}</span>
              </div>
              <p className="text-xs text-emerald-800">
                New QR URL:{' '}
                <code className="font-mono font-semibold">
                  {`${env.webBaseUrl}/nfc?c=${swapResult.new_code}`}
                </code>{' '}
                · Total quota preserved: {Number(swapResult.preserved_total_quota || 0).toLocaleString()}
              </p>
              <button
                type="button"
                onClick={() => handleCopy(`${env.webBaseUrl}/nfc?c=${swapResult.new_code}`, 'New Stand URL')}
                className="btn-secondary text-xs py-1.5 mt-1"
              >
                <Copy className="w-3 h-3" /> Copy Replacement QR URL
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DEMO STANDS */}
      {tab === 'demo' && (
        <section className="editorial-card overflow-hidden">
          <div className="px-5 py-4 border-b border-hairline">
            <h2 className="font-display text-base font-bold text-ink">Affiliate &amp; Demo Stands</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Isolated from live MRR and merchant counts. Reset any stand back to its clean scripted demo state.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-canvas/80 border-b border-hairline text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="text-left px-5 py-3 font-semibold">Stand</th>
                  <th className="text-left px-4 py-3 font-semibold">Store / Persona</th>
                  <th className="text-left px-4 py-3 font-semibold hidden md:table-cell">POS Login</th>
                  <th className="text-right px-5 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {demoRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-12 text-center text-xs text-ink-muted">
                      No demo stands found in this environment.
                    </td>
                  </tr>
                ) : (
                  demoRows.map((d) => (
                    <tr key={d.id} className="hover:bg-canvas/60">
                      <td className="px-5 py-3">
                        <span className="font-mono text-xs font-bold text-ink">{d.standNum}</span>
                        <span className="block font-mono text-[11px] text-ink-muted">{d.code}</span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm font-semibold text-ink">{d.storeName}</p>
                        <p className="text-xs text-ink-muted capitalize">{d.persona}</p>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell font-mono text-xs text-ink-secondary">
                        <div>{d.posPhone}</div>
                        <div className="text-ink-muted">{d.posPassword}</div>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopy(`${env.webBaseUrl}/nfc?c=${d.code}`, 'Demo URL')}
                            className="btn-secondary text-xs py-1.5 px-2.5"
                          >
                            <Copy className="w-3 h-3" /> Link
                          </button>
                          {d.merchantId && (
                            <button
                              type="button"
                              disabled={resettingDemoId === d.merchantId}
                              onClick={() => handleResetDemo(d.merchantId, d.standNum)}
                              className="btn-secondary text-xs py-1.5 px-2.5"
                            >
                              <RotateCcw
                                className={`w-3 h-3 ${
                                  resettingDemoId === d.merchantId ? 'animate-spin' : ''
                                }`}
                              />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: STAND SHIPMENTS */}
      {tab === 'shipments' && (
        <StandShipmentsTab
          onCountsChange={setPendingShipmentsCount}
          refreshKey={shipmentsRefreshKey}
        />
      )}

      {/* Batch Generate Modal */}
      {genOpen && (
        <div
          className="fixed inset-0 z-[75] bg-ink/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !generating) setGenOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="gen-batch-title"
            className="w-full max-w-md bg-paper border border-black/[0.06] rounded-[28px] shadow-float overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-hairline flex items-center justify-between">
              <h2 id="gen-batch-title" className="font-display text-base font-bold text-ink">
                Generate Stand Activation Batch
              </h2>
              <button
                type="button"
                onClick={() => setGenOpen(false)}
                disabled={generating}
                aria-label="Close batch generator"
                className="w-8 h-8 rounded-full bg-subtle hover:bg-hairline flex items-center justify-center text-ink-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {lastBatch ? (
              <div className="p-6 space-y-4">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900">
                  <p className="font-semibold text-sm">
                    Created {lastBatch.codes.length} activation code{lastBatch.codes.length === 1 ? '' : 's'}
                  </p>
                  <p className="mt-1 text-emerald-800">
                    Each grants {lastBatch.quota.toLocaleString()} customer quota. Download the ready-to-cut
                    29mm A4 QR sticker PDF below.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={buildingPdf}
                  onClick={() => handleDownloadQrSheet(lastBatch.codes, lastBatch.quota)}
                  className="btn-primary w-full py-3"
                >
                  {buildingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span>
                    {buildingPdf && pdfProgress
                      ? `Rendering QR ${pdfProgress.done} / ${pdfProgress.total}…`
                      : `Download 29mm QR Sticker PDF (${lastBatch.codes.length})`}
                  </span>
                </button>

                <button type="button" onClick={() => setGenOpen(false)} className="btn-secondary w-full">
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleGenerateBatch} className="p-6 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Prefix</label>
                    <input
                      type="text"
                      value={genPrefix}
                      onChange={(e) => setGenPrefix(e.target.value.toUpperCase())}
                      className="editorial-input font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                      Quantity (max 528)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={528}
                      value={genQty}
                      onChange={(e) => setGenQty(e.target.value)}
                      className="editorial-input text-xs num"
                    />
                  </div>
                </div>

                {/* Full A4 Sheet Presets (48 stickers per 6x8 sheet) */}
                {(() => {
                  const n = Math.min(528, Math.max(1, Number(genQty) || 0));
                  const sheets = Math.ceil(n / 48);
                  const rem = n % 48;
                  const emptySlots = rem === 0 ? 0 : 48 - rem;
                  return (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { q: 48, label: '48 · 1p' },
                          { q: 96, label: '96 · 2p' },
                          { q: 192, label: '192 · 4p' },
                          { q: 240, label: '240 · 5p' },
                          { q: 480, label: '480 · 10p' },
                          { q: 528, label: '528 · 11p' },
                        ].map((p) => (
                          <button
                            key={p.q}
                            type="button"
                            aria-pressed={Number(genQty) === p.q}
                            onClick={() => setGenQty(String(p.q))}
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-all num ${
                              Number(genQty) === p.q
                                ? 'bg-[#1C1D22] text-white border-[#1C1D22]'
                                : 'bg-subtle/70 text-ink-secondary border-hairline hover:bg-subtle'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <p
                        className={`text-[11px] font-medium ${
                          emptySlots === 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {emptySlots === 0
                          ? `${sheets} full A4 sheet${sheets === 1 ? '' : 's'} (48/page · 0 empty slots)`
                          : `${sheets} A4 sheet${sheets === 1 ? '' : 's'} · ${emptySlots} empty slot${emptySlots === 1 ? '' : 's'} on last page (multiples of 48 fill every sheet)`}
                      </p>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                      Customer Quota
                    </label>
                    <select
                      value={genQuota}
                      onChange={(e) => setGenQuota(e.target.value)}
                      className="editorial-select text-xs"
                    >
                      <option value="500">500 members</option>
                      <option value="1000">1,000 members</option>
                      <option value="3000">3,000 members</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Channel</label>
                    <select
                      value={genChannel}
                      onChange={(e) => setGenChannel(e.target.value)}
                      className="editorial-select text-xs"
                    >
                      <option value="tiktok_shop">TikTok Shop</option>
                      <option value="shopee">Shopee</option>
                      <option value="marketplace">Marketplace</option>
                      <option value="manual">Direct / Manual</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                    Batch Remark (Optional)
                  </label>
                  <input
                    type="text"
                    value={genRemark}
                    onChange={(e) => setGenRemark(e.target.value)}
                    placeholder="e.g. Dec 2026 TikTok acrylic batch"
                    className="editorial-input text-xs"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setGenOpen(false)}
                    disabled={generating}
                    className="btn-secondary text-xs"
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={generating} className="btn-primary text-xs">
                    {generating && genProgress
                      ? `Generating ${genProgress.done} / ${genProgress.total}…`
                      : generating
                        ? 'Generating…'
                        : `Generate ${genQty || 1} Codes`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
