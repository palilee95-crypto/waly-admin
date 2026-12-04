import React, { useState, useEffect, useRef } from 'react';
import { useTable, useUpdate } from '@refinedev/core';
import { Modal, Form, Input, Select, Button, message, Pagination, Popconfirm } from 'antd';
import { useNavigate } from 'react-router-dom';
import { pb } from '../../lib/pocketbase';
import { appendNonDemoFilter, supportsIsDemoFilter } from '../../lib/demoFilter';

const getPlanInfo = (sub: any) => {
  if (!sub) {
    return {
      planName: 'No Plan',
      badgeLabel: 'NO PLAN',
      badgeStyle: 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/20',
      icon: 'radio_button_unchecked',
      status: 'none',
      statusLabel: 'No Plan',
      statusBadgeStyle: 'bg-slate-100 dark:bg-white/10 text-slate-500 border-slate-200 dark:border-white/10',
      isUnlimited: false,
    };
  }

  const rawPlan = String(sub.plan || '').toLowerCase();
  const rawStatus = String(sub.status || '').toLowerCase();

  let planName = 'Stand Bundle';
  let badgeLabel = 'STAND BUNDLE';
  let badgeStyle = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  let icon = 'inventory_2';
  let isUnlimited = false;

  if (rawPlan === 'pro') {
    planName = 'Pro';
    badgeLabel = 'PRO ⚡';
    badgeStyle = 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30';
    icon = 'bolt';
    isUnlimited = true;
  } else if (rawPlan === 'business') {
    planName = 'Business';
    badgeLabel = 'BUSINESS 💼';
    badgeStyle = 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30';
    icon = 'domain';
    isUnlimited = true;
  } else if (rawPlan === 'starter') {
    planName = 'Starter';
    badgeLabel = 'STARTER 🌱';
    badgeStyle = 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30';
    icon = 'rocket_launch';
    isUnlimited = false;
  } else if (rawPlan === 'stand_bundle') {
    planName = 'Stand Bundle';
    badgeLabel = 'STAND BUNDLE';
    badgeStyle = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    icon = 'inventory_2';
    isUnlimited = false;
  } else if (rawPlan) {
    planName = rawPlan.replace('_', ' ');
    badgeLabel = rawPlan.replace('_', ' ').toUpperCase();
  }

  let statusLabel = rawStatus.toUpperCase();
  let statusBadgeStyle = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';

  if (rawStatus === 'trialing') {
    statusLabel = 'TRIAL';
    statusBadgeStyle = 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  } else if (rawStatus === 'canceled' || rawStatus === 'expired') {
    statusLabel = 'EXPIRED';
    statusBadgeStyle = 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30';
  } else if (rawStatus === 'active') {
    statusLabel = 'ACTIVE';
    statusBadgeStyle = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
  }

  return {
    planName,
    badgeLabel,
    badgeStyle,
    icon,
    status: rawStatus,
    statusLabel,
    statusBadgeStyle,
    isUnlimited,
  };
};

