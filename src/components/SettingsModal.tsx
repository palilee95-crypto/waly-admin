import React, { useEffect, useState } from 'react';
import {
  X,
  Building2,
  User,
  Sparkles,
  ShieldCheck,
  LogOut,
  Check,
  SlidersHorizontal,
} from 'lucide-react';
import {
  loadAdminSettings,
  saveAdminSettings,
} from '../lib/adminSettings';
import type { AdminEntitySettings, TaxFilingMode } from '../lib/adminSettings';
import { pb } from '../lib/pocketbase';
import { getEnvInfo } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { admin, logout } = useAuth();
  const toast = useToast();
  const env = getEnvInfo();

  const [form, setForm] = useState<AdminEntitySettings>(() => loadAdminSettings());
  const [ocrInfo, setOcrInfo] = useState<{ configured: boolean; model?: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setForm(loadAdminSettings());
    pb.send('/api/risev/admin/ocr-status', { method: 'GET', requestKey: null })
      .then((res: any) => {
        if (active) setOcrInfo({ configured: Boolean(res?.configured), model: res?.model });
      })
      .catch(() => {
        if (active) setOcrInfo({ configured: false });
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveAdminSettings(form);
    toast.success('Workspace settings saved', 'LHDN profile and alert thresholds updated.');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-[3px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-lg bg-paper rounded-[28px] shadow-float border border-black/[0.06] overflow-hidden max-h-[90vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-hairline flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-risev-soft flex items-center justify-center">
              <SlidersHorizontal className="w-5 h-5 text-risev-ink" />
            </div>
            <div>
              <h2 id="settings-modal-title" className="font-display text-lg font-bold text-ink">
                Workspace &amp; LHDN Settings
              </h2>
              <p className="text-xs text-ink-muted">
                Entity profile, Borang B defaults, and live system diagnostics
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-full bg-subtle hover:bg-hairline flex items-center justify-center text-ink-secondary transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="p-6 space-y-5 overflow-y-auto">
          {/* Entity & Tax Profile */}
          <div className="space-y-3.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
              Malaysia SSM &amp; LHDN Profile
            </p>

            <div>
              <label htmlFor="settings-biz-name" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Registered Business Name
              </label>
              <input
                id="settings-biz-name"
                type="text"
                value={form.businessName}
                onChange={(e) => setForm((p) => ({ ...p, businessName: e.target.value }))}
                placeholder="NIXTY DIGITAL"
                className="editorial-input text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="settings-ssm" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  SSM Registration No.
                </label>
                <input
                  id="settings-ssm"
                  type="text"
                  value={form.ssmNumber}
                  onChange={(e) => setForm((p) => ({ ...p, ssmNumber: e.target.value }))}
                  placeholder="202603217757 (003880191-P)"
                  className="editorial-input text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="settings-tin" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  LHDN Tax ID (TIN)
                </label>
                <input
                  id="settings-tin"
                  type="text"
                  value={form.taxIdTin}
                  onChange={(e) => setForm((p) => ({ ...p, taxIdTin: e.target.value }))}
                  placeholder="IG50269690070"
                  className="editorial-input text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Default LHDN Tax Mode
                </span>
                <div className="inline-flex w-full p-1 rounded-full bg-subtle border border-hairline">
                  {(
                    [
                      { id: 'borang_b' as TaxFilingMode, label: 'Borang B', icon: User },
                      { id: 'sdn_bhd' as TaxFilingMode, label: 'Sdn Bhd', icon: Building2 },
                    ]
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={form.defaultTaxMode === id}
                      onClick={() => setForm((p) => ({ ...p, defaultTaxMode: id }))}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-full text-xs font-semibold transition-all ${
                        form.defaultTaxMode === id
                          ? 'bg-risev-soft text-ink shadow-sm ring-1 ring-risev/60'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="settings-relief" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Default Personal Reliefs (MYR)
                </label>
                <input
                  id="settings-relief"
                  type="number"
                  min={0}
                  step={500}
                  value={form.defaultPersonalRelief}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      defaultPersonalRelief: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="editorial-input text-sm num"
                />
              </div>
            </div>

            <div>
              <label htmlFor="settings-stand-threshold" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Low Stand Inventory Bell Alert Threshold
              </label>
              <input
                id="settings-stand-threshold"
                type="number"
                min={0}
                step={10}
                value={form.lowStandThreshold}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    lowStandThreshold: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="editorial-input text-sm num w-36"
              />
            </div>
          </div>

          {/* Live System Status */}
          <div className="rounded-2xl bg-subtle/75 border border-hairline p-4 space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
              Connected Environment &amp; Services
            </p>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-ink-secondary flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                PocketBase API
              </span>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-mono text-[11px] text-ink-muted truncate max-w-[190px]">
                  {env.apiUrl}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    env.isStaging
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {env.isStaging ? 'STG' : 'PROD'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-ink-secondary flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                AI Receipt OCR
              </span>
              {ocrInfo === null ? (
                <span className="text-[11px] text-ink-muted">Checking…</span>
              ) : ocrInfo.configured ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-risev-soft text-risev-ink">
                  Active{ocrInfo.model ? ` · ${ocrInfo.model.split('/').pop()}` : ''}
                </span>
              ) : (
                <span className="text-[11px] text-ink-muted">Not configured</span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-hairline">
              <span className="text-ink-muted truncate">{admin?.email || 'Superuser'}</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  logout();
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" className="btn-primary text-xs px-5">
              <Check className="w-3.5 h-3.5" />
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
