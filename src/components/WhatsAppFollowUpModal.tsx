import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Sparkles,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  CheckCircle2,
  MessageCircle,
  Loader2,
  Phone,
  SkipForward,
  Zap,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { useToast } from '../context/ToastContext';
import {
  buildVerifiedWhatsAppDispatch,
  EMPTY_DRAFT_STATE,
  isDraftBoundToTarget,
  stripExclamations,
  type DraftState,
} from '../lib/whatsappOutreach';

export type GrowthSegment = 'hot_pro' | 'onboarding_rescue' | 'silent_churn';

export interface GrowthRadarItem {
  merchant_id: string;
  store_name: string;
  category: string;
  pwa_slug: string;
  owner_name: string;
  owner_phone: string;
  wa_phone: string;
  is_pro: boolean;
  plan_label: string;
  segment: GrowthSegment;
  reasons: string[];
  score: number;
  customers_used: number;
  customer_cap: number;
  quota_pct: number;
  bookings_month: number;
  booking_cap: number;
  booking_pct: number;
  stand_count: number;
  total_txns: number;
  txns_7d: number;
  txns_30d: number;
  last_txn_at: string;
  last_txn_days_ago: number | null;
  active_rewards: number;
  days_since_joined: number | null;
  created: string;
  last_outreach_at: string;
  last_outreach_days_ago: number | null;
  outreach_count: number;
}

interface PrefetchedDraft {
  merchantId: string;
  draft: string;
  source: 'ai' | 'fallback';
  model: string;
}

interface WhatsAppFollowUpModalProps {
  item: GrowthRadarItem | null;
  queue?: GrowthRadarItem[] | null;
  onClose: () => void;
  onContacted: (merchantId: string) => void;
}

function getQuickHints(item: GrowthRadarItem): string[] {
  if (item.segment === 'hot_pro') {
    return [
      'Mention Risev PRO RM 97/bln unlimited',
      'Mention +250 quota top-up RM 59',
      'Offer 14-day free PRO trial to test',
    ];
  }
  if (item.segment === 'onboarding_rescue') {
    return [
      item.stand_count > 0
        ? 'Ask if physical stand setup is smooth'
        : 'Ask if account & QR setup is smooth',
      'Offer 2-min guide to setup first stamp reward',
      'Offer quick WhatsApp call if stuck',
    ];
  }
  return [
    item.stand_count > 0
      ? 'Ask if stand QR or NFC has any issue'
      : 'Ask if account, QR, or app has any issue',
    'Ask if new staff need quick refresher',
    'Share new POS & Table Ordering updates',
  ];
}

function cacheKey(target: GrowthRadarItem): string {
  return `${target.merchant_id}:${target.segment}`;
}

