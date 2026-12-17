import { describe, it, expect } from 'vitest';
import {
  buildVerifiedWhatsAppDispatch,
  isDraftBoundToTarget,
  stripExclamations,
} from './whatsappOutreach';

describe('whatsappOutreach dispatch safety', () => {
  const merchantA = { merchant_id: 'oycdfqmcodnmkqs', wa_phone: '+60111111111' };
  const merchantB = { merchant_id: 'ybsb79h7rvi2uoi', wa_phone: '+601159391993' };

  it('builds a wa.me URL when draft merchantId strictly matches target merchant_id', () => {
    const res = buildVerifiedWhatsAppDispatch(merchantA, {
      merchantId: merchantA.merchant_id,
      text: 'Assalamualaikum Johan! Saya dari team Risev.',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.merchantId).toBe(merchantA.merchant_id);
    expect(res.waDigits).toBe('60111111111');
    expect(res.cleanDraft).toBe('Assalamualaikum Johan. Saya dari team Risev.');
    expect(res.url).toBe(
      `https://wa.me/60111111111?text=${encodeURIComponent('Assalamualaikum Johan. Saya dari team Risev.')}`
    );
  });

  it('REFUSES to combine merchant A draft with merchant B phone during queue advance', () => {
    // Reproduces the exact Rapid Queue race where currentItem advanced to B
    // while draft state still held A's text.
    const res = buildVerifiedWhatsAppDispatch(merchantB, {
      merchantId: merchantA.merchant_id,
      text: 'Assalamualaikum Johan, saya dari team Risev untuk Ikan Bakar Borneo.',
    });

    expect(res).toEqual({ ok: false, reason: 'merchant_mismatch' });
    expect(isDraftBoundToTarget(merchantB, { merchantId: merchantA.merchant_id })).toBe(false);
  });

  it('rejects empty draft, invalid phone, and missing target', () => {
    expect(
      buildVerifiedWhatsAppDispatch(null, { merchantId: 'a', text: 'hi' })
    ).toEqual({ ok: false, reason: 'no_target' });

    expect(
      buildVerifiedWhatsAppDispatch(merchantA, { merchantId: merchantA.merchant_id, text: '   ' })
    ).toEqual({ ok: false, reason: 'empty_draft' });

    expect(
      buildVerifiedWhatsAppDispatch(
        { merchant_id: merchantA.merchant_id, wa_phone: '123' },
        { merchantId: merchantA.merchant_id, text: 'Halo' }
      )
    ).toEqual({ ok: false, reason: 'invalid_phone' });
  });

  it('strips both ASCII and fullwidth exclamation marks', () => {
    expect(stripExclamations('Hai! Cuba hari ini！！')).toBe('Hai. Cuba hari ini.');
  });
});
