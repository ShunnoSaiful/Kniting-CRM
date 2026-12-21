import { QueryClient } from '@tanstack/react-query';

// One shared cache. Any successful change (POST/PUT/DELETE) refreshes every list on screen (see api.js).
export const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 15_000 } },
});