export const UserList: React.FC = () => {
  const navigate = useNavigate();
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [adjustmentForm] = Form.useForm();

  // Search values state
  const [searchName, setSearchName] = useState('');
  const [searchRole, setSearchRole] = useState('all');

  // Summary counts for tabs
  const [roleCounts, setRoleCounts] = useState<{ all: number; customer: number; merchant: number }>({
    all: 0,
    customer: 0,
    merchant: 0,
  });

  // Merchant filter state
  const [selectedMerchantId, setSelectedMerchantId] = useState<string | null>(null);
  const [merchants, setMerchants] = useState<any[]>([]);
  const [loadingMerchants, setLoadingMerchants] = useState(false);
  const [merchantCards, setMerchantCards] = useState<any[]>([]);
  const [loadingMerchantCards, setLoadingMerchantCards] = useState(false);
  const [subByMerchant, setSubByMerchant] = useState<Record<string, any>>({});
  const [merchantById, setMerchantById] = useState<Record<string, any>>({});
  const [merchantByOwner, setMerchantByOwner] = useState<Record<string, any>>({});

  // Fetch users from pocketbase
  const { 
    tableQueryResult, 
    setFilters,
    current,
    setCurrent,
    pageSize,
    setPageSize
  } = useTable<any>({
    resource: 'users',
    pagination: { pageSize: 24 },
    sorters: {
      initial: [{ field: 'created', order: 'desc' }]
    },
    syncWithLocation: false, // Disable syncing to URL query params to prevent Vite URI malformed crashes from trailing wildcard (%) characters
  });

  const { mutate: updateUser } = useUpdate();
  const isFirstRender = useRef(true);

  // Load summary user counts for tabs on mount
  useEffect(() => {
    const fetchCounts = async () => {
      try {
        const hasDemoCol = await supportsIsDemoFilter();
        const [allRes, custRes, merchRes] = await Promise.all([
          pb.collection('users').getList(1, 1, {
            filter: appendNonDemoFilter('', 'is_demo', hasDemoCol),
            requestKey: null,
          }),
          pb.collection('users').getList(1, 1, {
            filter: appendNonDemoFilter('role = "customer"', 'is_demo', hasDemoCol),
            requestKey: null,
          }),
          pb.collection('users').getList(1, 1, {
            filter: appendNonDemoFilter('role = "merchant"', 'is_demo', hasDemoCol),
            requestKey: null,
          }),
        ]);
        setRoleCounts({
          all: allRes.totalItems,
          customer: custRes.totalItems,
          merchant: merchRes.totalItems,
        });
      } catch (err) {
        console.warn('Failed to fetch user role counts:', err);
      }
    };
    fetchCounts();
  }, []);

  // Load merchants list and subscriptions mapping
  useEffect(() => {
    const fetchMerchantsAndSubs = async () => {
      try {
        setLoadingMerchants(true);
        const hasDemoCol = await supportsIsDemoFilter();
        const [merchantRecords, subRecords] = await Promise.all([
          pb.collection('merchants').getFullList({
            filter: appendNonDemoFilter('', 'is_demo', hasDemoCol),
            sort: 'name',
            fields: 'id,name,status,category,owner',
            requestKey: null,
          }),
          pb.collection('subscriptions').getFullList({
            filter: appendNonDemoFilter('', 'merchant.is_demo', hasDemoCol),
            sort: '-created',
            requestKey: null,
          }),
        ]);
        setMerchants(merchantRecords);

        const byId: Record<string, any> = {};
        const ownerMap: Record<string, any> = {};
        merchantRecords.forEach((m: any) => {
          byId[m.id] = m;
          if (m.owner) {
            ownerMap[m.owner] = m;
          }
        });
        setMerchantById(byId);
        setMerchantByOwner(ownerMap);

        const sMap: Record<string, any> = {};
        subRecords.forEach((s: any) => {
          if (!s.merchant) return;
          const existing = sMap[s.merchant];
          if (!existing || (existing.status !== 'active' && s.status === 'active')) {
            sMap[s.merchant] = s;
          }
        });
        setSubByMerchant(sMap);
      } catch (err) {
        console.warn('Failed to fetch merchants and subscriptions for user list:', err);
      } finally {
        setLoadingMerchants(false);
      }
    };
    fetchMerchantsAndSubs();
  }, []);

  // Fetch loyalty cards and customer details when a merchant is selected
  const fetchMerchantCards = async (merchantId: string) => {
    try {
      setLoadingMerchantCards(true);
      const records = await pb.collection('loyalty_cards').getFullList({
        filter: `merchant = "${merchantId}"`,
        expand: 'customer,program,merchant',
        sort: '-created',
        requestKey: null,
      });
      // Filter out any orphaned cards where customer record was deleted
      const validCards = records.filter((r: any) => r.expand?.customer);
      setMerchantCards(validCards);
    } catch (err) {
      console.warn('Failed to fetch loyalty cards for merchant:', err);
      message.error('Failed to load customers for selected merchant.');
    } finally {
      setLoadingMerchantCards(false);
    }
  };

  useEffect(() => {
    if (selectedMerchantId) {
      fetchMerchantCards(selectedMerchantId);
    } else {
      setMerchantCards([]);
    }
  }, [selectedMerchantId]);

  // Helper to build active filters for PocketBase
  const buildActiveFilters = (queryStr: string, roleStr: string) => {
    const activeFilters: any[] = [];
    const query = queryStr.trim();

    if (query) {
      const rawDigits = query.replace(/\D/g, '');
      const phoneVariants: string[] = [];

      if (rawDigits.length >= 3) {
        if (rawDigits.startsWith('0')) {
          phoneVariants.push('60' + rawDigits.slice(1));
          phoneVariants.push(rawDigits.slice(1));
        } else if (rawDigits.startsWith('60')) {
          phoneVariants.push(rawDigits);
          phoneVariants.push(rawDigits.slice(2));
        } else {
          phoneVariants.push(rawDigits);
        }
      }

      const orConditions: any[] = [
        { field: 'name', operator: 'contains', value: query },
      ];

      for (const variant of phoneVariants) {
        if (variant && variant.length >= 3 && !orConditions.some((c: any) => c.value === variant)) {
          orConditions.push({ field: 'phone', operator: 'contains', value: variant });
        }
      }

      if (orConditions.length === 1) {
        activeFilters.push(orConditions[0]);
      } else {
        activeFilters.push({
          operator: 'or',
          value: orConditions,
        });
      }
    }

    if (roleStr && roleStr !== 'all') {
      activeFilters.push({ field: 'role', operator: 'eq', value: roleStr });
    }

    return activeFilters;
  };

  // Perform search automatically when typing (with a short 250ms debounce)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (selectedMerchantId) {
      // In merchant filter mode, client-side filtering handles searchName
      return;
    }
    const handler = setTimeout(() => {
      setCurrent(1);
      setFilters(buildActiveFilters(searchName, searchRole), 'replace');
    }, 250);

    return () => clearTimeout(handler);
  }, [searchName, searchRole, selectedMerchantId]);

  // Handle immediate search / clear on Enter keydown
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (selectedMerchantId) return;
      setCurrent(1);
      setFilters(buildActiveFilters(searchName, searchRole), 'replace');
    }
  };

  const handleToggleStatus = (user: any) => {
    const newStatus = user.status === 'suspended' ? 'active' : 'suspended';
    Modal.confirm({
      title: `${newStatus === 'suspended' ? 'Suspend' : 'Activate'} User Account`,
      content: `Are you sure you want to ${newStatus === 'suspended' ? 'suspend' : 'activate'} the account for ${user.name}?`,
      okText: newStatus === 'suspended' ? 'Suspend' : 'Activate',
      okButtonProps: { danger: newStatus === 'suspended', style: { border: 'none' } },
      onOk: () => {
        updateUser({
          resource: 'users',
          id: user.id,
          values: { status: newStatus },
          successNotification: () => {
            message.success(`User ${user.name} status updated to ${newStatus}`);
            if (selectedMerchantId) {
              setMerchantCards((prev) =>
                prev.map((c) =>
                  c.expand?.customer?.id === user.id
                    ? { ...c, expand: { ...c.expand, customer: { ...c.expand.customer, status: newStatus } } }
                    : c
                )
              );
            }
            return {
              message: 'Status Updated',
              description: `User account is now ${newStatus}.`,
              type: 'success',
            };
          },
        });
      },
    });
  };

  const handleHardDelete = async (user: any) => {
    try {
      setDeletingUserId(user.id);
      const res = await pb.send<{ success: boolean; message: string }>('/api/risev/admin/users/delete', {
        method: 'POST',
        body: { userId: user.id },
      });
      message.success(res?.message || `User ${user.name} and all related data have been deleted.`);
      if (selectedMerchantId) {
        setMerchantCards((prev) => prev.filter((c) => c.expand?.customer?.id !== user.id));
      }
      tableQueryResult.refetch();
    } catch (err: any) {
      console.error('[ADMIN DELETE USER ERROR]', err);
      message.error(err?.data?.message || err?.message || 'Failed to delete user account.');
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleAdjustPointsClick = (user: any) => {
    setSelectedUser(user);
    setIsAdjustmentModalOpen(true);
    adjustmentForm.resetFields();
  };

  const handleAdjustmentSubmit = (values: any) => {
    if (!selectedUser) return;
    
    // In a real application, we would create a transaction record and update the user's total points.
    // For this simulation, we update the user's total_points in PocketBase directly.
    const pointDifference = values.type === 'credit' ? Number(values.points) : -Number(values.points);
    const newPoints = (selectedUser.total_points || 0) + pointDifference;

    updateUser({
      resource: 'users',
      id: selectedUser.id,
      values: { total_points: newPoints },
      successNotification: () => {
        message.success(`Points adjusted for ${selectedUser.name}. New balance: ${newPoints}`);
        if (selectedMerchantId) {
          setMerchantCards((prev) =>
            prev.map((c) =>
              c.expand?.customer?.id === selectedUser.id
                ? { ...c, expand: { ...c.expand, customer: { ...c.expand.customer, total_points: newPoints } } }
                : c
            )
          );
        }
        return {
          message: 'Points Adjusted',
          description: `Credited/debited points successfully.`,
          type: 'success',
        };
      },
    });

    setIsAdjustmentModalOpen(false);
  };

  const users = tableQueryResult?.data?.data || [];
  const selectedMerchant = merchants.find((m) => m.id === selectedMerchantId);

  // Filter merchant cards by search query
  const filteredMerchantCards = merchantCards.filter((card) => {
    const cust = card.expand?.customer;
    if (!cust) return false;
    const query = searchName.trim().toLowerCase();
    if (!query) return true;
    const nameMatch = (cust.name || '').toLowerCase().includes(query);
    const rawDigits = query.replace(/\D/g, '');
    const custPhoneDigits = (cust.phone || '').replace(/\D/g, '');
    const phoneMatch =
      (cust.phone || '').toLowerCase().includes(query) ||
      (rawDigits.length >= 3 && custPhoneDigits.includes(rawDigits));
    return nameMatch || phoneMatch;
  });

  return (
    <div className="flex flex-col gap-0 text-left w-full pb-10 overflow-x-hidden">
      
      {/* 1. Forest Green Hero Header */}
      <section className="relative z-10 bg-gradient-to-b from-[#002d1e] via-[#003825] to-[#1a4333] text-white pt-14 sm:pt-16 pt-[max(3.5rem,calc(env(safe-area-inset-top)+1.5rem))] pb-24 sm:pb-28 rounded-none w-full px-5 sm:px-8">
        <div className="max-w-[1100px] mx-auto flex flex-col items-center text-center relative">
          
          <span className="inline-flex items-center gap-1.5 bg-[#6bfe9c]/15 text-[#6bfe9c] text-[11px] font-black uppercase tracking-widest px-3.5 py-1 rounded-full border border-[#6bfe9c]/30 mb-3 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-[#6bfe9c] animate-pulse"></span>
            risev NETWORK ACCOUNTS
          </span>

          <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight mb-2">
            User Management
          </h1>
          
          <p className="text-xs sm:text-sm text-[#85af9b] max-w-md font-medium leading-relaxed">
            Search customer profiles, inspect points balances, filter customers per merchant, adjust points, and manage account statuses.
          </p>

        </div>
      </section>

      {/* 2. Main Content Canvas */}
      <div className="relative z-20 bg-[#fcf9f8] dark:bg-[#00150e] pt-0 pb-28">
        <div className="max-w-[1100px] mx-auto w-full px-3 sm:px-6">
          
          {/* Main Bento Container (Overlapping Hero) */}
          <div className="-mt-16 relative z-30 bg-surface-container-lowest dark:bg-[#002518] rounded-[2rem] p-5 sm:p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-surface-variant dark:border-[#004d30]">
            
            {/* Toolbar: Unified Search, Merchant Filter & Role Tabs */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-surface-variant dark:border-white/10">
              
              {/* Left Side: Role Filter Tabs OR Active Merchant Indicator */}
              {selectedMerchantId ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="px-3.5 py-1.5 rounded-2xl text-xs font-black bg-[#006d37] text-white flex items-center gap-2 shadow-sm">
                    <span className="material-symbols-outlined text-sm">storefront</span>
                    <span className="truncate max-w-[220px]">{selectedMerchant?.name || 'Merchant'}</span>
                    <span className="bg-white/20 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">
                      {filteredMerchantCards.length} {filteredMerchantCards.length === 1 ? 'Customer' : 'Customers'}
                    </span>
                  </div>
                  <button
                    onClick={() => setSelectedMerchantId(null)}
                    className="px-3 py-1.5 rounded-2xl text-xs font-bold bg-[#f8faf9] dark:bg-[#001f15] text-slate-600 dark:text-[#85af9b] border border-slate-200 dark:border-[#004d30] hover:text-red-600 hover:border-red-400 transition-all cursor-pointer flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-sm">close</span>
                    <span>Clear Filter</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
                  <button
                    onClick={() => {
                      setSearchRole('all');
                      setCurrent(1);
                    }}
                    className={`px-4 py-2 rounded-2xl text-xs font-black transition-all border cursor-pointer whitespace-nowrap ${
                      searchRole === 'all'
                        ? 'bg-[#006d37] text-white border-[#006d37] shadow-md'
                        : 'bg-[#f8faf9] dark:bg-[#001f15] text-slate-600 dark:text-[#85af9b] border-slate-200 dark:border-[#004d30] hover:text-slate-900'
                    }`}
                  >
                    All Users ({searchRole === 'all' ? (tableQueryResult?.data?.total ?? roleCounts.all) : (roleCounts.all || tableQueryResult?.data?.total || 0)})
                  </button>
                  <button
                    onClick={() => {
                      setSearchRole('customer');
                      setCurrent(1);
                    }}
                    className={`px-4 py-2 rounded-2xl text-xs font-black transition-all border cursor-pointer whitespace-nowrap ${
                      searchRole === 'customer'
                        ? 'bg-[#006d37] text-white border-[#006d37] shadow-md'
                        : 'bg-[#f8faf9] dark:bg-[#001f15] text-slate-600 dark:text-[#85af9b] border-slate-200 dark:border-[#004d30] hover:text-slate-900'
                    }`}
                  >
                    Customers {roleCounts.customer > 0 || (searchRole === 'customer' && tableQueryResult?.data?.total != null) ? `(${searchRole === 'customer' ? tableQueryResult?.data?.total : roleCounts.customer})` : ''}
                  </button>
                  <button
                    onClick={() => {
                      setSearchRole('merchant');
                      setCurrent(1);
                    }}
                    className={`px-4 py-2 rounded-2xl text-xs font-black transition-all border cursor-pointer whitespace-nowrap ${
                      searchRole === 'merchant'
                        ? 'bg-[#006d37] text-white border-[#006d37] shadow-md'
                        : 'bg-[#f8faf9] dark:bg-[#001f15] text-slate-600 dark:text-[#85af9b] border-slate-200 dark:border-[#004d30] hover:text-slate-900'
                    }`}
                  >
                    Merchants {roleCounts.merchant > 0 || (searchRole === 'merchant' && tableQueryResult?.data?.total != null) ? `(${searchRole === 'merchant' ? tableQueryResult?.data?.total : roleCounts.merchant})` : ''}
                  </button>
                </div>
              )}

              {/* Right Side: Merchant Dropdown Selector & Unified Live Search Input */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                {/* Searchable Merchant Selector */}
                <div className="w-full sm:w-[240px]">
                  <Select
                    showSearch
                    allowClear
                    placeholder="Filter by Merchant..."
                    value={selectedMerchantId}
                    onChange={(val) => setSelectedMerchantId(val || null)}
                    loading={loadingMerchants}
                    optionFilterProp="label"
                    className="w-full h-9 rounded-2xl text-xs"
                    popupMatchSelectWidth={false}
                    options={merchants.map((m) => ({
                      value: m.id,
                      label: `🏪 ${m.name}${m.category ? ` (${m.category})` : ''}`,
                    }))}
                  />
                </div>

                {/* Unified Live Search Input */}
                <div className="relative w-full sm:w-[240px]">
                  <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-base">search</span>
                  <input
                    type="text"
                    placeholder={selectedMerchantId ? "Search merchant's customers..." : "Search user name or phone..."}
                    value={searchName}
                    onChange={(e) => setSearchName(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="w-full pl-9 pr-8 py-2 bg-[#f6f3f2] dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl text-xs text-on-surface dark:text-white outline-none focus:border-[#006d37] transition-all"
                  />
                  {searchName && (
                    <button
                      onClick={() => {
                        setSearchName('');
                        setCurrent(1);
                        setFilters(buildActiveFilters('', searchRole), 'replace');
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                      title="Clear search"
                    >
                      <span className="material-symbols-outlined text-sm">close</span>
                    </button>
                  )}
                </div>
              </div>

            </div>

            {/* Mobile-Native Clean Cards Grid */}
            {selectedMerchantId ? (
              /* MERCHANT FILTERED CUSTOMERS VIEW */
              loadingMerchantCards ? (
                <div className="py-20 flex flex-col justify-center items-center gap-3">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#006d37]"></div>
                  <p className="text-xs font-bold text-slate-500">Loading customers for {selectedMerchant?.name}...</p>
                </div>
              ) : filteredMerchantCards.length === 0 ? (
                <div className="py-14 text-center text-on-surface-variant dark:text-[#85af9b]">
                  <span className="material-symbols-outlined text-4xl text-slate-400 mb-2">person_search</span>
                  <p className="text-xs font-bold text-on-surface dark:text-white mb-1">
                    {searchName.trim()
                      ? `No customers matching "${searchName}" under this merchant.`
                      : `No customers enrolled at ${selectedMerchant?.name || 'this merchant'} yet.`}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Customers who join via stamp card tap or QR scan will automatically appear here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-4">
                  {filteredMerchantCards.map((card) => {
                    const cust = card.expand?.customer || {};
                    const prog = card.expand?.program;
                    const merch = card.expand?.merchant || selectedMerchant;
                    const stampGoal = prog?.stamp_goal || 10;
                    const stamps = card.stamps_collected || 0;
                    const completions = card.completions || 0;
                    const progressPercent = Math.min(100, Math.round((stamps / stampGoal) * 100));
                    const points = card.points_balance !== undefined && card.points_balance !== null ? card.points_balance : (cust.total_points || 0);

                    return (
                      <div
                        key={card.id}
                        className="bg-[#f8faf9] dark:bg-[#001f15] rounded-2xl p-4 border border-surface-variant dark:border-[#004d30] flex flex-col justify-between shadow-sm hover:border-[#006d37] dark:hover:border-[#6bfe9c] transition-all group"
                      >
                        <div>
                          {/* Top Row: User Avatar, Name, Badges & Status */}
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div 
                              className="flex items-center gap-3 cursor-pointer"
                              onClick={() => navigate(`/users/${cust.id}`)}
                            >
                              <div className="w-10 h-10 rounded-2xl bg-[#006d37]/10 text-[#006d37] dark:bg-[#6bfe9c]/15 dark:text-[#6bfe9c] flex items-center justify-center font-black text-sm shrink-0 border border-[#006d37]/15">
                                {(cust.name || 'C').substring(0, 2).toUpperCase()}
                              </div>
                              <div className="text-left">
                                <h4 className="text-xs sm:text-sm font-black text-on-surface dark:text-white mb-0.5 group-hover:text-[#006d37] dark:group-hover:text-[#6bfe9c] transition-colors leading-tight">
                                  {cust.name || 'Walk-in Customer'}
                                </h4>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase bg-[#006d37]/10 text-[#006d37] dark:text-[#6bfe9c] border border-[#006d37]/20">
                                    CUSTOMER
                                  </span>
                                  {merch?.name && (
                                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 truncate max-w-[150px]">
                                      🏪 {merch.name}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Status Badge */}
                            <div>
                              {cust.status === 'suspended' ? (
                                <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                  SUSPENDED
                                </span>
                              ) : (
                                <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-[#6bfe9c]/20 text-[#006d37] dark:text-[#6bfe9c] border border-[#6bfe9c]/30">
                                  ACTIVE
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Phone & Points Balance Info Box */}
                          <div className="bg-white dark:bg-[#002518] p-2.5 rounded-xl border border-surface-variant dark:border-[#004d30] flex items-center justify-between text-[11px] mb-2">
                            <span className="font-mono text-on-surface-variant dark:text-[#85af9b]">
                              📱 {cust.phone || 'No Phone Added'}
                            </span>
                            <span className="font-black text-[#006d37] dark:text-[#6bfe9c] bg-[#6bfe9c]/15 px-2.5 py-0.5 rounded-full">
                              ⚡ {points} pts
                            </span>
                          </div>

                          {/* Stamp Card Progress Box */}
                          <div className="bg-white/60 dark:bg-[#002518]/60 p-2.5 rounded-xl border border-surface-variant/80 dark:border-[#004d30]/60 text-[11px] mb-3">
                            <div className="flex items-center justify-between font-bold mb-1">
                              <span className="text-slate-600 dark:text-[#85af9b] truncate max-w-[160px]">
                                🎫 {prog?.name || 'Loyalty Stamp Card'}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="font-black text-[#006d37] dark:text-[#6bfe9c]">
                                  🎯 {stamps} / {stampGoal} stamps
                                </span>
                                {completions > 0 && (
                                  <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.2 rounded-md">
                                    🏆 {completions} completed
                                  </span>
                                )}
                              </div>
                            </div>
                            {/* Progress bar */}
                            <div className="w-full bg-slate-100 dark:bg-black/30 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-gradient-to-r from-[#006d37] to-[#6bfe9c] h-full rounded-full transition-all duration-300"
                                style={{ width: `${progressPercent}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        {/* Bottom Action Pill Buttons */}
                        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-surface-variant dark:border-white/10">
                          <button
                            onClick={() => handleAdjustPointsClick(cust)}
                            className="bg-[#006d37]/10 hover:bg-[#006d37]/20 text-[#006d37] dark:text-[#6bfe9c] px-3 py-1.5 rounded-xl text-[11px] font-black border border-[#006d37]/20 cursor-pointer flex items-center gap-1"
                          >
                            <span>⚡ Adjust Pts</span>
                          </button>

                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleToggleStatus(cust)}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all border cursor-pointer ${
                                cust.status === 'suspended'
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'
                              }`}
                            >
                              {cust.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </button>

                            <Popconfirm
                              title="Delete User"
                              description={`Permanently delete ${cust.name || 'this customer'} and all associated data?`}
                              okText="Delete"
                              cancelText="Cancel"
                              okButtonProps={{ danger: true, style: { border: 'none' } }}
                              onConfirm={() => handleHardDelete(cust)}
                            >
                              <button
                                disabled={deletingUserId === cust.id}
                                className="bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border border-red-500/20 cursor-pointer disabled:opacity-50"
                              >
                                {deletingUserId === cust.id ? '⏳' : '🗑️'}
                              </button>
                            </Popconfirm>
                          </div>
                        </div>

                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              /* GLOBAL ALL USERS VIEW */
              tableQueryResult.isLoading ? (
                <div className="py-20 flex justify-center items-center">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#006d37]"></div>
                </div>
              ) : users.length === 0 ? (
                <div className="py-14 text-center text-on-surface-variant dark:text-[#85af9b]">
                  <span className="material-symbols-outlined text-3xl text-slate-400 mb-1">group</span>
                  <p className="text-xs font-bold text-on-surface dark:text-white">No users found matching filter criteria.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-4">
                  {users.map((user) => {
                    const isMerchant =
                      String(user.role).toLowerCase() === 'merchant' ||
                      String(user.role).toLowerCase() === 'both' ||
                      Boolean(user.merchant_id);
                    const merchant = (user.merchant_id ? merchantById[user.merchant_id] : null) || merchantByOwner[user.id];
                    const merchantId = user.merchant_id || merchant?.id;
                    const storeName = merchant?.name;
                    const sub = merchantId ? subByMerchant[merchantId] : null;
                    const planInfo = getPlanInfo(sub);

                    return (
                    <div
                      key={user.id}
                      className="bg-[#f8faf9] dark:bg-[#001f15] rounded-2xl p-4 border border-surface-variant dark:border-[#004d30] flex flex-col justify-between shadow-sm hover:border-[#006d37] dark:hover:border-[#6bfe9c] transition-all group"
                    >
                      <div>
                        {/* Top Row: User Avatar, Name, Role & Status */}
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div 
                            className="flex items-center gap-3 cursor-pointer"
                            onClick={() => navigate(`/users/${user.id}`)}
                          >
                            <div className="w-10 h-10 rounded-2xl bg-[#006d37]/10 text-[#006d37] dark:bg-[#6bfe9c]/15 dark:text-[#6bfe9c] flex items-center justify-center font-black text-sm shrink-0 border border-[#006d37]/15">
                              {(user.name || 'U').substring(0, 2).toUpperCase()}
                            </div>
                            <div className="text-left">
                              <h4 className="text-xs sm:text-sm font-black text-on-surface dark:text-white mb-0.5 group-hover:text-[#006d37] dark:group-hover:text-[#6bfe9c] transition-colors leading-tight">
                                {user.name}
                              </h4>
                              {isMerchant && storeName && (
                                <p className="text-[11px] font-bold text-slate-500 dark:text-[#85af9b] flex items-center gap-1 mb-1">
                                  <span className="material-symbols-outlined text-[13px] text-[#006d37] dark:text-[#6bfe9c]">storefront</span>
                                  <span className="truncate max-w-[200px]">{storeName}</span>
                                </p>
                              )}
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase ${
                                  isMerchant
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                                    : 'bg-[#006d37]/10 text-[#006d37] dark:text-[#6bfe9c] border border-[#006d37]/20'
                                }`}>
                                  {user.role || 'Customer'}
                                </span>

                                {/* Plan Badge on Header for Merchants */}
                                {isMerchant && (
                                  <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase border flex items-center gap-1 ${planInfo.badgeStyle}`}>
                                    <span className="material-symbols-outlined text-[10px] leading-none">{planInfo.icon}</span>
                                    <span>{planInfo.badgeLabel}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Status Badge */}
                          <div>
                            {user.status === 'suspended' ? (
                              <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                SUSPENDED
                              </span>
                            ) : (
                              <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-[#6bfe9c]/20 text-[#006d37] dark:text-[#6bfe9c] border border-[#6bfe9c]/30">
                                ACTIVE
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Phone & Points Balance Info Box */}
                        <div className="bg-white dark:bg-[#002518] p-2.5 rounded-xl border border-surface-variant dark:border-[#004d30] flex items-center justify-between text-[11px] mb-2">
                          <span className="font-mono text-on-surface-variant dark:text-[#85af9b]">
                            📱 {user.phone || 'No Phone Added'}
                          </span>
                          <span className="font-black text-[#006d37] dark:text-[#6bfe9c] bg-[#6bfe9c]/15 px-2.5 py-0.5 rounded-full">
                            ⚡ {user.total_points || 0} pts
                          </span>
                        </div>

                        {/* Merchant Store & Subscription Plan Box */}
                        {isMerchant && (
                          <div className="bg-white/90 dark:bg-[#002518] p-2.5 rounded-xl border border-surface-variant dark:border-[#004d30] flex flex-col gap-1.5 text-[11px] mb-3">
                            {storeName && (
                              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-white/5">
                                <span className="text-slate-500 dark:text-[#85af9b] font-medium flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[13px] text-[#006d37] dark:text-[#6bfe9c]">storefront</span>
                                  <span>Store:</span>
                                </span>
                                <span className="font-bold text-on-surface dark:text-white truncate max-w-[200px]">
                                  {storeName}
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="material-symbols-outlined text-[14px] text-slate-400 dark:text-[#85af9b] shrink-0">credit_card</span>
                                <span className="text-slate-500 dark:text-[#85af9b] font-medium text-[11px]">Plan:</span>
                                <span className="font-black text-on-surface dark:text-white uppercase tracking-tight text-[11px] truncate">
                                  {planInfo.planName}
                                </span>
                                {planInfo.isUnlimited && (
                                  <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-1.5 py-0.2 rounded-md shrink-0">
                                    ♾️ Unlimited
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase border ${planInfo.statusBadgeStyle}`}>
                                  {planInfo.statusLabel}
                                </span>
                                {sub?.current_period_end && sub.status === 'trialing' && (
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    until {new Date(sub.current_period_end).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Bottom Action Pill Buttons */}
                      <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-surface-variant dark:border-white/10">
                        
                        <button
                          onClick={() => handleAdjustPointsClick(user)}
                          className="bg-[#006d37]/10 hover:bg-[#006d37]/20 text-[#006d37] dark:text-[#6bfe9c] px-3 py-1.5 rounded-xl text-[11px] font-black border border-[#006d37]/20 cursor-pointer flex items-center gap-1"
                        >
                          <span>⚡ Adjust Pts</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleToggleStatus(user)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all border cursor-pointer ${
                              user.status === 'suspended'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'
                            }`}
                          >
                            {user.status === 'suspended' ? 'Activate' : 'Suspend'}
                          </button>

                          <Popconfirm
                            title="Delete User"
                            description={`Permanently delete ${user.name} and all associated data?`}
                            okText="Delete"
                            cancelText="Cancel"
                            okButtonProps={{ danger: true, style: { border: 'none' } }}
                            onConfirm={() => handleHardDelete(user)}
                          >
                            <button
                              disabled={deletingUserId === user.id}
                              className="bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border border-red-500/20 cursor-pointer disabled:opacity-50"
                            >
                              {deletingUserId === user.id ? '⏳' : '🗑️'}
                            </button>
                          </Popconfirm>
                        </div>

                      </div>

                    </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Pagination Controls - only for global view */}
            {!selectedMerchantId && (tableQueryResult?.data?.total || 0) > 0 && (
              <div className="flex flex-col sm:flex-row justify-between items-center gap-3 mt-6 pt-4 border-t border-surface-variant dark:border-white/10">
                <div className="text-xs font-semibold text-slate-500 dark:text-[#85af9b]">
                  {(() => {
                    const total = tableQueryResult?.data?.total || 0;
                    const start = (current - 1) * pageSize + 1;
                    const end = Math.min(current * pageSize, total);
                    return `Showing ${start}–${end} of ${total} users`;
                  })()}
                </div>
                <Pagination
                  current={current}
                  pageSize={pageSize}
                  total={tableQueryResult?.data?.total || 0}
                  pageSizeOptions={['12', '24', '48', '96']}
                  showSizeChanger={true}
                  onChange={(page, pSize) => {
                    setCurrent(page);
                    if (pSize && pSize !== pageSize) {
                      setPageSize(pSize);
                    }
                  }}
                />
              </div>
            )}

          </div>
        </div>
      </div>

      {/* Points Adjustment Modal */}
      <Modal
        title={`Adjust Points for ${selectedUser?.name}`}
        open={isAdjustmentModalOpen}
        onOk={() => adjustmentForm.submit()}
        onCancel={() => setIsAdjustmentModalOpen(false)}
        okText="Confirm Adjustment"
        okButtonProps={{ style: { backgroundColor: '#0040e0', border: 'none' } }}
        cancelText="Cancel"
      >
        <Form
          form={adjustmentForm}
          layout="vertical"
          onFinish={handleAdjustmentSubmit}
          initialValues={{ type: 'credit', points: 100 }}
          className="py-4"
        >
          <Form.Item
            name="type"
            label="Adjustment Type"
            rules={[{ required: true }]}
          >
            <Select className="h-10 rounded-xl">
              <Select.Option value="credit">Credit (Add points)</Select.Option>
              <Select.Option value="debit">Debit (Deduct points)</Select.Option>
            </Select>
          </Form.Item>

          <Form.Item
            name="points"
            label="Points"
            rules={[
              { required: true, message: 'Please enter points amount' },
              { pattern: /^[0-9]+$/, message: 'Points must be a positive integer' }
            ]}
          >
            <Input type="number" className="h-10 rounded-xl" placeholder="e.g. 200" />
          </Form.Item>

          <Form.Item
            name="reason"
            label="Reason for adjustment"
            rules={[{ required: true, message: 'Please specify the reason' }]}
          >
            <Input className="h-10 rounded-xl" placeholder="e.g. Verified missing purchase receipt" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
