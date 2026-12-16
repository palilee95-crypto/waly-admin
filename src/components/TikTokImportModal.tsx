import React, { useEffect, useRef, useState } from 'react';
import { X, Upload, CheckCircle2, FileSpreadsheet, Loader2 } from 'lucide-react';
import { pb } from '../lib/pocketbase';
import { parseTikTokWorkbookBuffer } from '../lib/tiktokCsvImport';
import type { ParsedTikTokRow, TikTokParseResult } from '../lib/tiktokCsvImport';
import { formatDate, formatMYR, writeAdminAudit } from '../lib/format';
import { useToast } from '../context/ToastContext';

interface TikTokImportModalProps {
  open: boolean;
  existingRefs: Set<string>;
  defaultAccountId: string;
  onClose: () => void;
  onImported: () => void;
}

export const TikTokImportModal: React.FC<TikTokImportModalProps> = ({
  open,
  existingRefs,
  defaultAccountId,
  onClose,
  onImported,
}) => {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [filename, setFilename] = useState('');
  const [parsed, setParsed] = useState<TikTokParseResult | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, importing, onClose]);

  if (!open) return null;

  const newRows: ParsedTikTokRow[] = (parsed?.rows || []).filter(
    (r) => !existingRefs.has(r.externalRef)
  );
  const duplicateCount = (parsed?.rows.length || 0) - newRows.length;
  const totalNewMyr = newRows.reduce((s, r) => s + r.amountMyr, 0);

  const handleFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const result = parseTikTokWorkbookBuffer(buf);
      setFilename(file.name);
      setParsed(result);
      if (result.rows.length === 0) {
        toast.warning('No settled rows found', 'Check that the export contains Order ID and Amount columns.');
      }
    } catch (err: any) {
      toast.error('Failed to read file', err?.message);
    }
  };

  const handleImport = async () => {
    if (!newRows.length) return;
    setImporting(true);
    setProgress({ done: 0, total: newRows.length });
    let created = 0;
    let failed = 0;
    let createdMyr = 0;

    for (let i = 0; i < newRows.length; i++) {
      const row = newRows[i];
      setProgress({ done: i + 1, total: newRows.length });
      try {
        await pb.collection('company_transactions').create(
          {
            txn_type: 'income',
            txn_date: row.txnDate,
            tax_year: row.taxYear,
            amount_myr: row.amountMyr,
            currency: 'MYR',
            vendor_or_payer: row.vendorOrPayer,
            description: row.description,
            category: 'stand_sales',
            coa_code: '4000',
            payment_method: 'tiktok_payout',
            account: defaultAccountId || '',
            source: 'tiktok_csv',
            external_ref: row.externalRef,
            invoice_number: row.invoiceNumber,
            tax_deductible: false,
            receipt_status: 'not_required',
          },
          { requestKey: null }
        );
        created += 1;
        createdMyr = Math.round((createdMyr + row.amountMyr) * 100) / 100;
      } catch {
        failed += 1;
      }
    }

    await writeAdminAudit({
      action: 'finance_import_tiktok_csv',
      targetType: 'company_transactions',
      summary: `Imported ${created} TikTok Shop orders (${formatMYR(createdMyr)}) from ${filename}`,
      details: { filename, created, failed, createdMyr, duplicatesSkipped: duplicateCount },
    });

    setImporting(false);
    if (failed === 0) {
      toast.success(`Imported ${created} TikTok Shop orders`, formatMYR(createdMyr));
    } else {
      toast.warning(`Imported ${created} orders (${formatMYR(createdMyr)}), ${failed} failed`);
    }
    setParsed(null);
    setFilename('');
    onImported();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-ink/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !importing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tiktok-import-title"
        className="w-full max-w-2xl bg-paper border border-black/[0.06] rounded-[28px] shadow-float overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between">
          <div>
            <h2 id="tiktok-import-title" className="font-display text-lg font-bold text-ink">
              Import TikTok Shop Orders / Settlements
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Upload your Seller Center CSV or XLSX export — duplicate Order IDs are skipped automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            aria-label="Close TikTok import modal"
            className="w-8 h-8 rounded-full bg-subtle hover:bg-hairline flex items-center justify-center text-ink-secondary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={importing}
            className="w-full rounded-2xl border-2 border-dashed border-hairline-strong hover:border-ink bg-canvas/70 p-7 flex flex-col items-center justify-center text-center transition-colors"
          >
            <FileSpreadsheet className="w-7 h-7 text-ink-secondary mb-2" />
            <p className="text-sm font-semibold text-ink">
              {filename ? filename : 'Choose TikTok Seller Center CSV or XLSX'}
            </p>
            <p className="text-xs text-ink-muted mt-1">
              Auto-detects Order ID, Date, Settlement / Order Amount, and skips cancelled orders.
            </p>
          </button>

          {parsed && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-canvas border border-hairline p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-ink-muted">New to Import</p>
                  <p className="font-display text-xl font-bold text-ink num mt-1">{newRows.length}</p>
                </div>
                <div className="rounded-xl bg-canvas border border-hairline p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-ink-muted">Already Imported</p>
                  <p className="font-display text-xl font-bold text-ink-secondary num mt-1">{duplicateCount}</p>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-emerald-800">Total Revenue</p>
                  <p className="font-display text-xl font-bold text-emerald-900 num mt-1">
                    {formatMYR(totalNewMyr)}
                  </p>
                </div>
              </div>

              {newRows.length > 0 && (
                <div className="rounded-xl border border-hairline overflow-hidden">
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-subtle text-ink-muted uppercase text-[10px] sticky top-0">
                        <tr>
                          <th className="text-left px-3 py-2 font-semibold">Date</th>
                          <th className="text-left px-3 py-2 font-semibold">Order / Payer</th>
                          <th className="text-right px-3 py-2 font-semibold">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {newRows.slice(0, 40).map((r) => (
                          <tr key={r.externalRef}>
                            <td className="px-3 py-2 num text-ink-secondary whitespace-nowrap">
                              {formatDate(r.txnDate)}
                            </td>
                            <td className="px-3 py-2">
                              <p className="font-medium text-ink truncate max-w-[260px]">{r.description}</p>
                              <p className="text-[11px] text-ink-muted font-mono">{r.invoiceNumber}</p>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-emerald-700 num whitespace-nowrap">
                              {formatMYR(r.amountMyr)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {newRows.length > 40 && (
                    <div className="px-3 py-2 bg-canvas border-t border-hairline text-[11px] text-ink-muted">
                      Showing first 40 of {newRows.length} new orders…
                    </div>
                  )}
                </div>
              )}

              {newRows.length === 0 && parsed.rows.length > 0 && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>All {parsed.rows.length} orders in this file are already in your ledger.</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-hairline bg-paper flex items-center justify-between">
          <span className="text-xs text-ink-muted">
            {importing ? `Importing ${progress.done} / ${progress.total}…` : 'Tagged under COA 4000 · Stand & Hardware Sales'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={importing} className="btn-secondary text-xs">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={importing || newRows.length === 0}
              className="btn-primary text-xs"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>{importing ? 'Importing…' : `Import ${newRows.length} Order${newRows.length === 1 ? '' : 's'}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