export const WhatsAppFollowUpModal: React.FC<WhatsAppFollowUpModalProps> = ({
  item,
  queue,
  onClose,
  onContacted,
}) => {
  const toast = useToast();

  const isQueueMode = Boolean(queue && queue.length > 0);
  const [queueIdx, setQueueIdx] = useState(0);
  const [sentCount, setSentCount] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);

  const currentItem: GrowthRadarItem | null = isQueueMode
    ? (queue && queue[queueIdx]) || null
    : item;
  const nextItem: GrowthRadarItem | null = isQueueMode
    ? (queue && queue[queueIdx + 1]) || null
    : null;
  const isQueueComplete = Boolean(isQueueMode && queue && queueIdx >= queue.length);
  const isOpen = Boolean(item || (queue && queue.length > 0));

  const [draftState, setDraftState] = useState<DraftState>(EMPTY_DRAFT_STATE);
  const [customNote, setCustomNote] = useState('');
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [nextPrefetchState, setNextPrefetchState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [copied, setCopied] = useState(false);
  const [loggingOutreach, setLoggingOutreach] = useState(false);
  const [markedDone, setMarkedDone] = useState(false);

  const sessionSeqRef = useRef(0);
  const requestSeqRef = useRef(0);
  const pendingLogsRef = useRef(0);
  const markedDoneRef = useRef(false);
  const activeMerchantIdRef = useRef('');
  const nextItemKeyRef = useRef('');
  const prefetchCacheRef = useRef<Map<string, PrefetchedDraft>>(new Map());
  const prefetchInFlightRef = useRef<Map<string, Promise<PrefetchedDraft>>>(new Map());

  activeMerchantIdRef.current = currentItem ? currentItem.merchant_id : '';
  nextItemKeyRef.current = nextItem ? cacheKey(nextItem) : '';

  // Reset queue state whenever a new queue session opens/closes
  useEffect(() => {
    sessionSeqRef.current += 1;
    prefetchCacheRef.current.clear();
    prefetchInFlightRef.current.clear();
    setQueueIdx(0);
    setSentCount(0);
    setSkippedCount(0);
    setDraftState(EMPTY_DRAFT_STATE);
    setNextPrefetchState('idle');
  }, [queue]);

  const generateDraft = useCallback(
    async (target: GrowthRadarItem, noteOverride?: string) => {
      const seq = ++requestSeqRef.current;
      const targetMerchantId = target.merchant_id;
      setLoadingDraft(true);
      setCopied(false);
      try {
        const res: any = await pb.send('/api/risev/admin/growth/draft-whatsapp', {
          method: 'POST',
          body: {
            merchant_id: targetMerchantId,
            segment: target.segment,
            custom_note: (noteOverride ?? customNote).trim(),
          },
          requestKey: null,
        });
        if (seq !== requestSeqRef.current || activeMerchantIdRef.current !== targetMerchantId) {
          return;
        }
        const responseMerchantId = String(res?.context?.merchant_id || targetMerchantId);
        if (responseMerchantId !== targetMerchantId) {
          throw new Error('Draft response did not match target merchant');
        }
        const cleaned = stripExclamations(res?.draft || '');
        const source: 'ai' | 'fallback' = res?.source === 'ai' ? 'ai' : 'fallback';
        const model = String(res?.model || '');
        setDraftState({
          merchantId: targetMerchantId,
          text: cleaned,
          source,
          model,
        });
      } catch (err: any) {
        if (seq !== requestSeqRef.current || activeMerchantIdRef.current !== targetMerchantId) {
          return;
        }
        toast.error('Could not generate draft', err?.response?.message || err?.message);
      } finally {
        if (seq === requestSeqRef.current && activeMerchantIdRef.current === targetMerchantId) {
          setLoadingDraft(false);
        }
      }
    },
    [customNote, toast]
  );

  // Load current item (0ms cache hit, or await in-flight prefetch without duplicate POST!)
  useEffect(() => {
    const seq = ++requestSeqRef.current;
    markedDoneRef.current = false;

    if (!currentItem) {
      setDraftState(EMPTY_DRAFT_STATE);
      return;
    }

    const targetMerchantId = currentItem.merchant_id;
    setCustomNote('');
    setCopied(false);
    setMarkedDone(false);

    const key = cacheKey(currentItem);
    const cached = prefetchCacheRef.current.get(key);
    if (cached && cached.merchantId === targetMerchantId) {
      setDraftState({
        merchantId: cached.merchantId,
        text: cached.draft,
        source: cached.source,
        model: cached.model,
      });
      setLoadingDraft(false);
    } else {
      const inFlight = prefetchInFlightRef.current.get(key);
      if (inFlight) {
        setDraftState(EMPTY_DRAFT_STATE);
        setLoadingDraft(true);
        inFlight
          .then((result) => {
            if (
              seq !== requestSeqRef.current ||
              activeMerchantIdRef.current !== targetMerchantId ||
              result.merchantId !== targetMerchantId
            ) {
              return;
            }
            setDraftState({
              merchantId: result.merchantId,
              text: result.draft,
              source: result.source,
              model: result.model,
            });
            setLoadingDraft(false);
          })
          .catch(() => {
            if (seq !== requestSeqRef.current || activeMerchantIdRef.current !== targetMerchantId) {
              return;
            }
            generateDraft(currentItem, '');
          });
      } else {
        setDraftState(EMPTY_DRAFT_STATE);
        generateDraft(currentItem, '');
      }
    }

    return () => {
      requestSeqRef.current += 1;
    };
  }, [currentItem]); // eslint-disable-line react-hooks/exhaustive-deps

  // Background 1-ahead DeepSeek prefetch while the founder reviews currentItem
  useEffect(() => {
    if (!isQueueMode || !nextItem) {
      setNextPrefetchState('idle');
      return;
    }
    const nextMerchantId = nextItem.merchant_id;
    const key = cacheKey(nextItem);
    const existingCached = prefetchCacheRef.current.get(key);
    if (existingCached && existingCached.merchantId === nextMerchantId) {
      setNextPrefetchState('ready');
      return;
    }
    if (prefetchInFlightRef.current.has(key)) {
      setNextPrefetchState('loading');
      return;
    }
    if (loadingDraft) {
      setNextPrefetchState('idle');
      return;
    }

    const activeSession = sessionSeqRef.current;
    setNextPrefetchState('loading');

    const promise: Promise<PrefetchedDraft> = pb
      .send('/api/risev/admin/growth/draft-whatsapp', {
        method: 'POST',
        body: {
          merchant_id: nextMerchantId,
          segment: nextItem.segment,
          custom_note: '',
        },
        requestKey: null,
      })
      .then((res: any) => {
        const responseMerchantId = String(res?.context?.merchant_id || nextMerchantId);
        if (responseMerchantId !== nextMerchantId) {
          throw new Error('Prefetch response did not match target merchant');
        }
        const result: PrefetchedDraft = {
          merchantId: nextMerchantId,
          draft: stripExclamations(res?.draft || ''),
          source: res?.source === 'ai' ? 'ai' : 'fallback',
          model: String(res?.model || ''),
        };
        if (activeSession === sessionSeqRef.current) {
          prefetchCacheRef.current.set(key, result);
          if (nextItemKeyRef.current === key) {
            setNextPrefetchState('ready');
          }
        }
        return result;
      });

    prefetchInFlightRef.current.set(key, promise);

    promise
      .catch(() => {
        if (activeSession === sessionSeqRef.current && nextItemKeyRef.current === key) {
          setNextPrefetchState('idle');
        }
      })
      .finally(() => {
        if (prefetchInFlightRef.current.get(key) === promise) {
          prefetchInFlightRef.current.delete(key);
        }
      });
  }, [isQueueMode, nextItem, loadingDraft]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loggingOutreach) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, loggingOutreach, onClose]);

  if (!isOpen) return null;

  // Queue Complete Celebratory Screen
  if (isQueueComplete && queue) {
    return (
      <div
        className="fixed inset-0 z-[80] bg-ink/35 backdrop-blur-[3px] flex items-center justify-center p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !loggingOutreach) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-queue-complete-title"
          className="w-full max-w-md bg-paper border border-black/[0.06] rounded-[28px] shadow-float p-7 text-center space-y-5"
        >
          <div className="w-14 h-14 rounded-3xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <div>
            <h2 id="wa-queue-complete-title" className="font-display text-xl font-extrabold text-ink">
              Outreach Queue Complete
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              You worked through all {queue.length} merchant{queue.length === 1 ? '' : 's'} in this batch.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200/70 p-3.5">
              <p className="text-[11px] font-semibold text-emerald-800">Contacted</p>
              <p className="font-display text-2xl font-extrabold text-emerald-700 num mt-0.5">
                {sentCount}
              </p>
            </div>
            <div className="rounded-2xl bg-subtle border border-hairline p-3.5">
              <p className="text-[11px] font-semibold text-ink-muted">Skipped</p>
              <p className="font-display text-2xl font-extrabold text-ink num mt-0.5">
                {skippedCount}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loggingOutreach}
            onClick={onClose}
            className="btn-primary w-full py-2.5 text-xs"
          >
            {loggingOutreach ? 'Saving final log…' : 'Back to Growth Radar'}
          </button>
        </div>
      </div>
    );
  }

  if (!currentItem) return null;

  const isDraftForCurrent = isDraftBoundToTarget(currentItem, draftState);
  const visibleDraft = isDraftForCurrent ? draftState.text : '';
  const cleanDraft = isDraftForCurrent ? stripExclamations(draftState.text).trim() : '';
  const cleanWaDigits = String(currentItem.wa_phone || '').replace(/\D/g, '');
  const hasValidPhone = cleanWaDigits.length >= 7;
  const verifiedDispatch = !loadingDraft
    ? buildVerifiedWhatsAppDispatch(currentItem, draftState)
    : ({ ok: false, reason: 'merchant_mismatch' } as const);
  const canSendWhatsApp = verifiedDispatch.ok;

  const handleCopy = async () => {
    if (loadingDraft || !isDraftForCurrent || !cleanDraft) return;
    try {
      await navigator.clipboard.writeText(cleanDraft);
      setCopied(true);
      toast.success('Copied WhatsApp message');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Copy failed');
    }
  };

  const handleOpenWhatsApp = () => {
    if (loadingDraft) return;
    if (isQueueMode && markedDoneRef.current) return;

    const targetSnapshot = currentItem;
    const dispatch = buildVerifiedWhatsAppDispatch(targetSnapshot, draftState);
    if (!dispatch.ok) return;

    // Open WhatsApp synchronously with the frozen (merchant, draft) snapshot
    // BEFORE advancing queueIdx so React's re-render can never swap the recipient
    // phone number out from under the message text.
    window.open(dispatch.url, '_blank', 'noopener,noreferrer');

    if (!markedDoneRef.current) {
      void logOutreachForTarget(targetSnapshot, dispatch.cleanDraft, isQueueMode);
    }
  };

  const logOutreachForTarget = async (
    target: GrowthRadarItem,
    previewText: string,
    advanceQueue: boolean
  ) => {
    if (markedDoneRef.current) return;
    markedDoneRef.current = true;
    pendingLogsRef.current += 1;
    setLoggingOutreach(true);

    // Advance queue immediately for 0ms UX, but only mark parent contacted once server POST succeeds
    if (advanceQueue && isQueueMode) {
      setSentCount((c) => c + 1);
      setQueueIdx((idx) => idx + 1);
    }

    try {
      await pb.send('/api/risev/admin/growth/log-outreach', {
        method: 'POST',
        body: {
          merchant_id: target.merchant_id,
          segment: target.segment,
          channel: 'whatsapp',
          message_preview: previewText.slice(0, 220),
        },
        requestKey: null,
      });
      onContacted(target.merchant_id);
      if (!advanceQueue) {
        setMarkedDone(true);
        toast.success(`Marked ${target.store_name} as contacted`);
      }
    } catch (err: any) {
      if (advanceQueue && isQueueMode) {
        setSentCount((c) => Math.max(0, c - 1));
      } else {
        markedDoneRef.current = false;
      }
      toast.error(
        `Could not log outreach for ${target.store_name}`,
        err?.response?.message || err?.message
      );
    } finally {
      pendingLogsRef.current = Math.max(0, pendingLogsRef.current - 1);
      setLoggingOutreach(pendingLogsRef.current > 0);
    }
  };

  const handleSkip = () => {
    if (!isQueueMode || !queue || markedDoneRef.current || queueIdx >= queue.length) return;
    markedDoneRef.current = true;
    setSkippedCount((c) => c + 1);
    setQueueIdx((idx) => idx + 1);
  };

  const segmentLabel =
    currentItem.segment === 'hot_pro'
      ? 'Hot PRO Lead'
      : currentItem.segment === 'onboarding_rescue'
        ? 'Onboarding Rescue'
        : 'Silent / Churning';

  const queueTotal = queue?.length || 0;
  const progressPct = queueTotal > 0 ? Math.round(((queueIdx + 1) / queueTotal) * 100) : 0;
  const quickHints = getQuickHints(currentItem);

  return (
    <div
      className="fixed inset-0 z-[80] bg-ink/35 backdrop-blur-[3px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loggingOutreach) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wa-followup-title"
        className="w-full max-w-xl bg-paper border border-black/[0.06] rounded-[28px] shadow-float overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Rapid Queue Progress Bar */}
        {isQueueMode && queue && (
          <div className="px-6 py-3 bg-[#FFFDF2] border-b border-amber-200/60 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-ink">
                <Zap className="w-3.5 h-3.5 text-amber-600" />
                <span className="num">
                  Rapid Queue · {queueIdx + 1} of {queueTotal}
                </span>
                <span className="font-medium text-ink-muted num">
                  ({sentCount} sent · {skippedCount} skipped)
                </span>
              </div>
              {nextItem && (
                <span className="text-[11px] font-semibold text-ink-secondary">
                  {nextPrefetchState === 'ready' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <Sparkles className="w-3 h-3" /> Next ready
                    </span>
                  ) : nextPrefetchState === 'loading' ? (
                    <span className="inline-flex items-center gap-1 text-ink-muted">
                      <Loader2 className="w-3 h-3 animate-spin" /> Prefetching next…
                    </span>
                  ) : null}
                </span>
              )}
            </div>
            <div className="h-1.5 w-full rounded-full bg-amber-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-risev transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Header */}
        <div className="px-6 py-5 border-b border-hairline flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0">
              <MessageCircle className="w-5 h-5" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="wa-followup-title" className="font-display text-base font-bold text-ink truncate">
                  {currentItem.store_name}
                </h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-risev-soft text-risev-ink">
                  {segmentLabel}
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-0.5 flex items-center gap-1.5 truncate">
                <Phone className="w-3 h-3 shrink-0" />
                <span>{currentItem.owner_name || 'Store Owner'}</span>
                <span>·</span>
                <span className="font-mono">{currentItem.owner_phone || 'No phone on file'}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loggingOutreach}
            aria-label="Close WhatsApp follow-up modal"
            className="w-8 h-8 rounded-full bg-subtle hover:bg-hairline flex items-center justify-center text-ink-secondary shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto">
          {/* Live Store Context Chips */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-semibold text-ink num">
              {currentItem.is_pro
                ? `${currentItem.customers_used.toLocaleString()} customers (${currentItem.plan_label})`
                : `${currentItem.customers_used}/${currentItem.customer_cap} customers (${currentItem.quota_pct}%)`}
            </span>
            <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-semibold text-ink-secondary num">
              {currentItem.txns_7d} scans (7d) · {currentItem.total_txns} total
            </span>
            <span
              className={`px-3 py-1 rounded-full border font-semibold ${
                currentItem.stand_count > 0
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                  : 'bg-subtle text-ink-muted border-hairline'
              }`}
            >
              {currentItem.stand_count > 0
                ? `${currentItem.stand_count} stand${currentItem.stand_count === 1 ? '' : 's'} redeemed`
                : 'Online signup · No stand'}
            </span>
            {currentItem.bookings_month > 0 && (
              <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-semibold text-ink-secondary num">
                {currentItem.is_pro
                  ? `${currentItem.bookings_month} bookings/mo (Unlimited)`
                  : `${currentItem.bookings_month}/${currentItem.booking_cap} bookings/mo`}
              </span>
            )}
            <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-medium text-ink-muted capitalize">
              {currentItem.category || 'general'} · {currentItem.active_rewards} reward
              {currentItem.active_rewards === 1 ? '' : 's'}
            </span>
          </div>

          {/* Optional Founder Angle / Prompt Chips */}
          <div className="space-y-2">
            <label htmlFor="wa-custom-angle" className="block text-xs font-semibold text-ink-secondary">
              Optional angle for DeepSeek (click a chip or type your own)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {quickHints.map((hint) => (
                <button
                  key={hint}
                  type="button"
                  aria-pressed={customNote === hint}
                  disabled={loadingDraft}
                  onClick={() => {
                    setCustomNote(hint);
                    generateDraft(currentItem, hint);
                  }}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                    customNote === hint
                      ? 'bg-[#1C1D22] text-white border-[#1C1D22]'
                      : 'bg-subtle/70 text-ink-secondary border-hairline hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {hint}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                id="wa-custom-angle"
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    generateDraft(currentItem, customNote);
                  }
                }}
                placeholder="e.g. Offer free onboarding call tomorrow afternoon…"
                className="pill-input flex-1"
                disabled={loadingDraft}
              />
              <button
                type="button"
                disabled={loadingDraft}
                onClick={() => generateDraft(currentItem, customNote)}
                className="btn-secondary text-xs py-2 px-3.5 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingDraft ? 'animate-spin' : ''}`} />
                <span>Regenerate</span>
              </button>
            </div>
          </div>

          {/* AI Draft Textarea */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">
                WhatsApp Message Draft (calm Malay · zero &ldquo;!&rdquo;)
              </span>
              {isDraftForCurrent && draftState.source === 'ai' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-risev-soft text-risev-ink">
                  <Sparkles className="w-3 h-3 text-amber-600" />
                  DeepSeek{draftState.model ? ` · ${draftState.model.split('/').pop()}` : ''}
                </span>
              ) : isDraftForCurrent && draftState.source === 'fallback' ? (
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-subtle text-ink-muted">
                  Template draft
                </span>
              ) : null}
            </div>

            {loadingDraft ? (
              <div className="h-40 rounded-2xl bg-subtle/70 border border-hairline flex flex-col items-center justify-center gap-2 text-xs text-ink-muted">
                <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                <span>DeepSeek is drafting a personalized Malay follow-up from live store data…</span>
              </div>
            ) : (
              <textarea
                aria-label="WhatsApp message draft"
                rows={6}
                value={visibleDraft}
                onChange={(e) => {
                  const nextText = e.target.value;
                  const targetId = currentItem.merchant_id;
                  setDraftState((prev) =>
                    prev.merchantId === targetId
                      ? { ...prev, text: nextText }
                      : { merchantId: targetId, text: nextText, source: '', model: '' }
                  );
                }}
                className="editorial-input text-sm leading-relaxed resize-y"
              />
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-hairline bg-canvas/50 flex flex-wrap items-center justify-between gap-2">
          {isQueueMode ? (
            <button
              type="button"
              onClick={handleSkip}
              className="btn-secondary text-xs py-2 px-3.5"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Skip</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={loadingDraft || loggingOutreach || markedDone || !isDraftForCurrent || !cleanDraft}
              onClick={() => logOutreachForTarget(currentItem, cleanDraft, false)}
              className="btn-secondary text-xs py-2 px-3.5"
            >
              {loggingOutreach ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className={`w-3.5 h-3.5 ${markedDone ? 'text-emerald-600' : ''}`} />
              )}
              <span>{markedDone ? 'Marked Contacted' : 'Mark Contacted'}</span>
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loadingDraft || !isDraftForCurrent || !cleanDraft}
              onClick={handleCopy}
              className="btn-secondary text-xs py-2 px-3.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {hasValidPhone ? (
              <button
                type="button"
                disabled={!canSendWhatsApp}
                onClick={handleOpenWhatsApp}
                className="btn-primary text-xs py-2 px-4"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isQueueMode ? 'Open WhatsApp & Next' : 'Open WhatsApp'}</span>
              </button>
            ) : (
              <span className="text-xs text-ink-muted px-2">No phone number</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
