import { queryClient } from './queryClient.js';

// Thin wrapper over fetch. The token lives in sessionStorage, so closing the tab signs the user out.
export class ApiError extends Error {
  constructor(status, body) { super(body?.error || 'error'); this.status = status; this.body = body; }
}

export const getToken = () => sessionStorage.getItem('token');
export const setToken = (t) => (t ? sessionStorage.setItem('token', t) : sessionStorage.removeItem('token'));

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data);
  if (method !== 'GET') queryClient.invalidateQueries();
  return data;
}

// Fetches a protected picture (the browser cannot send our token from an <img> tag) and returns a temporary object URL.
export async function fetchImageUrl(path) {
  const res = await fetch(path, { headers: getToken() ? { authorization: `Bearer ${getToken()}` } : {} });
  if (!res.ok) return null;
  return URL.createObjectURL(await res.blob());
}
