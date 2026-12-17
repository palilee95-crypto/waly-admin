import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

// Standard A4 portrait in PDF points (210mm x 297mm)
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const PAGE_MARGIN_X = 36;
const HEADER_HEIGHT = 64;
const FOOTER_HEIGHT = 30;

export interface ReceiptPdfImageInput {
  bytes: Uint8Array;
  mime: 'image/jpeg' | 'image/png';
  label?: string;
}

export interface ReceiptPdfMetadata {
  companyName?: string;
  txnDate?: string;
  vendorOrPayer?: string;
  amountMyr?: number | string;
  invoiceNumber?: string;
  coaCode?: string;
}

/**
 * Standard Helvetica in pdf-lib only supports WinAnsi (Latin-1).
 * Replace common typographic symbols and strip unsupported glyphs (e.g. emojis/CJK)
 * so PDF generation never throws on merchant/vendor names.
 */
export function sanitizePdfText(raw: string | undefined | null, maxLen = 80): string {
  const cleaned = String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3).trim()}...` : cleaned;
}

/**
 * Build a clean, LHDN-friendly filename for a digitized receipt PDF.
 */
export function buildReceiptPdfFilename(meta?: ReceiptPdfMetadata): string {
  const datePart = String(meta?.txnDate || '')
    .trim()
    .slice(0, 10)
    .replace(/[^0-9-]/g, '');
  const vendorSlug = String(meta?.vendorOrPayer || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
    .replace(/-+$/, '');
  const invSlug = String(meta?.invoiceNumber || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20)
    .replace(/-+$/, '');

  const parts = [datePart || 'receipt', vendorSlug || 'voucher', invSlug].filter(Boolean);
  return `${parts.join('_')}.pdf`;
}

/**
 * Pure pdf-lib builder: turns 1 or more JPEG/PNG receipt images into a clean A4 portrait PDF
 * with an LHDN archival header & footer on every page. Safe to run in both browser and Node tests.
 */
export async function buildReceiptPdfBytes(
  images: ReceiptPdfImageInput[],
  meta?: ReceiptPdfMetadata
): Promise<Uint8Array> {
  if (!images || images.length === 0) {
    throw new Error('At least one receipt image is required to build a PDF.');
  }

  const pdfDoc = await PDFDocument.create();
  const companyName = sanitizePdfText(meta?.companyName || 'NIXTY DIGITAL', 48) || 'NIXTY DIGITAL';
  const vendor = sanitizePdfText(meta?.vendorOrPayer, 54);
  const txnDate = sanitizePdfText(meta?.txnDate?.slice(0, 10), 16);
  const invoiceNo = sanitizePdfText(meta?.invoiceNumber, 32);
  const coaCode = sanitizePdfText(meta?.coaCode, 12);

  const parsedAmount =
    meta?.amountMyr !== undefined && meta?.amountMyr !== ''
      ? Number(meta.amountMyr)
      : NaN;
  const amountLabel =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? `RM ${parsedAmount.toFixed(2)}`
      : '';

  pdfDoc.setTitle(vendor ? `LHDN Receipt - ${vendor}` : 'LHDN Receipt Archive');
  pdfDoc.setAuthor(companyName);
  pdfDoc.setSubject('Digitized receipt for Malaysian LHDN 7-year record keeping');
  pdfDoc.setCreator('Risev Admin Portal');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const totalPages = images.length;

  for (let i = 0; i < totalPages; i++) {
    const item = images[i];
    const embedded =
      item.mime === 'image/png'
        ? await pdfDoc.embedPng(item.bytes)
        : await pdfDoc.embedJpg(item.bytes);

    const page = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);

    // Subtle top accent bar (Risev amber-gold)
    page.drawRectangle({
      x: 0,
      y: A4_HEIGHT_PT - 4,
      width: A4_WIDTH_PT,
      height: 4,
      color: rgb(0.96, 0.76, 0.08),
    });

    // Header text (left: company & vault label; right: date/amount/ref)
    const headerTopY = A4_HEIGHT_PT - 24;
    page.drawText(`${companyName}  |  LHDN RECEIPT ARCHIVE`, {
      x: PAGE_MARGIN_X,
      y: headerTopY,
      size: 9,
      font: fontBold,
      color: rgb(0.08, 0.09, 0.12),
    });

    const subLeftParts = [
      vendor || 'Original Receipt Attachment',
      coaCode ? `COA ${coaCode}` : '',
      invoiceNo ? `Ref: ${invoiceNo}` : '',
    ].filter(Boolean);
    const subLeft = sanitizePdfText(subLeftParts.join('  -  '), 72);
    if (subLeft) {
      page.drawText(subLeft, {
        x: PAGE_MARGIN_X,
        y: headerTopY - 15,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.35, 0.38, 0.44),
      });
    }

    const rightTop = [txnDate, amountLabel].filter(Boolean).join('  |  ');
    if (rightTop) {
      const rightWidth = fontBold.widthOfTextAtSize(rightTop, 9.5);
      page.drawText(rightTop, {
        x: Math.max(PAGE_MARGIN_X, A4_WIDTH_PT - PAGE_MARGIN_X - rightWidth),
        y: headerTopY,
        size: 9.5,
        font: fontBold,
        color: rgb(0.08, 0.09, 0.12),
      });
    }

    // Header divider hairline
    const dividerY = A4_HEIGHT_PT - HEADER_HEIGHT + 8;
    page.drawLine({
      start: { x: PAGE_MARGIN_X, y: dividerY },
      end: { x: A4_WIDTH_PT - PAGE_MARGIN_X, y: dividerY },
      thickness: 0.75,
      color: rgb(0.87, 0.89, 0.91),
    });

    // Content box for the receipt photo (centered, aspect ratio preserved, never upscaled aggressively)
    const boxX = PAGE_MARGIN_X;
    const boxY = FOOTER_HEIGHT + 12;
    const boxW = A4_WIDTH_PT - PAGE_MARGIN_X * 2;
    const boxH = dividerY - 14 - boxY;

    const imgW = embedded.width || 1;
    const imgH = embedded.height || 1;
    const scale = Math.min(boxW / imgW, boxH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;

    // Soft light backing + hairline frame around receipt image
    page.drawRectangle({
      x: drawX - 2,
      y: drawY - 2,
      width: drawW + 4,
      height: drawH + 4,
      borderColor: rgb(0.88, 0.9, 0.92),
      borderWidth: 0.75,
      color: rgb(1, 1, 1),
    });

    page.drawImage(embedded, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });

    // Footer divider & archival note
    page.drawLine({
      start: { x: PAGE_MARGIN_X, y: FOOTER_HEIGHT },
      end: { x: A4_WIDTH_PT - PAGE_MARGIN_X, y: FOOTER_HEIGHT },
      thickness: 0.5,
      color: rgb(0.9, 0.91, 0.93),
    });

    const footerLeft = sanitizePdfText(
      item.label
        ? `Source: ${item.label}  -  Digitized for LHDN 7-year record keeping`
        : 'Digitized from original receipt image for LHDN 7-year record keeping',
      78
    );
    page.drawText(footerLeft, {
      x: PAGE_MARGIN_X,
      y: 13,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.45, 0.48, 0.54),
    });

    const pageNumText = `Page ${i + 1} of ${totalPages}`;
    const pageNumW = fontRegular.widthOfTextAtSize(pageNumText, 7.5);
    page.drawText(pageNumText, {
      x: A4_WIDTH_PT - PAGE_MARGIN_X - pageNumW,
      y: 13,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.45, 0.48, 0.54),
    });
  }

  return pdfDoc.save();
}

/**
 * Browser helper: normalizes any image File (JPG, PNG, WEBP, phone EXIF-rotated photos)
 * into clean upright JPEG bytes capped at 2000px on the long edge so pdf-lib embeds
 * it reliably with crisp readable text and reasonable file size.
 */
export async function normalizeImageFileForPdf(
  file: File,
  maxDimension = 2000,
  jpegQuality = 0.9
): Promise<ReceiptPdfImageInput> {
  // Prefer createImageBitmap (auto-respects EXIF orientation), with graceful <img> fallback
  // for WebKit/Safari builds that reject `{ imageOrientation: 'from-image' }` or certain ICC profiles.
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource | null = null;
  let cleanup: (() => void) | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        width = bitmap.width;
        height = bitmap.height;
        drawSource = bitmap;
        cleanup = () => bitmap.close();
      } catch {
        // Fall through to HTMLImageElement decoder below
      }
    }

    if (!drawSource) {
      const objectUrl = URL.createObjectURL(file);
      // Register cleanup immediately so blob URL is revoked even if img.onerror rejects
      cleanup = () => URL.revokeObjectURL(objectUrl);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not decode image: ${file.name}`));
        el.src = objectUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    }

    if (!width || !height) {
      throw new Error(`Invalid image dimensions: ${file.name}`);
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Fill pure white behind transparent PNGs/WEBPs so receipts never turn black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas!.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode receipt image'))),
        'image/jpeg',
        jpegQuality
      );
    });

    const buf = await blob.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      mime: 'image/jpeg',
      label: file.name,
    };
  } finally {
    cleanup?.();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Convert 1 or more browser image Files into a single ready-to-upload PDF File.
 */
export async function convertImageFilesToPdfFile(
  files: File[],
  meta?: ReceiptPdfMetadata
): Promise<File> {
  const normalized: ReceiptPdfImageInput[] = [];
  for (const f of files) {
    normalized.push(await normalizeImageFileForPdf(f));
  }
  const pdfBytes = await buildReceiptPdfBytes(normalized, meta);
  const filename = buildReceiptPdfFilename(meta);
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  return new File([copy], filename, { type: 'application/pdf' });
}
