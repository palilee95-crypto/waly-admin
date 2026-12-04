import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Modal, Select, Space, Table, Tag, Tooltip, message } from 'antd';
import {
  CopyOutlined,
  ExportOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { pb } from '../../lib/pocketbase';
import { isDemoRecord, supportsIsDemoFilter } from '../../lib/demoFilter';

interface DemoStandRow {
  key: string;
  standNum: string;
  standOrder: number;
  code: string;
  persona: string;
  storeName: string;
  posPhone: string;
  posPassword: string;
  heroPhone: string;
  merchantId: string;
  pwaSlug: string;
  updatedAt: string;
  status: 'live' | 'code_only';
}

const PERSONA_DEFAULTS: Record<string, { label: string; store: string; color: string }> = {
  cafe: { label: 'Cafe', store: 'Kopi & Co.', color: 'gold' },
  barber: { label: 'Barbershop', store: 'Gaya Barbershop', color: 'geekblue' },
  salon: { label: 'Beauty Studio', store: 'Glow Studio', color: 'magenta' },
};

function parseRemark(remark: string): { standNum: string; standOrder: number; persona: string } {
  const m = /#(\d{1,3})(?:\s+(cafe|barber|salon))?/i.exec(remark || '');
  if (!m || !m[1]) return { standNum: '—', standOrder: 9999, persona: '' };
  const n = parseInt(m[1], 10);
  return {
    standNum: `#${String(n).padStart(3, '0')}`,
    standOrder: Number.isFinite(n) ? n : 9999,
    persona: (m[2] || '').toLowerCase(),
  };
}

export const DemoStandsList: React.FC = () => {
  const [rows, setRows] = useState<DemoStandRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [personaFilter, setPersonaFilter] = useState<string>('all');
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resettingAll, setResettingAll] = useState(false);

  const webBaseUrl = useMemo(() => {
    const base = String(pb.baseUrl || '');
    return base.includes('staging-api.') ? 'https://staging.risev.app' : 'https://risev.app';
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const hasCol = await supportsIsDemoFilter();
      const [codes, merchants] = await Promise.all([
        pb
          .collection('activation_codes')
          .getFullList({
            filter: 'code ~ "RSVD-" || plan = "affiliate_demo"',
            sort: 'created',
            requestKey: null,
          })
          .catch(() => []),
        pb
          .collection('merchants')
          .getFullList({
            filter: hasCol ? 'is_demo = true' : '',
            sort: 'created',
            requestKey: null,
          })
          .then((list) => list.filter(isDemoRecord))
          .catch(() => []),
      ]);

      const merchantById = new Map<string, any>();
      const merchantByStand = new Map<string, any>();
      merchants.forEach((m: any) => {
        merchantById.set(m.id, m);
        const stand = String(m?.metadata?.demo?.stand || '').trim();
        if (stand) merchantByStand.set(stand.padStart(3, '0'), m);
      });

      const usedMerchantIds = new Set<string>();
      const built: DemoStandRow[] = codes.map((c: any) => {
        const parsed = parseRemark(String(c.remark || ''));
        const digits = parsed.standNum.replace(/^#/, '');
        const linked =
          (c.redeemed_by && merchantById.get(c.redeemed_by)) ||
          (digits && merchantByStand.get(digits)) ||
          null;
        if (linked) usedMerchantIds.add(linked.id);

        const demoMeta = linked?.metadata?.demo || {};
        const personaKey = String(demoMeta.persona || parsed.persona || '').toLowerCase();
        const pInfo = PERSONA_DEFAULTS[personaKey];
        const standDigits = String(demoMeta.stand || digits || '').padStart(3, '0');
        const hasStand = /^\d{3}$/.test(standDigits);

        return {
          key: c.id,
          standNum: hasStand ? `#${standDigits}` : parsed.standNum,
          standOrder: hasStand ? parseInt(standDigits, 10) : parsed.standOrder,
          code: String(c.code || ''),
          persona: personaKey || 'cafe',
          storeName: String(linked?.name || pInfo?.store || 'Demo Store'),
          posPhone: hasStand ? `011-9900 0${standDigits}` : '—',
          posPassword: hasStand ? `RisevDemo${standDigits}` : '—',
          heroPhone: hasStand ? `011-9910 0${standDigits}` : '—',
          merchantId: linked?.id || '',
          pwaSlug: String(linked?.pwa_slug || ''),
          updatedAt: String(linked?.updated || c.updated || ''),
          status: linked ? 'live' : 'code_only',
        };
      });

      // Include any demo merchant not yet matched to an activation code
      merchants.forEach((m: any) => {
        if (usedMerchantIds.has(m.id)) return;
        const demoMeta = m?.metadata?.demo || {};
        const standDigits = String(demoMeta.stand || '').padStart(3, '0');
        const hasStand = /^\d{3}$/.test(standDigits);
        built.push({
          key: `merchant-${m.id}`,
          standNum: hasStand ? `#${standDigits}` : '—',
          standOrder: hasStand ? parseInt(standDigits, 10) : 9999,
          code: '—',
          persona: String(demoMeta.persona || 'cafe').toLowerCase(),
          storeName: String(m.name || 'Demo Store'),
          posPhone: hasStand ? `011-9900 0${standDigits}` : '—',
          posPassword: hasStand ? `RisevDemo${standDigits}` : '—',
          heroPhone: hasStand ? `011-9910 0${standDigits}` : '—',
          merchantId: m.id,
          pwaSlug: String(m.pwa_slug || ''),
          updatedAt: String(m.updated || ''),
          status: 'live',
        });
      });

      built.sort((a, b) => a.standOrder - b.standOrder || a.code.localeCompare(b.code));
      setRows(built);
    } catch (err: any) {
      message.error(err?.message || 'Failed to load demo stands');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`Copied ${label}`);
    } catch {
      message.error('Copy failed');
    }
  };

  const handleResetOne = async (row: DemoStandRow) => {
    if (!row.merchantId) return;
    setResettingId(row.merchantId);
    try {
      await pb.send('/api/risev/demo/reset', {
        method: 'POST',
        body: { merchant_id: row.merchantId },
        requestKey: null,
      });
      message.success(`Reset Stand ${row.standNum} (${row.storeName})`);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || `Failed to reset Stand ${row.standNum}`);
    } finally {
      setResettingId(null);
    }
  };

  const handleResetAll = () => {
    const liveRows = rows.filter((r) => r.merchantId);
    if (liveRows.length === 0) return;
    Modal.confirm({
      title: `Reset all ${liveRows.length} live demo stands?`,
      content:
        'Clears test sales, receipts, shifts, and vouchers across every demo stand and restores Amir back to 4/5 stamps.',
      okText: 'Reset All',
      okButtonProps: { danger: true },
      onOk: async () => {
        setResettingAll(true);
        let ok = 0;
        let failed = 0;
        for (const r of liveRows) {
          try {
            await pb.send('/api/risev/demo/reset', {
              method: 'POST',
              body: { merchant_id: r.merchantId },
              requestKey: null,
            });
            ok++;
          } catch {
            failed++;
          }
        }
        setResettingAll(false);
        if (failed === 0) {
          message.success(`Reset ${ok} demo stand(s)`);
        } else {
          message.warning(`Reset ${ok} stand(s), ${failed} failed`);
        }
        await loadData();
      },
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (personaFilter !== 'all' && r.persona !== personaFilter) return false;
      if (!q) return true;
      return (
        r.standNum.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.storeName.toLowerCase().includes(q) ||
        r.posPhone.toLowerCase().includes(q)
      );
    });
  }, [rows, search, personaFilter]);

  const stats = useMemo(() => {
    const live = rows.filter((r) => r.status === 'live').length;
    const cafe = rows.filter((r) => r.persona === 'cafe').length;
    const barber = rows.filter((r) => r.persona === 'barber').length;
    const salon = rows.filter((r) => r.persona === 'salon').length;
    return { total: rows.length, live, cafe, barber, salon };
  }, [rows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Demo Stands</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Isolated affiliate &amp; showcase demo stores (`is_demo = true`) — hidden from Customer Explore and real-merchant KPIs.
          </p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadData} loading={loading}>
            Refresh
          </Button>
          <Button
            type="primary"
            icon={<SyncOutlined spin={resettingAll} />}
            onClick={handleResetAll}
            loading={resettingAll}
            disabled={stats.live === 0}
          >
            Reset All ({stats.live})
          </Button>
        </Space>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Demo Stands</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{stats.total}</div>
          <div className="mt-1 text-xs text-slate-500">{stats.live} provisioned live</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cafe (Kopi &amp; Co.)</div>
          <div className="mt-1 text-2xl font-bold text-amber-600">{stats.cafe}</div>
          <div className="mt-1 text-xs text-slate-500">Stands #001–#040</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Barbershop (Gaya)</div>
          <div className="mt-1 text-2xl font-bold text-indigo-600">{stats.barber}</div>
          <div className="mt-1 text-xs text-slate-500">Stands #041–#075</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Studio (Glow)</div>
          <div className="mt-1 text-2xl font-bold text-pink-600">{stats.salon}</div>
          <div className="mt-1 text-xs text-slate-500">Stands #076–#100 · Auto-reset 4 AM</div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input
            prefix={<SearchOutlined className="text-slate-400" />}
            placeholder="Search stand #, RSVD code, store, or POS phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
            style={{ maxWidth: 340 }}
          />
          <Select
            value={personaFilter}
            onChange={setPersonaFilter}
            style={{ width: 180 }}
            options={[
              { value: 'all', label: 'All Personas' },
              { value: 'cafe', label: 'Cafe (Kopi & Co.)' },
              { value: 'barber', label: 'Barbershop (Gaya)' },
              { value: 'salon', label: 'Beauty Studio (Glow)' },
            ]}
          />
        </div>

        <Table<DemoStandRow>
          dataSource={filtered}
          loading={loading}
          rowKey="key"
          pagination={{ pageSize: 25, showSizeChanger: true }}
          scroll={{ x: 960 }}
          columns={[
            {
              title: 'Stand',
              dataIndex: 'standNum',
              width: 96,
              render: (val: string) => (
                <Tag color="gold" className="font-mono font-bold">
                  {val}
                </Tag>
              ),
            },
            {
              title: 'Store & Persona',
              key: 'store',
              render: (_, r) => {
                const p = PERSONA_DEFAULTS[r.persona] || { label: r.persona, color: 'default' };
                return (
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{r.storeName}</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <Tag color={p.color}>{p.label}</Tag>
                      {r.status === 'live' ? (
                        <Tag color="success">Live</Tag>
                      ) : (
                        <Tag color="default">Code Only</Tag>
                      )}
                    </div>
                  </div>
                );
              },
            },
            {
              title: 'Stand Code',
              dataIndex: 'code',
              render: (code: string) =>
                code && code !== '—' ? (
                  <Space size={4}>
                    <span className="font-mono text-xs font-semibold">{code}</span>
                    <Tooltip title="Copy code">
                      <Button
                        type="text"
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopy(code, 'stand code')}
                      />
                    </Tooltip>
                  </Space>
                ) : (
                  '—'
                ),
            },
            {
              title: 'POS Login (Phone / Password)',
              key: 'login',
              render: (_, r) => (
                <div className="font-mono text-xs">
                  <div className="flex items-center gap-1">
                    <span className="font-semibold text-slate-900 dark:text-white">{r.posPhone}</span>
                    {r.posPhone !== '—' && (
                      <Button
                        type="text"
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopy(r.posPhone, 'POS phone')}
                      />
                    )}
                  </div>
                  <div className="flex items-center gap-1 text-slate-500">
                    <span>{r.posPassword}</span>
                    {r.posPassword !== '—' && (
                      <Button
                        type="text"
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopy(r.posPassword, 'password')}
                      />
                    )}
                  </div>
                </div>
              ),
            },
            {
              title: 'Test Customer (Amir)',
              dataIndex: 'heroPhone',
              render: (phone: string) => <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{phone}</span>,
            },
            {
              title: 'Updated',
              dataIndex: 'updatedAt',
              width: 130,
              render: (v: string) => (v ? <span className="text-xs text-slate-500">{dayjs(v).format('DD MMM HH:mm')}</span> : '—'),
            },
            {
              title: 'Actions',
              key: 'actions',
              fixed: 'right',
              width: 210,
              render: (_, r) => (
                <Space size={6}>
                  {r.code && r.code !== '—' && (
                    <Tooltip title="Open /nfc tap page">
                      <Button
                        size="small"
                        icon={<ExportOutlined />}
                        href={`${webBaseUrl}/nfc?c=${encodeURIComponent(r.code)}`}
                        target="_blank"
                      >
                        NFC
                      </Button>
                    </Tooltip>
                  )}
                  {r.pwaSlug && (
                    <Tooltip title="Open booking page">
                      <Button
                        size="small"
                        href={`${webBaseUrl}/b/${encodeURIComponent(r.pwaSlug)}`}
                        target="_blank"
                      >
                        Book
                      </Button>
                    </Tooltip>
                  )}
                  <Button
                    size="small"
                    type="primary"
                    ghost
                    icon={<SyncOutlined spin={resettingId === r.merchantId} />}
                    disabled={!r.merchantId}
                    loading={resettingId === r.merchantId}
                    onClick={() => handleResetOne(r)}
                  >
                    Reset
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
};
