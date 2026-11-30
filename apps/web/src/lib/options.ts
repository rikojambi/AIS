import { useEffect, useState } from 'react';
import { apiClient } from './api';
import type { FieldOption } from '../components/CrudPage';

interface ListResponse<T> {
  items: T[];
}

export function useOptions<T extends Record<string, unknown>>(
  endpoint: string,
  labelKey: string,
  enabled = true,
): FieldOption[] {
  const [options, setOptions] = useState<FieldOption[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void apiClient
      .get<ListResponse<T>>(`${endpoint}?page=1&perPage=200`)
      .then((data) => {
        if (!active) return;
        setOptions(
          data.items.map((item) => ({
            value: String(item.id),
            label: String(item[labelKey] ?? item.id),
          })),
        );
      })
      .catch(() => setOptions([]));
    return () => {
      active = false;
    };
  }, [endpoint, labelKey, enabled]);

  return options;
}
