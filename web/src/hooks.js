import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

// Loads a list from the API, reloading 200 ms after the search text stops changing.
export function useList(path, q = '') {
  const [rows, setRows] = useState([]);
  const load = useCallback(
    () => api('GET', `${path}${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setRows),
    [path, q]
  );
  useEffect(() => { const h = setTimeout(load, 200); return () => clearTimeout(h); }, [load]);
  return [rows, load];
}
