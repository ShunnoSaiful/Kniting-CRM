import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@mantine/hooks';
import { api } from './api.js';

// Loads a list from the API (TanStack Query). The search text is debounced 200 ms.
// Returns [rows, reload]. Any successful save elsewhere refreshes it automatically (see api.js).
export function useList(path, q = '') {
  const [debounced] = useDebouncedValue(q, 200);
  const url = `${path}${debounced ? `${path.includes('?') ? '&' : '?'}q=${encodeURIComponent(debounced)}` : ''}`;
  const { data, refetch } = useQuery({ queryKey: ['list', url], queryFn: () => api('GET', url) });
  return [data ?? [], () => refetch()];
}

// Loads one thing from the API (TanStack Query). Returns [data, reload]; data is undefined until it arrives.
// Pass `null` as the path to skip loading. Any successful save elsewhere refreshes it automatically (see api.js).
export function useGet(path) {
  const { data, refetch } = useQuery({ queryKey: ['get', path], queryFn: () => api('GET', path), enabled: !!path });
  return [data, () => refetch()];
}
