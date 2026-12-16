import * as XLSX from 'xlsx';
import dayjs from 'dayjs';

export interface ParsedTikTokRow {
  externalRef: string;
  txnDate: string;
  taxYear: number;
  amountMyr: number;
  vendorOrPayer: string;
  description: string;
  invoiceNumber: string;
  rawStatus: string;
}

export interface TikTokParseResult {
  rows: ParsedTikTokRow[];
  skippedZeroOrCancelled: number;
  detectedColumns: {
    idCol: string;
    dateCol: string;
    amountCol: string;
  };
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickKey(headers: string[], candidates: string[]): string {
  const map = new Map<string, string>();
  for (const h of headers) {
    map.set(normalizeHeader(h), h);
  }
  for (const cand of candidates) {
    const exact = map.get(cand);
    if (exact) return exact;
  }
  for (const cand of candidates) {
    for (const [norm, orig] of map.entries()) {
      if (norm.includes(cand)) return orig;
    }
  }
  return '';
}

function parseMyrValue(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '')
    .replace(/MYR|RM/gi, '')
    .replace(/[,\s]/g, '')
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseDateIso(raw: unknown): string {
  if (typeof raw === 'number' && raw > 25000 && raw < 65000) {
    // Excel serial date
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    return dayjs(utcMs).format('YYYY-MM-DD');
  }
  const str = String(raw ?? '').trim();
  if (!str) return dayjs().format('YYYY-MM-DD');

  // Common TikTok MY format: DD/MM/YYYY HH:mm:ss or YYYY-MM-DD
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(str);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyyy = dmyMatch[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  const parsed = dayjs(str);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD');
}

export function parseTikTokWorkbookBuffer(buffer: ArrayBuffer): TikTokParseResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return {
      rows: [],
      skippedZeroOrCancelled: 0,
      detectedColumns: { idCol: '', dateCol: '', amountCol: '' },
    };
  }
  const sheet = wb.Sheets[sheetName];
  const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return parseTikTokObjects(jsonRows);
}

export function parseTikTokObjects(jsonRows: Record<string, unknown>[]): TikTokParseResult {
  if (!jsonRows.length) {
    return {
      rows: [],
      skippedZeroOrCancelled: 0,
      detectedColumns: { idCol: '', dateCol: '', amountCol: '' },
    };
  }

  const headers = Object.keys(jsonRows[0]);
  const idCol = pickKey(headers, [
    'order adjustment id',
    'order id',
    'statement id',
    'transaction id',
    'reference id',
    'id',
  ]);
  const dateCol = pickKey(headers, [
    'order settled time',
    'statement date',
    'paid time',
    'created time',
    'order created time',
    'date',
  ]);
  const amountCol = pickKey(headers, [
    'total settlement amount',
    'settlement amount',
    'order settlement amount',
    'total revenue',
    'order amount',
    'net sales',
    'amount',
  ]);
  const statusCol = pickKey(headers, ['order status', 'status', 'cancelation return type']);
  const buyerCol = pickKey(headers, ['buyer username', 'customer name', 'recipient', 'buyer']);
  const productCol = pickKey(headers, ['product name', 'sku name', 'item name', 'description']);

  const rows: ParsedTikTokRow[] = [];
  let skippedZeroOrCancelled = 0;

  // Aggregate duplicate order IDs (TikTok multi-SKU orders repeat order ID per line)
  const grouped = new Map<string, ParsedTikTokRow>();

  for (let idx = 0; idx < jsonRows.length; idx++) {
    const r = jsonRows[idx];
    const status = String(statusCol ? r[statusCol] : '').trim();
    if (/cancel|refund|unpaid/i.test(status)) {
      skippedZeroOrCancelled += 1;
      continue;
    }

    const amount = parseMyrValue(amountCol ? r[amountCol] : 0);
    if (amount <= 0) {
      skippedZeroOrCancelled += 1;
      continue;
    }

    const txnDate = parseDateIso(dateCol ? r[dateCol] : '');
    const orderId =
      String(idCol ? r[idCol] : '').trim() || `NOID-${txnDate}-${amount.toFixed(2)}-${idx + 1}`;
    const externalRef = `tiktok:${orderId}`;
    const taxYear = Number(txnDate.slice(0, 4)) || dayjs().year();
    const buyer = String(buyerCol ? r[buyerCol] : '').trim();
    const product = String(productCol ? r[productCol] : '').trim();

    const existing = grouped.get(externalRef);
    if (existing) {
      existing.amountMyr = Math.round((existing.amountMyr + amount) * 100) / 100;
      if (product && !existing.description.includes(product)) {
        existing.description = `${existing.description} + ${product}`.slice(0, 220);
      }
    } else {
      grouped.set(externalRef, {
        externalRef,
        txnDate,
        taxYear,
        amountMyr: Math.round(amount * 100) / 100,
        vendorOrPayer: buyer ? `TikTok Shop (${buyer})` : 'TikTok Shop Malaysia',
        description: product || `TikTok Shop Order #${orderId}`,
        invoiceNumber: orderId,
        rawStatus: status || 'Settled',
      });
    }
  }

  for (const item of grouped.values()) {
    rows.push(item);
  }

  return {
    rows,
    skippedZeroOrCancelled,
    detectedColumns: { idCol, dateCol, amountCol },
  };
}
