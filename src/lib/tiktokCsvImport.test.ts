import { describe, expect, it } from 'vitest';
import { parseTikTokObjects } from './tiktokCsvImport';

describe('tiktokCsvImport', () => {
  it('parses TikTok Shop Malaysia rows, skips cancelled, and merges multi-SKU orders', () => {
    const sample = [
      {
        'Order ID': '57780123456',
        'Created Time': '14/12/2026 11:20:00',
        'Order Settlement Amount': 'RM 89.00',
        'Order Status': 'Completed',
        'Buyer Username': 'kopi_ali',
        'Product Name': 'Risev NFC Stand Black',
      },
      {
        'Order ID': '57780123456',
        'Created Time': '14/12/2026 11:20:00',
        'Order Settlement Amount': 'RM 20.00',
        'Order Status': 'Completed',
        'Buyer Username': 'kopi_ali',
        'Product Name': 'Extra QR Plate',
      },
      {
        'Order ID': '57780999999',
        'Created Time': '15/12/2026 09:00:00',
        'Order Settlement Amount': 'RM 89.00',
        'Order Status': 'Cancelled',
        'Buyer Username': 'cancelled_user',
        'Product Name': 'Risev NFC Stand Black',
      },
    ];

    const res = parseTikTokObjects(sample);
    expect(res.skippedZeroOrCancelled).toBe(1);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].externalRef).toBe('tiktok:57780123456');
    expect(res.rows[0].txnDate).toBe('2026-12-14');
    expect(res.rows[0].taxYear).toBe(2026);
    expect(res.rows[0].amountMyr).toBe(109);
    expect(res.rows[0].description).toContain('Risev NFC Stand Black');
    expect(res.rows[0].description).toContain('Extra QR Plate');
  });
});
