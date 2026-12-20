import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { StandShipmentsTab } from '../components/StandShipmentsTab';
import { ADMIN_SETTINGS_EVENT } from '../lib/adminSettings';

export const ShipmentsPage: React.FC = () => {
  const [refreshKey, setRefreshKey] = useState(0);

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
    window.dispatchEvent(new Event(ADMIN_SETTINGS_EVENT));
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold text-ink tracking-tight">
            Stand Shipments
          </h1>
          <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-paper/90 border border-black/[0.045] text-ink-secondary">
            Extra Branch NFC Stands · RM8 West / RM15 East
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            className="btn-secondary text-xs py-2 px-3.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <StandShipmentsTab refreshKey={refreshKey} />
    </div>
  );
};
