export interface DraftState {
  merchantId: string;
  text: string;
  source: 'ai' | 'fallback' | '';
  model: string;
}

export interface WhatsAppTarget {
  merchant_id: string;
  wa_phone: string;
}

export type VerifiedWhatsAppDispatch =
  | {
      ok: true;
      merchantId: string;
      waDigits: string;
      cleanDraft: string;
      url: string;
    }
  | {
      ok: false;
      reason: 'no_target' | 'merchant_mismatch' | 'invalid_phone' | 'empty_draft';
    };

export const EMPTY_DRAFT_STATE: DraftState = {
  merchantId: '',
  text: '',
  source: '',
  model: '',
};

export function stripExclamations(text: string): string {
  return String(text || '').replace(/[!！]+/g, '.');
}

export function isDraftBoundToTarget(
  target: Pick<WhatsAppTarget, 'merchant_id'> | null | undefined,
  draftState: Pick<DraftState, 'merchantId'> | null | undefined
): boolean {
  if (!target?.merchant_id || !draftState?.merchantId) return false;
  return draftState.merchantId === target.merchant_id;
}

/**
 * Builds an immutable wa.me URL ONLY when the draft's bound merchantId strictly
 * matches the target's merchant_id. Prevents any stale/previous-merchant draft
 * from ever being combined with the next merchant's phone number.
 */
export function buildVerifiedWhatsAppDispatch(
  target: WhatsAppTarget | null | undefined,
  draftState: Pick<DraftState, 'merchantId' | 'text'> | null | undefined
): VerifiedWhatsAppDispatch {
  if (!target?.merchant_id) {
    return { ok: false, reason: 'no_target' };
  }
  if (!draftState || draftState.merchantId !== target.merchant_id) {
    return { ok: false, reason: 'merchant_mismatch' };
  }
  const waDigits = String(target.wa_phone || '').replace(/\D/g, '');
  if (waDigits.length < 7) {
    return { ok: false, reason: 'invalid_phone' };
  }
  const cleanDraft = stripExclamations(draftState.text).trim();
  if (!cleanDraft) {
    return { ok: false, reason: 'empty_draft' };
  }
  return {
    ok: true,
    merchantId: target.merchant_id,
    waDigits,
    cleanDraft,
    url: `https://wa.me/${waDigits}?text=${encodeURIComponent(cleanDraft)}`,
  };
}
