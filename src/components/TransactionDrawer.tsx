import React, { useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import {
  X,
  Upload,
  Camera,
  Sparkles,
  FileText,
  ZoomIn,
  ZoomOut,
  ExternalLink,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
} from 'lucide-react';
import { pb } from '../lib/pocketbase';
import {
  CATEGORY_BY_ID,
  getCategoriesForType,
  PAYMENT_METHODS,
} from '../lib/financeCategories';
import type { ReceiptStatus, TxnType } from '../lib/financeCategories';
import { getPbFileUrl, sanitizeAmountInput, writeAdminAudit } from '../lib/format';
import { convertImageFilesToPdfFile } from '../lib/receiptPhotoPdf';
import { useToast } from '../context/ToastContext';

interface TransactionDrawerProps {
  open: boolean;
  record: any | null;
  defaultType?: TxnType;
  accounts: any[];
  ocrConfigured: boolean | null;
  onClose: () => void;
  onSaved: () => void;
}

async function fileToResizedDataUrl(file: File, maxDim = 1500): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const src = String(reader.result || '');
      if (!file.type.startsWith('image/')) {
        resolve(src);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export const TransactionDrawer: React.FC<TransactionDrawerProps> = ({
  open,
  record,
  defaultType = 'expense',
  accounts,
  ocrConfigured,
  onClose,
  onSaved,
}) => {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const isEdit = Boolean(record?.id);

  // Form state
  const [txnType, setTxnType] = useState<TxnType>(defaultType);
  const [txnDate, setTxnDate] = useState<string>(dayjs().format('YYYY-MM-DD'));
  const [amountMyr, setAmountMyr] = useState<string>('');
  const [currency, setCurrency] = useState<string>('MYR');
  const [originalAmount, setOriginalAmount] = useState<string>('');
  const [vendorOrPayer, setVendorOrPayer] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [category, setCategory] = useState<string>('software_cloud');
  const [coaCode, setCoaCode] = useState<string>('6200');
  const [paymentMethod, setPaymentMethod] = useState<string>('bank_transfer');
  const [accountId, setAccountId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState<string>('');
  const [taxDeductible, setTaxDeductible] = useState<boolean>(true);
  const [receiptStatus, setReceiptStatus] = useState<ReceiptStatus>('missing');
  const [notes, setNotes] = useState<string>('');
  const [ocrConfidence, setOcrConfidence] = useState<number>(0);
  const [ocrRaw, setOcrRaw] = useState<Record<string, unknown> | null>(null);

  // Attachments state
  const [existingFiles, setExistingFiles] = useState<string[]>([]);
  const [removedFiles, setRemovedFiles] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<Array<{ file: File; previewUrl: string }>>([]);
  const pendingFilesRef = useRef<Array<{ file: File; previewUrl: string }>>([]);
  pendingFilesRef.current = pendingFiles;
  const [fileToken, setFileToken] = useState<string>('');
  const [activePreviewIdx, setActivePreviewIdx] = useState<number>(0);
  const [zoomed, setZoomed] = useState<boolean>(false);
  const [dragging, setDragging] = useState<boolean>(false);
  const sessionIdRef = useRef<number>(0);

  // Action states
  const [saving, setSaving] = useState<boolean>(false);
  const [scanningOcr, setScanningOcr] = useState<boolean>(false);
  const [convertingPdf, setConvertingPdf] = useState<boolean>(false);
  const [autoConvertPdf, setAutoConvertPdf] = useState<boolean>(true);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Reset form when drawer opens / closes / record changes
  useEffect(() => {
    sessionIdRef.current += 1;
    if (!open) {
      setScanningOcr(false);
      setConvertingPdf(false);
      return;
    }
    setConfirmDelete(false);
    setZoomed(false);
    setActivePreviewIdx(0);
    setRemovedFiles([]);
    setPendingFiles((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });

    const defaultAcct = accounts.find((a) => a.account_type === 'bank')?.id || accounts[0]?.id || '';

    if (record?.id) {
      const tType = (record.txn_type as TxnType) || 'expense';
      setTxnType(tType);
      setTxnDate(String(record.txn_date || dayjs().format('YYYY-MM-DD')).slice(0, 10));
      setAmountMyr(record.amount_myr != null ? Number(record.amount_myr).toFixed(2) : '');
      setCurrency(record.currency || 'MYR');
      setOriginalAmount(record.original_amount ? String(record.original_amount) : '');
      setVendorOrPayer(record.vendor_or_payer || '');
      setDescription(record.description || '');
      setCategory(record.category || getCategoriesForType(tType)[0]?.id || '');
      setCoaCode(record.coa_code || CATEGORY_BY_ID[record.category]?.coaCode || '');
      setPaymentMethod(record.payment_method || 'bank_transfer');
      setAccountId(record.account || defaultAcct);
      setInvoiceNumber(record.invoice_number || '');
      setTaxDeductible(tType === 'expense' ? record.tax_deductible !== false : false);
      const files = Array.isArray(record.receipt_file)
        ? record.receipt_file
        : record.receipt_file
          ? [String(record.receipt_file)]
          : [];
      setExistingFiles(files);
      setReceiptStatus((record.receipt_status as ReceiptStatus) || (files.length ? 'attached' : 'missing'));
      setNotes(record.notes || '');
      setOcrConfidence(Number(record.ocr_confidence || 0));
      setOcrRaw(record.ocr_raw || null);
      setAutoConvertPdf(true);
    } else {
      const cats = getCategoriesForType(defaultType);
      const firstCat = cats[0];
      setTxnType(defaultType);
      setTxnDate(dayjs().format('YYYY-MM-DD'));
      setAmountMyr('');
      setCurrency('MYR');
      setOriginalAmount('');
      setVendorOrPayer('');
      setDescription('');
      setCategory(firstCat?.id || '');
      setCoaCode(firstCat?.coaCode || '');
      setPaymentMethod('bank_transfer');
      setAccountId(defaultAcct);
      setInvoiceNumber('');
      setTaxDeductible(defaultType === 'expense' ? Boolean(firstCat?.taxDeductible) : false);
      setExistingFiles([]);
      setReceiptStatus(defaultType === 'expense' ? 'missing' : 'not_required');
      setNotes('');
      setOcrConfidence(0);
      setOcrRaw(null);
      setAutoConvertPdf(true);
    }
  }, [open, record, defaultType, accounts]);

  // Fetch short-lived protected file token whenever an existing record with attachments opens
  useEffect(() => {
    if (!open || !record?.id || !existingFiles.length) {
      setFileToken('');
      return;
    }
    let active = true;
    pb.files
      .getToken({ requestKey: null })
      .then((tok) => {
        if (active) setFileToken(tok);
      })
      .catch(() => {
        if (active) setFileToken('');
      });
    return () => {
      active = false;
    };
  }, [open, record?.id, existingFiles.length]);

  // Cleanup remaining pending object URLs strictly on unmount (never on every pendingFiles change!)
  useEffect(() => {
    return () => {
      pendingFilesRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, []);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const categoriesForCurrentType = useMemo(() => getCategoriesForType(txnType), [txnType]);
  const selectedCategoryDef = CATEGORY_BY_ID[category];

  const handleTypeSwitch = (nextType: TxnType) => {
    setTxnType(nextType);
    const cats = getCategoriesForType(nextType);
    const first = cats[0];
    if (first) {
      setCategory(first.id);
      setCoaCode(first.coaCode);
      setTaxDeductible(nextType === 'expense' ? first.taxDeductible : false);
    }
    const totalFiles = existingFiles.length + pendingFiles.length;
    if (totalFiles === 0) {
      setReceiptStatus(nextType === 'expense' ? 'missing' : 'not_required');
    }
  };

  const handleCategoryChange = (nextCatId: string) => {
    setCategory(nextCatId);
    const def = CATEGORY_BY_ID[nextCatId];
    if (def) {
      setCoaCode(def.coaCode);
      if (txnType === 'expense') setTaxDeductible(def.taxDeductible);
    }
  };

  // Unified preview list (existing server files + newly added local files)
  const previewItems = useMemo(() => {
    const items: Array<{
      kind: 'existing' | 'pending';
      name: string;
      url: string;
      isPdf: boolean;
      file?: File;
    }> = [];

    if (record?.id) {
      for (const fname of existingFiles) {
        items.push({
          kind: 'existing',
          name: fname,
          url: getPbFileUrl(record, fname, fileToken ? { token: fileToken } : undefined),
          isPdf: fname.toLowerCase().endsWith('.pdf'),
        });
      }
    }
    for (const p of pendingFiles) {
      items.push({
        kind: 'pending',
        name: p.file.name,
        url: p.previewUrl,
        isPdf: p.file.type === 'application/pdf' || p.file.name.toLowerCase().endsWith('.pdf'),
        file: p.file,
      });
    }
    return items;
  }, [existingFiles, pendingFiles, record, fileToken]);

  const activePreview = previewItems[activePreviewIdx] || previewItems[0] || null;
  const imagePreviewItems = useMemo(
    () => previewItems.filter((item) => !item.isPdf),
    [previewItems]
  );
  const pendingImageItems = useMemo(
    () =>
      pendingFiles.filter(
        (p) => !(p.file.type === 'application/pdf' || p.file.name.toLowerCase().endsWith('.pdf'))
      ),
    [pendingFiles]
  );

  const addFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const currentCount = existingFiles.length + pendingFiles.length;
    const slotsLeft = Math.max(0, 3 - currentCount);
    if (slotsLeft === 0) {
      toast.warning('Max 3 files per entry', 'Remove an existing attachment first.');
      return;
    }

    const accepted: Array<{ file: File; previewUrl: string }> = [];
    for (const f of incoming.slice(0, slotsLeft)) {
      if (f.size > 15 * 1024 * 1024) {
        toast.error(`${f.name} is larger than 15 MB`);
        continue;
      }
      const okType =
        ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.type) ||
        /\.(jpe?g|png|webp|pdf)$/i.test(f.name);
      if (!okType) {
        toast.error(`Unsupported format: ${f.name}`, 'Use JPG, PNG, WEBP, or PDF.');
        continue;
      }
      accepted.push({ file: f, previewUrl: URL.createObjectURL(f) });
    }

    if (accepted.length) {
      setPendingFiles((prev) => {
        const next = [...prev, ...accepted];
        setActivePreviewIdx(existingFiles.length + next.length - 1);
        return next;
      });
      setReceiptStatus('attached');
    }
  };

  const removeActiveAttachment = () => {
    if (!activePreview) return;
    if (activePreview.kind === 'existing') {
      setExistingFiles((prev) => prev.filter((f) => f !== activePreview.name));
      setRemovedFiles((prev) => [...prev, activePreview.name]);
    } else {
      setPendingFiles((prev) => {
        const target = prev.find((p) => p.previewUrl === activePreview.url);
        if (target) URL.revokeObjectURL(target.previewUrl);
        return prev.filter((p) => p.previewUrl !== activePreview.url);
      });
    }
    setActivePreviewIdx(0);
    if (existingFiles.length + pendingFiles.length - 1 <= 0 && txnType === 'expense') {
      setReceiptStatus('missing');
    }
  };

  const handleRunOcr = async () => {
    if (!activePreview || activePreview.isPdf) {
      toast.info('AI OCR supports receipt photos (JPG / PNG / WEBP)');
      return;
    }
    if (scanningOcr || convertingPdf || saving) return;

    const session = sessionIdRef.current;
    setScanningOcr(true);
    try {
      let dataUrl = '';
      if (activePreview.kind === 'pending' && activePreview.file) {
        dataUrl = await fileToResizedDataUrl(activePreview.file);
      } else {
        const freshToken = record?.id
          ? await pb.files.getToken({ requestKey: null }).catch(() => fileToken)
          : fileToken;
        const fetchUrl =
          record?.id && freshToken
            ? getPbFileUrl(record, activePreview.name, { token: freshToken })
            : activePreview.url;
        const resp = await fetch(fetchUrl);
        if (!resp.ok) throw new Error(`Could not load stored receipt (HTTP ${resp.status})`);
        const blob = await resp.blob();
        const file = new File([blob], activePreview.name, { type: blob.type || 'image/jpeg' });
        dataUrl = await fileToResizedDataUrl(file);
      }

      const res: any = await pb.send('/api/risev/admin/ocr-receipt', {
        method: 'POST',
        body: { data_url: dataUrl, filename: activePreview.name },
        requestKey: null,
      });

      if (sessionIdRef.current !== session) return;

      if (!res?.ok || !res?.extracted) {
        throw new Error(res?.message || res?.error || 'OCR could not extract fields');
      }

      const ex = res.extracted;
      if (ex.txn_date) setTxnDate(String(ex.txn_date).slice(0, 10));
      if (ex.vendor_or_payer) setVendorOrPayer(String(ex.vendor_or_payer));
      if (ex.description) setDescription(String(ex.description));
      if (ex.invoice_number) setInvoiceNumber(String(ex.invoice_number));

      const detectedCur = String(ex.currency || 'MYR').toUpperCase();
      setCurrency(detectedCur);
      if (Number(ex.amount_myr) > 0) {
        setAmountMyr(Number(ex.amount_myr).toFixed(2));
      }
      if (detectedCur !== 'MYR' && Number(ex.original_amount) > 0) {
        setOriginalAmount(Number(ex.original_amount).toFixed(2));
      } else {
        setOriginalAmount('');
      }

      if (ex.category && CATEGORY_BY_ID[ex.category]) {
        const catDef = CATEGORY_BY_ID[ex.category];
        if (catDef.txnType === txnType) {
          setCategory(catDef.id);
          setCoaCode(ex.coa_code || catDef.coaCode);
          if (txnType === 'expense') {
            setTaxDeductible(ex.tax_deductible !== undefined ? Boolean(ex.tax_deductible) : catDef.taxDeductible);
          }
        }
      }

      setOcrConfidence(Number(ex.confidence || 0.8));
      setOcrRaw(ex);

      toast.success(
        'Receipt scanned with AI',
        detectedCur !== 'MYR'
          ? `Detected ${detectedCur} ${ex.original_amount || ex.amount_myr} — confirm exact RM billed on your bank statement.`
          : `Filled ${ex.vendor_or_payer || 'receipt'} (${Math.round(Number(ex.confidence || 0.8) * 100)}% confidence)`
      );
    } catch (err: any) {
      if (sessionIdRef.current !== session) return;
      const msg = err?.response?.message || err?.response?.error || err?.message || 'AI OCR failed';
      toast.error('AI OCR unavailable', msg);
    } finally {
      if (sessionIdRef.current === session) setScanningOcr(false);
    }
  };

  const handleConvertPhotosToPdf = async () => {
    if (imagePreviewItems.length === 0) {
      toast.info('No receipt photo to convert');
      return;
    }
    if (convertingPdf || scanningOcr || saving) return;

    const session = sessionIdRef.current;
    setConvertingPdf(true);
    try {
      const hasExistingImages = imagePreviewItems.some((item) => item.kind === 'existing');
      const freshToken =
        hasExistingImages && record?.id
          ? await pb.files.getToken({ requestKey: null })
          : fileToken;

      const filesToConvert: File[] = [];
      const existingNamesToReplace: string[] = [];
      const convertedPendingUrls = new Set<string>();

      for (const item of imagePreviewItems) {
        if (item.kind === 'pending' && item.file) {
          filesToConvert.push(item.file);
          convertedPendingUrls.add(item.url);
        } else {
          const fetchUrl =
            record?.id && freshToken
              ? getPbFileUrl(record, item.name, { token: freshToken })
              : item.url;
          const resp = await fetch(fetchUrl);
          if (!resp.ok) throw new Error(`Could not load ${item.name} (HTTP ${resp.status})`);
          const blob = await resp.blob();
          filesToConvert.push(
            new File([blob], item.name, { type: blob.type || 'image/jpeg' })
          );
          existingNamesToReplace.push(item.name);
        }
      }

      const pdfFile = await convertImageFilesToPdfFile(filesToConvert, {
        companyName: 'NIXTY DIGITAL',
        txnDate,
        vendorOrPayer,
        amountMyr,
        invoiceNumber,
        coaCode: coaCode.trim() || CATEGORY_BY_ID[category]?.coaCode || '',
      });

      // Abort cleanly if drawer closed or switched records while conversion ran
      if (sessionIdRef.current !== session) return;

      const pdfUrl = URL.createObjectURL(pdfFile);
      const remainingExistingCount = existingFiles.filter(
        (fname) => !existingNamesToReplace.includes(fname)
      ).length;

      // Revoke only the exact pending image URLs that were converted (outside state updater)
      const currentPending = pendingFilesRef.current;
      const keptPending = currentPending.filter((p) => !convertedPendingUrls.has(p.previewUrl));
      const revokedPending = currentPending.filter((p) => convertedPendingUrls.has(p.previewUrl));
      for (const p of revokedPending) {
        URL.revokeObjectURL(p.previewUrl);
      }

      if (existingNamesToReplace.length > 0) {
        setExistingFiles((prev) =>
          prev.filter((fname) => !existingNamesToReplace.includes(fname))
        );
        setRemovedFiles((prev) => [
          ...prev,
          ...existingNamesToReplace.filter((fname) => !prev.includes(fname)),
        ]);
      }

      const nextPending = [...keptPending, { file: pdfFile, previewUrl: pdfUrl }];
      setPendingFiles(nextPending);
      setActivePreviewIdx(remainingExistingCount + nextPending.length - 1);
      setZoomed(false);
      setReceiptStatus('attached');

      toast.success(
        filesToConvert.length > 1
          ? `Combined ${filesToConvert.length} photos into 1 A4 PDF`
          : 'Converted receipt photo to A4 PDF',
        pdfFile.name
      );
    } catch (err: any) {
      if (sessionIdRef.current !== session) return;
      toast.error('PDF conversion failed', err?.message || 'Could not convert receipt image.');
    } finally {
      if (sessionIdRef.current === session) setConvertingPdf(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || convertingPdf || scanningOcr || deleting) return;
    const numericAmt = Number(amountMyr);
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      toast.error('Enter a valid amount in MYR');
      return;
    }
    if (!vendorOrPayer.trim()) {
      toast.error(txnType === 'income' ? 'Enter payer name' : 'Enter vendor / supplier name');
      return;
    }
    if (!txnDate) {
      toast.error('Select a transaction date');
      return;
    }

    setSaving(true);
    try {
      const taxYear = Number(txnDate.slice(0, 4)) || dayjs().year();
      const totalFilesAfterSave = existingFiles.length + pendingFiles.length;
      const finalReceiptStatus: ReceiptStatus =
        totalFilesAfterSave > 0
          ? 'attached'
          : receiptStatus === 'attached'
            ? txnType === 'expense'
              ? 'missing'
              : 'not_required'
            : receiptStatus;

      const formData = new FormData();
      formData.append('txn_type', txnType);
      formData.append('txn_date', txnDate);
      formData.append('tax_year', String(taxYear));
      formData.append('amount_myr', numericAmt.toFixed(2));
      formData.append('currency', currency || 'MYR');
      if (currency !== 'MYR' && Number(originalAmount) > 0) {
        formData.append('original_amount', Number(originalAmount).toFixed(2));
      } else {
        formData.append('original_amount', '0');
      }
      formData.append('vendor_or_payer', vendorOrPayer.trim());
      formData.append('description', description.trim());
      formData.append('category', category);
      formData.append('coa_code', coaCode.trim() || CATEGORY_BY_ID[category]?.coaCode || '');
      formData.append('payment_method', paymentMethod);
      if (accountId) formData.append('account', accountId);
      formData.append('invoice_number', invoiceNumber.trim());
      formData.append('tax_deductible', String(txnType === 'expense' ? taxDeductible : false));
      formData.append('receipt_status', finalReceiptStatus);
      formData.append('notes', notes.trim());

      if (!isEdit) {
        formData.append('source', ocrRaw ? 'ocr_upload' : 'manual');
      }
      if (ocrConfidence > 0) {
        formData.append('ocr_confidence', String(ocrConfidence));
      }
      if (ocrRaw) {
        formData.append('ocr_raw', JSON.stringify(ocrRaw));
      }

      for (const removed of removedFiles) {
        formData.append('receipt_file-', removed);
      }

      let filesToUpload: File[] = pendingFiles.map((p) => p.file);
      if (autoConvertPdf && pendingImageItems.length > 0) {
        const keptPendingPdfs = pendingFiles
          .filter(
            (p) => p.file.type === 'application/pdf' || p.file.name.toLowerCase().endsWith('.pdf')
          )
          .map((p) => p.file);
        const generatedPdf = await convertImageFilesToPdfFile(
          pendingImageItems.map((p) => p.file),
          {
            companyName: 'NIXTY DIGITAL',
            txnDate,
            vendorOrPayer: vendorOrPayer.trim(),
            amountMyr: numericAmt.toFixed(2),
            invoiceNumber: invoiceNumber.trim(),
            coaCode: coaCode.trim() || CATEGORY_BY_ID[category]?.coaCode || '',
          }
        );
        filesToUpload = [...keptPendingPdfs, generatedPdf];
      }

      for (const f of filesToUpload) {
        formData.append('receipt_file', f);
      }

      if (isEdit && record?.id) {
        await pb.collection('company_transactions').update(record.id, formData, { requestKey: null });
        toast.success('Ledger entry updated');
      } else {
        const created = await pb.collection('company_transactions').create(formData, { requestKey: null });
        await writeAdminAudit({
          action: 'finance_create_txn',
          targetType: 'company_transactions',
          targetId: created.id,
          summary: `Logged ${txnType}: ${vendorOrPayer.trim()} (RM ${numericAmt.toFixed(2)})`,
          details: { txn_type: txnType, amount_myr: numericAmt, category, receipt_status: finalReceiptStatus },
        });
        toast.success('Entry saved to LHDN vault');
      }

      onSaved();
      onClose();
    } catch (err: any) {
      toast.error('Failed to save entry', err?.response?.message || err?.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!record?.id) return;
    setDeleting(true);
    try {
      await pb.collection('company_transactions').delete(record.id, { requestKey: null });
      await writeAdminAudit({
        action: 'finance_delete_txn',
        targetType: 'company_transactions',
        targetId: record.id,
        summary: `Deleted ${record.txn_type}: ${record.vendor_or_payer} (RM ${Number(record.amount_myr || 0).toFixed(2)})`,
      });
      toast.success('Transaction deleted');
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error('Delete failed', err?.message);
    } finally {
      setDeleting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-ink/40 backdrop-blur-[2px] flex justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit finance transaction' : 'New finance transaction'}
        className="w-full max-w-5xl bg-paper h-full shadow-drawer flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-4 shrink-0 bg-paper">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              {isEdit ? 'Edit Ledger Entry & Receipt' : 'New Ledger Entry & LHDN Receipt'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              7-year audit storage · Attach tax invoice, DuitNow slip, or supplier bill
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Split-Screen Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT PANE: Receipt Viewer + Drag-Drop + AI OCR */}
          <div className="lg:col-span-5 bg-subtle/70 border-b lg:border-b-0 lg:border-r border-hairline p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Receipt Vault ({previewItems.length}/3)
              </span>
              {activePreview && (
                <div className="flex items-center gap-1">
                  {!activePreview.isPdf && (
                    <button
                      type="button"
                      onClick={() => setZoomed((z) => !z)}
                      className="p-1.5 rounded-lg bg-paper border border-hairline text-ink-secondary hover:text-ink"
                      title={zoomed ? 'Reset zoom' : 'Zoom receipt'}
                    >
                      {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                    </button>
                  )}
                  <a
                    href={activePreview.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-paper border border-hairline text-ink-secondary hover:text-ink"
                    title="Open full size"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={removeActiveAttachment}
                    disabled={convertingPdf || saving}
                    className="p-1.5 rounded-lg bg-paper border border-hairline text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                    title="Remove this file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Preview / Dropzone Box */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (convertingPdf || saving) return;
                addFiles(e.dataTransfer.files);
              }}
              className={`relative rounded-2xl border-2 border-dashed transition-colors overflow-hidden flex flex-col items-center justify-center min-h-[280px] lg:min-h-[360px] ${
                dragging
                  ? 'border-risev bg-risev-soft/60'
                  : activePreview
                    ? 'border-hairline bg-paper'
                    : 'border-hairline-strong bg-paper/70'
              }`}
            >
              {activePreview ? (
                activePreview.isPdf ? (
                  <div className="w-full h-[360px] flex flex-col">
                    <iframe
                      src={activePreview.url}
                      title={activePreview.name}
                      className="w-full flex-1 border-0"
                    />
                    <div className="px-3 py-2 bg-canvas border-t border-hairline flex items-center gap-2 text-xs text-ink-secondary">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{activePreview.name}</span>
                    </div>
                  </div>
                ) : (
                  <div className="w-full h-[360px] overflow-auto flex items-center justify-center bg-[#F9F8F5] p-2">
                    <img
                      src={activePreview.url}
                      alt="Receipt preview"
                      onClick={() => setZoomed((z) => !z)}
                      className={`rounded-lg cursor-zoom-in transition-transform duration-200 ${
                        zoomed ? 'scale-150 origin-top cursor-zoom-out' : 'max-h-full max-w-full object-contain'
                      }`}
                    />
                  </div>
                )
              ) : (
                <div className="p-6 text-center max-w-xs">
                  <div className="w-12 h-12 rounded-2xl bg-subtle border border-hairline flex items-center justify-center mx-auto mb-3">
                    <Upload className="w-5 h-5 text-ink-secondary" />
                  </div>
                  <p className="text-sm font-semibold text-ink">Drop receipt or PDF invoice</p>
                  <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                    JPG, PNG, WEBP, or PDF up to 15 MB. Stored permanently in your LHDN vault.
                  </p>
                </div>
              )}
            </div>

            {/* Thumbnail switcher if multiple files */}
            {previewItems.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {previewItems.map((item, idx) => (
                  <button
                    key={`${item.kind}-${item.name}-${idx}`}
                    type="button"
                    aria-pressed={idx === activePreviewIdx}
                    onClick={() => {
                      setActivePreviewIdx(idx);
                      setZoomed(false);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border truncate max-w-[140px] ${
                      idx === activePreviewIdx
                        ? 'bg-ink text-white border-ink'
                        : 'bg-paper text-ink-secondary border-hairline hover:bg-canvas'
                    }`}
                  >
                    File {idx + 1}: {item.isPdf ? 'PDF' : 'Image'}
                  </button>
                ))}
              </div>
            )}

            {/* Upload + Camera + AI OCR Action Buttons */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={previewItems.length >= 3 || convertingPdf || saving}
                className="btn-secondary text-xs py-2.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Browse File</span>
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={previewItems.length >= 3 || convertingPdf || saving}
                className="btn-secondary text-xs py-2.5"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Snap Photo</span>
              </button>
            </div>

            {/* AI OCR & Photo-to-PDF Actions */}
            {(activePreview && !activePreview.isPdf) || imagePreviewItems.length > 0 ? (
              <div className="space-y-2">
                {activePreview && !activePreview.isPdf && (
                  <button
                    type="button"
                    onClick={handleRunOcr}
                    disabled={scanningOcr || convertingPdf || saving || ocrConfigured === false}
                    className="btn-dark w-full text-xs py-2.5"
                  >
                    {scanningOcr ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-risev" />
                    )}
                    <span>{scanningOcr ? 'Reading receipt with AI…' : 'Auto-Read Receipt (AI OCR)'}</span>
                  </button>
                )}

                {imagePreviewItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleConvertPhotosToPdf}
                    disabled={convertingPdf || scanningOcr || saving}
                    className="btn-secondary w-full text-xs py-2.5"
                  >
                    {convertingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-ink" />
                    )}
                    <span>
                      {convertingPdf
                        ? 'Building A4 PDF…'
                        : imagePreviewItems.length > 1
                          ? `Combine ${imagePreviewItems.length} Photos into 1 PDF`
                          : 'Convert Photo to PDF Now'}
                    </span>
                  </button>
                )}

                {pendingImageItems.length > 0 && (
                  <label
                    className={`flex items-start gap-2.5 rounded-xl bg-paper border border-hairline px-3 py-2.5 select-none ${
                      convertingPdf || saving ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={autoConvertPdf}
                      disabled={convertingPdf || saving}
                      onChange={(e) => setAutoConvertPdf(e.target.checked)}
                      className="mt-0.5 rounded border-hairline-strong accent-ink"
                    />
                    <span className="text-[11.5px] leading-snug text-ink-secondary">
                      <span className="font-semibold text-ink block">
                        Auto-convert photo{pendingImageItems.length > 1 ? 's' : ''} to A4 PDF on Save
                      </span>
                      Run AI OCR first, then Save archives {pendingImageItems.length > 1 ? 'them as 1 stamped' : 'it as a stamped'} LHDN PDF automatically.
                    </span>
                  </label>
                )}

                {ocrConfigured === false && activePreview && !activePreview.isPdf && (
                  <p className="text-[11px] text-ink-muted leading-relaxed flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      AI OCR is ready on the backend — add <code className="font-mono">OCR_API_KEY</code> to
                      VPS PocketBase env to activate 1-click scan.
                    </span>
                  </p>
                )}
              </div>
            ) : null}

            {ocrConfidence > 0 && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  AI extracted ({Math.round(ocrConfidence * 100)}% confidence) — verify amounts before saving.
                </span>
              </div>
            )}
          </div>

          {/* RIGHT PANE: Editorial Transaction Form */}
          <form id="txn-vault-form" onSubmit={handleSubmit} className="lg:col-span-7 p-6 space-y-5">
            {/* 3-Way Type Switch */}
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-2">Entry Type</label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-subtle border border-hairline">
                {(
                  [
                    { id: 'expense', label: 'Expense' },
                    { id: 'income', label: 'Income' },
                    { id: 'owner_draw', label: 'Owner Draw' },
                  ] as const
                ).map((tab) => {
                  const active = txnType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleTypeSwitch(tab.id)}
                      className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                        active
                          ? 'bg-paper text-ink shadow-sm border border-hairline/80'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              {txnType === 'owner_draw' && (
                <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Owner Drawings are tracked separately from business expenses so your LHDN P&amp;L stays
                    clean and audit-safe.
                  </span>
                </p>
              )}
            </div>

            {/* Date & Amount Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Transaction Date *
                </label>
                <input
                  type="date"
                  required
                  value={txnDate}
                  onChange={(e) => setTxnDate(e.target.value)}
                  className="editorial-input num"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Amount (MYR) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-ink-muted">
                    RM
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={amountMyr}
                    onChange={(e) => setAmountMyr(sanitizeAmountInput(e.target.value))}
                    placeholder="0.00"
                    className="editorial-input pl-10 font-semibold num"
                  />
                </div>
              </div>
            </div>

            {/* Foreign Currency Helper (e.g. USD Vercel/Cloudflare/AI bills) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Billed Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="editorial-select"
                >
                  <option value="MYR">MYR — Malaysian Ringgit</option>
                  <option value="USD">USD — US Dollar (Cloud / AI)</option>
                  <option value="SGD">SGD — Singapore Dollar</option>
                  <option value="CNY">CNY — Chinese Yuan (Suppliers)</option>
                </select>
              </div>

              {currency !== 'MYR' && (
                <div>
                  <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                    Original Amount ({currency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={originalAmount}
                    onChange={(e) => setOriginalAmount(sanitizeAmountInput(e.target.value))}
                    placeholder={`e.g. 20.00 ${currency}`}
                    className="editorial-input num"
                  />
                </div>
              )}

              <div className={currency === 'MYR' ? '' : 'sm:col-span-2'}>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  {txnType === 'income' ? 'Payer / Channel *' : 'Vendor / Supplier *'}
                </label>
                <input
                  type="text"
                  required
                  value={vendorOrPayer}
                  onChange={(e) => setVendorOrPayer(e.target.value)}
                  placeholder={
                    txnType === 'income'
                      ? 'e.g. TikTok Shop Payout / Kedai Kopi Ali'
                      : txnType === 'owner_draw'
                        ? 'e.g. Founder Personal Transfer'
                        : 'e.g. Vercel, J&T Express, Shopee Hardware Supplier'
                  }
                  className="editorial-input"
                />
              </div>
            </div>

            {/* Category + COA */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-9">
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  LHDN Category
                </label>
                <select
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="editorial-select"
                >
                  {categoriesForCurrentType.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.coaCode} · {c.label}
                    </option>
                  ))}
                </select>
                {selectedCategoryDef && (
                  <p className="text-[11px] text-ink-muted mt-1">{selectedCategoryDef.lhdnNote}</p>
                )}
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">COA Code</label>
                <input
                  type="text"
                  value={coaCode}
                  onChange={(e) => setCoaCode(e.target.value)}
                  placeholder="6100"
                  className="editorial-input font-mono text-xs"
                />
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short summary for accountant (e.g. 50x acrylic NFC stands batch #14)"
                className="editorial-input"
              />
            </div>

            {/* Payment Method, Account, Invoice Ref */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="editorial-select"
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm.id} value={pm.id}>
                      {pm.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Company Account
                </label>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="editorial-select"
                >
                  <option value="">Unassigned</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Invoice / Receipt No.
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="INV-2026-001"
                  className="editorial-input font-mono text-xs"
                />
              </div>
            </div>

            {/* LHDN Controls Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              {txnType === 'expense' && (
                <label className="flex items-start gap-3 p-3.5 rounded-xl bg-canvas border border-hairline cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxDeductible}
                    onChange={(e) => setTaxDeductible(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-hairline-strong accent-ink"
                  />
                  <div>
                    <span className="text-xs font-semibold text-ink block">LHDN Tax-Deductible</span>
                    <span className="text-[11px] text-ink-muted">
                      Include in allowable business expense total
                    </span>
                  </div>
                </label>
              )}

              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Receipt Compliance Status
                </label>
                <select
                  value={receiptStatus}
                  onChange={(e) => setReceiptStatus(e.target.value as ReceiptStatus)}
                  className="editorial-select"
                >
                  <option value="attached">Attached (Receipt in vault)</option>
                  <option value="missing">Missing (Needs receipt upload)</option>
                  <option value="not_required">Not Required (e.g. bank fee / auto payout)</option>
                </select>
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Audit Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any extra context for your future self or tax agent…"
                className="editorial-input resize-none"
              />
            </div>
          </form>
        </div>

        {/* Drawer Footer */}
        <div className="px-6 py-4 border-t border-hairline bg-paper flex items-center justify-between gap-3 shrink-0">
          <div>
            {isEdit && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="btn-ghost text-rose-600 hover:bg-rose-50 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            )}
            {isEdit && confirmDelete && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-rose-700">Delete permanently?</span>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="btn-danger text-xs py-1.5 px-3"
                >
                  {deleting ? 'Deleting…' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="btn-ghost text-xs py-1.5"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-secondary text-xs">
              Cancel
            </button>
            <button
              type="submit"
              form="txn-vault-form"
              disabled={saving || convertingPdf || scanningOcr || deleting}
              className="btn-primary text-xs px-5"
            >
              {saving ? 'Saving…' : convertingPdf ? 'Building PDF…' : isEdit ? 'Save Changes' : 'Save to Vault'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
