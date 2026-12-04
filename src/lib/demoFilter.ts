import { pb } from './pocketbase';

/**
 * Maps each PocketBase collection to the filter field that identifies demo
 * rows. Used by `risevDataProvider` and direct PB queries to keep the 100
 * affiliate showcase demo stands (`is_demo = true`) separated from real
 * merchants, users, KPIs, and financial reports.
 */
export const DEMO_EXCLUSION_FIELD: Record<string, string> = {
  merchants: 'is_demo',
  users: 'is_demo',
  transactions: 'merchant.is_demo',
  loyalty_cards: 'merchant.is_demo',
  subscriptions: 'merchant.is_demo',
  rewards: 'merchant.is_demo',
  fraud_flags: 'merchant.is_demo',
  vouchers: 'reward.merchant.is_demo',
  service_bookings: 'merchant.is_demo',
  store_feedbacks: 'merchant.is_demo',
};

export function demoExclusionField(resource: string): string | null {
  return DEMO_EXCLUSION_FIELD[resource] || null;
}

export function appendNonDemoFilter(baseFilter: string, field: string, supported: boolean): string {
  if (!supported || !field) return baseFilter;
  const clause = `${field} != true`;
  const trimmed = baseFilter.trim();
  if (!trimmed) return clause;
  return `(${trimmed}) && ${clause}`;
}

export function isDemoRecord(rec: any): boolean {
  if (!rec || typeof rec !== 'object') return false;
  if (rec.is_demo === true) return true;
  if (rec.metadata && typeof rec.metadata === 'object' && rec.metadata.is_demo === true) return true;
  return false;
}

let cachedSupport: boolean | null = null;
let inflightProbe: Promise<boolean> | null = null;

/**
 * Probes once whether the connected PocketBase server has the `is_demo` column
 * from migration `1793000088`. Fails gracefully to `false` on older servers so
 * Admin Portal never throws 400 Invalid Filter during rolling deploys.
 */
export async function supportsIsDemoFilter(): Promise<boolean> {
  if (cachedSupport !== null) return cachedSupport;
  if (!inflightProbe) {
    inflightProbe = pb
      .collection('merchants')
      .getList(1, 1, { filter: 'is_demo != true', fields: 'id', requestKey: null })
      .then(() => {
        cachedSupport = true;
        return true;
      })
      .catch(() => {
        cachedSupport = false;
        return false;
      })
      .finally(() => {
        inflightProbe = null;
      });
  }
  return inflightProbe;
}

export function resetIsDemoSupportCache(): void {
  cachedSupport = null;
  inflightProbe = null;
}
