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
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { useToast } from '../context/ToastContext';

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

interface WhatsAppFollowUpModalProps {
  item: GrowthRadarItem | null;
  onClose: () => void;
  onContacted: (merchantId: string) => void;
}

const QUICK_HINTS: Record<GrowthSegment, string[]> = {
  hot_pro: [
    'Mention Risev PRO RM 97/bln unlimited',
    'Mention +250 quota top-up RM 59',
    'Offer 14-day free PRO trial to test',
  ],
  onboarding_rescue: [
    'Ask if physical stand arrived safely',
    'Offer 2-min guide to setup first stamp reward',
    'Offer quick WhatsApp call if stuck',
  ],
  silent_churn: [
    'Ask if stand QR or NFC has any issue',
    'Ask if new staff need quick refresher',
    'Share new POS & Table Ordering updates',
  ],
};

function stripExclamations(text: string): string {
  return String(text || '').replace(/[!！]+/g, '.');
}

export const WhatsAppFollowUpModal: React.FC<WhatsAppFollowUpModalProps> = ({
  item,
  onClose,
  onContacted,
}) => {
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [draftMeta, setDraftMeta] = useState<{ source: 'ai' | 'fallback' | ''; model: string }>({
    source: '',
    model: '',
  });
  const [copied, setCopied] = useState(false);
  const [loggingOutreach, setLoggingOutreach] = useState(false);
  const [markedDone, setMarkedDone] = useState(false);

  const requestSeqRef = useRef(0);
  const loggingRef = useRef(false);
  const markedDoneRef = useRef(false);

  const generateDraft = useCallback(
    async (target: GrowthRadarItem, noteOverride?: string) => {
      const seq = ++requestSeqRef.current;
      setLoadingDraft(true);
      setCopied(false);
      try {
        const res: any = await pb.send('/api/risev/admin/growth/draft-whatsapp', {
          method: 'POST',
          body: {
            merchant_id: target.merchant_id,
            segment: target.segment,
            custom_note: (noteOverride ?? customNote).trim(),
          },
          requestKey: null,
        });
        if (seq !== requestSeqRef.current) return;
        setDraft(stripExclamations(res?.draft || ''));
        setDraftMeta({
          source: res?.source === 'ai' ? 'ai' : 'fallback',
          model: String(res?.model || ''),
        });
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        toast.error('Could not generate draft', err?.response?.message || err?.message);
      } finally {
        if (seq === requestSeqRef.current) setLoadingDraft(false);
      }
    },
    [customNote, toast]
  );

  useEffect(() => {
    requestSeqRef.current += 1;
    loggingRef.current = false;
    markedDoneRef.current = false;
    if (!item) return;
    setDraft('');
    setCustomNote('');
    setCopied(false);
    setMarkedDone(false);
    setDraftMeta({ source: '', model: '' });
    generateDraft(item, '');
    return () => {
      requestSeqRef.current += 1;
    };
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loggingOutreach) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, loggingOutreach, onClose]);

  if (!item) return null;

  const cleanDraft = stripExclamations(draft).trim();
  const cleanWaDigits = String(item.wa_phone || '').replace(/\D/g, '');
  const waUrl =
    cleanWaDigits.length >= 7
      ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(cleanDraft)}`
      : '';
  const canSendWhatsApp = Boolean(waUrl && !loadingDraft && cleanDraft);

  const handleCopy = async () => {
    if (!cleanDraft) return;
    try {
      await navigator.clipboard.writeText(cleanDraft);
      setCopied(true);
      toast.success('Copied WhatsApp message');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Copy failed');
    }
  };

  const handleLogOutreach = async () => {
    if (loggingRef.current || markedDoneRef.current) return;
    loggingRef.current = true;
    setLoggingOutreach(true);
    try {
      await pb.send('/api/risev/admin/growth/log-outreach', {
        method: 'POST',
        body: {
          merchant_id: item.merchant_id,
          segment: item.segment,
          channel: 'whatsapp',
          message_preview: cleanDraft.slice(0, 220),
        },
        requestKey: null,
      });
      markedDoneRef.current = true;
      setMarkedDone(true);
      onContacted(item.merchant_id);
      toast.success(`Marked ${item.store_name} as contacted`);
    } catch (err: any) {
      toast.error('Could not log outreach', err?.response?.message || err?.message);
    } finally {
      loggingRef.current = false;
      setLoggingOutreach(false);
    }
  };

  const segmentLabel =
    item.segment === 'hot_pro'
      ? 'Hot PRO Lead'
      : item.segment === 'onboarding_rescue'
        ? 'Onboarding Rescue'
        : 'Silent / Churning';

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
        {/* Header */}
        <div className="px-6 py-5 border-b border-hairline flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-risev text-ink flex items-center justify-center shadow-pill shrink-0">
              <MessageCircle className="w-5 h-5" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="wa-followup-title" className="font-display text-base font-bold text-ink truncate">
                  {item.store_name}
                </h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-risev-soft text-risev-ink">
                  {segmentLabel}
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-0.5 flex items-center gap-1.5 truncate">
                <Phone className="w-3 h-3 shrink-0" />
                <span>{item.owner_name || 'Store Owner'}</span>
                <span>·</span>
                <span className="font-mono">{item.owner_phone || 'No phone on file'}</span>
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
              {item.is_pro
                ? `${item.customers_used.toLocaleString()} customers (${item.plan_label})`
                : `${item.customers_used}/${item.customer_cap} customers (${item.quota_pct}%)`}
            </span>
            <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-semibold text-ink-secondary num">
              {item.txns_7d} scans (7d) · {item.total_txns} total
            </span>
            {item.bookings_month > 0 && (
              <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-semibold text-ink-secondary num">
                {item.is_pro
                  ? `${item.bookings_month} bookings/mo (Unlimited)`
                  : `${item.bookings_month}/${item.booking_cap} bookings/mo`}
              </span>
            )}
            <span className="px-3 py-1 rounded-full bg-subtle border border-hairline font-medium text-ink-muted capitalize">
              {item.category || 'general'} · {item.active_rewards} reward{item.active_rewards === 1 ? '' : 's'}
            </span>
          </div>

          {/* Optional Founder Angle / Prompt Chips */}
          <div className="space-y-2">
            <label htmlFor="wa-custom-angle" className="block text-xs font-semibold text-ink-secondary">
              Optional angle for DeepSeek (click a chip or type your own)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_HINTS[item.segment].map((hint) => (
                <button
                  key={hint}
                  type="button"
                  aria-pressed={customNote === hint}
                  disabled={loadingDraft}
                  onClick={() => {
                    setCustomNote(hint);
                    generateDraft(item, hint);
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
                    generateDraft(item, customNote);
                  }
                }}
                placeholder="e.g. Offer free onboarding call tomorrow afternoon…"
                className="pill-input flex-1"
                disabled={loadingDraft}
              />
              <button
                type="button"
                disabled={loadingDraft}
                onClick={() => generateDraft(item, customNote)}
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
              {draftMeta.source === 'ai' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-risev-soft text-risev-ink">
                  <Sparkles className="w-3 h-3 text-amber-600" />
                  DeepSeek{draftMeta.model ? ` · ${draftMeta.model.split('/').pop()}` : ''}
                </span>
              ) : draftMeta.source === 'fallback' ? (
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
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="editorial-input text-sm leading-relaxed resize-y"
              />
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-hairline bg-canvas/50 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={loadingDraft || loggingOutreach || markedDone}
            onClick={handleLogOutreach}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            {loggingOutreach ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className={`w-3.5 h-3.5 ${markedDone ? 'text-emerald-600' : ''}`} />
            )}
            <span>{markedDone ? 'Marked Contacted' : 'Mark Contacted'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loadingDraft || !cleanDraft}
              onClick={handleCopy}
              className="btn-secondary text-xs py-2 px-3.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {waUrl ? (
              canSendWhatsApp ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    handleLogOutreach();
                  }}
                  className="btn-primary text-xs py-2 px-4"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open WhatsApp</span>
                </a>
              ) : (
                <button type="button" disabled className="btn-primary text-xs py-2 px-4">
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open WhatsApp</span>
                </button>
              )
            ) : (
              <span className="text-xs text-ink-muted px-2">No phone number</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
