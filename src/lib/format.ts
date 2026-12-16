import dayjs from 'dayjs';
import { pb } from './pocketbase';

export function formatMYR(amount: number | string | null | undefined, opts?: { signed?: boolean; compact?: boolean }): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return 'RM 0.00';

  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : opts?.signed && n > 0 ? '+' : '';

  if (opts?.compact && abs >= 1_000_000) {
    return `${sign}RM ${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (opts?.compact && abs >= 10_000) {
    return `${sign}RM ${(abs / 1_000).toFixed(1)}k`;
  }

  return `${sign}RM ${abs.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDate(value: string | Date | null | undefined, fmt = 'DD MMM YYYY'): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(fmt) : String(value);
}

export function formatDateTime(value: string | Date | null | undefined): string {
  return formatDate(value, 'DD MMM YYYY, HH:mm');
}

export function getEnvInfo(): { isStaging: boolean; label: 'STAGING' | 'PRODUCTION'; apiUrl: string; webBaseUrl: string } {
  const apiUrl = String(pb.baseUrl || '').replace(/\/$/, '');
  const isStaging = apiUrl.includes('staging') || apiUrl.includes('localhost') || apiUrl.includes('127.0.0.1');
  return {
    isStaging,
    label: isStaging ? 'STAGING' : 'PRODUCTION',
    apiUrl,
    webBaseUrl: isStaging ? 'https://staging.risev.app' : 'https://risev.app',
  };
}

export function getPbFileUrl(
  record: { id: string; collectionId?: string; collectionName?: string },
  filename: string,
  opts?: { thumb?: string; token?: string }
): string {
  if (!record?.id || !filename) return '';
  const queryParams: Record<string, string> = {};
  if (opts?.thumb) queryParams.thumb = opts.thumb;
  if (opts?.token) queryParams.token = opts.token;
  return pb.files.getUrl(record as any, filename, Object.keys(queryParams).length ? queryParams : undefined);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 500);
}

export async function writeAdminAudit(params: {
  action: string;
  targetType: string;
  targetId?: string;
  summary: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    const actor = String((pb.authStore.model as any)?.email || 'superuser');
    await pb.collection('admin_audit_logs').create(
      {
        actor_email: actor,
        action: params.action,
        target_type: params.targetType,
        target_id: params.targetId || '',
        summary: params.summary,
        details: params.details || {},
      },
      { requestKey: null }
    );
  } catch (err) {
    // Audit logging should never crash the user's primary workflow
    console.warn('[admin_audit_logs] write skipped:', err);
  }
}

export function sanitizeAmountInput(raw: string): string {
  // Strip thousand separators (commas/spaces) and keep digits + single decimal point
  const cleaned = String(raw || '').replace(/[,\s]/g, '').replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}
