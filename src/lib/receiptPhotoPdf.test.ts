import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  buildReceiptPdfBytes,
  buildReceiptPdfFilename,
  sanitizePdfText,
} from './receiptPhotoPdf';

// Minimal valid 1x1 red PNG (68 bytes)
const TINY_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
  0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

describe('receiptPhotoPdf', () => {
  it('sanitizes typographic punctuation and strips non-WinAnsi emojis/CJK safely', () => {
    expect(sanitizePdfText('Kedai “Ali” — RM 9.00 🎉 测试')).toBe('Kedai "Ali" - RM 9.00');
    expect(sanitizePdfText('   ')).toBe('');
  });

  it('builds a clean LHDN receipt PDF filename', () => {
    expect(
      buildReceiptPdfFilename({
        txnDate: '2026-12-17',
        vendorOrPayer: 'Chin Tiong Jitra Hardware Sdn Bhd',
        invoiceNumber: 'INV/2026/001',
      })
    ).toBe('2026-12-17_chin-tiong-jitra-hardware-sdn-bhd_inv-2026-001.pdf');

    expect(buildReceiptPdfFilename({})).toBe('receipt_voucher.pdf');
  });

  it('generates a valid multi-page A4 PDF from 1 or more receipt images', async () => {
    const bytes = await buildReceiptPdfBytes(
      [
        { bytes: TINY_PNG_BYTES, mime: 'image/png', label: 'front.png' },
        { bytes: TINY_PNG_BYTES, mime: 'image/png', label: 'back.png' },
      ],
      {
        companyName: 'NIXTY DIGITAL',
        txnDate: '2026-12-17',
        vendorOrPayer: 'Chin Tiong Hardware 🎉',
        amountMyr: 9,
        invoiceNumber: 'RESIT-88',
        coaCode: '6200',
      }
    );

    expect(bytes.byteLength).toBeGreaterThan(500);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(2);
    const { width, height } = loaded.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
    expect(loaded.getTitle()).toBe('LHDN Receipt - Chin Tiong Hardware');
  });

  it('throws cleanly when given an empty image array', async () => {
    await expect(buildReceiptPdfBytes([])).rejects.toThrow(/At least one receipt image/);
  });

  it('trims trailing hyphens when vendor or invoice slug hits the slice boundary', () => {
    // 35 chars + space at index 36 -> slug char 36 would be '-' before post-slice trim
    expect(
      buildReceiptPdfFilename({
        txnDate: '2026-12-17',
        vendorOrPayer: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbb',
        invoiceNumber: '1234567890123456789 999',
      })
    ).toBe('2026-12-17_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_1234567890123456789.pdf');
  });

  it('rejects corrupt or truncated image bytes instead of producing a broken PDF', async () => {
    const garbage = Uint8Array.from([0x00, 0x11, 0x22, 0x33, 0x44]);
    await expect(
      buildReceiptPdfBytes([{ bytes: garbage, mime: 'image/png', label: 'bad.png' }])
    ).rejects.toThrow();
  });
});
