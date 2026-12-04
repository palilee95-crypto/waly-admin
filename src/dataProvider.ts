import type { CrudFilters, DataProvider } from '@refinedev/core';
import { dataProvider } from 'refine-pocketbase';
import { pb } from './lib/pocketbase';
import { demoExclusionField, supportsIsDemoFilter } from './lib/demoFilter';

const baseProvider = dataProvider(pb);

function hasExplicitDemoFilter(filters: CrudFilters | undefined, field: string): boolean {
  if (!filters || !Array.isArray(filters)) return false;
  return filters.some((f) => 'field' in f && f.field === field);
}

export const risevDataProvider: DataProvider = {
  ...baseProvider,
  getList: async (params) => {
    const includeDemo = Boolean(params.meta?.includeDemo);
    const field = includeDemo ? null : demoExclusionField(params.resource);
    if (field && !hasExplicitDemoFilter(params.filters, field)) {
      const supported = await supportsIsDemoFilter();
      if (supported) {
        const nextFilters: CrudFilters = [
          ...(params.filters || []),
          { field, operator: 'ne', value: true },
        ];
        return baseProvider.getList({ ...params, filters: nextFilters });
      }
    }
    return baseProvider.getList(params);
  },
};
