import { useSyncExternalStore } from 'react';
// Applies the Admin's colour, font, font size and font colour to the whole app (empty = built-in look).
const FONTS = {
  noto: '"Noto Sans", "Noto Sans Bengali", system-ui, sans-serif',
  noto_bn: '"Noto Sans Bengali", "Noto Sans", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, Consolas, monospace',
};
export const FONT_CHOICES = ['noto', 'noto_bn', 'system', 'serif', 'mono'];

let lastCo = {};
const HEX = /^#[0-9a-fA-F]{6}$/;
const lum = (h) => { const n = parseInt(h.slice(1), 16); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const darkish = (h) => lum(h) < 0.4;

// How row actions are drawn in data tables: 'icons' (buttons in the row) or 'menu' (one ⋯ button per row).
let actionStyle = 'icons';
const actionListeners = new Set();
function setActionStyle(v) { if (v !== actionStyle) { actionStyle = v; actionListeners.forEach((f) => f()); } }
export const useActionStyle = () => useSyncExternalStore((f) => { actionListeners.add(f); return () => actionListeners.delete(f); }, () => actionStyle);

// Layout, top bar and sidebar chosen by the Admin in the Theme Customizer (kept for everybody).
export function applyLayout(co = {}) {
  const root = document.documentElement, r = root.style;
  const layout = ['mini', 'boxed', 'rtl'].includes(co.company_ui_layout) ? co.company_ui_layout : 'default';
  root.dataset.layout = layout; root.dir = layout === 'rtl' ? 'rtl' : 'ltr';
  const tb = co.company_ui_topbar || 'white', sb = co.company_ui_sidebar || 'light';
  if (HEX.test(tb)) { root.dataset.topbar = 'custom'; r.setProperty('--tb-bg', tb); r.setProperty('--tb-ink', darkish(tb) ? '#fff' : '#16202a'); } else { root.dataset.topbar = tb; r.removeProperty('--tb-bg'); r.removeProperty('--tb-ink'); }
  const vars = { '--cs-bg': sb, '--cs-line': `color-mix(in srgb, ${sb} 80%, ${darkish(sb) ? '#fff' : '#000'})`, '--cs-ink': darkish(sb) ? '#f1f4f9' : '#16202a', '--cs-muted': darkish(sb) ? 'rgba(255,255,255,.72)' : '#5b6672', '--cs-hover': darkish(sb) ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.06)', '--cs-active-bg': darkish(sb) ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.09)', '--cs-active-ink': darkish(sb) ? '#fff' : '#16202a' };
  if (HEX.test(sb)) { root.dataset.sidebar = 'custom'; for (const [k, v] of Object.entries(vars)) r.setProperty(k, v); } else { root.dataset.sidebar = sb; for (const k of Object.keys(vars)) r.removeProperty(k); }
  setActionStyle(co.company_ui_actions === 'menu' ? 'menu' : 'icons');
  const num = (v, lo, hi) => { const n = Number(v); return n >= lo && n <= hi ? n : 0; };
  const sw = num(co.company_ui_side_w, 200, 340), tp = num(co.company_ui_table_pad, 3, 26), tf = num(co.company_ui_table_font, 11, 20), cw = num(co.company_ui_table_colw, 60, 260);
  for (const [attr, v, prop, unit] of [['sidew', sw, '--side-w', 'px'], ['dtpad', tp, '--dt-pad', 'px'], ['dtfont', tf, '--dt-font', 'px'], ['dtcolw', cw, '--dt-colw', 'px']]) {
    if (v) { root.dataset[attr] = '1'; r.setProperty(prop, `${v}${unit}`); } else { delete root.dataset[attr]; r.removeProperty(prop); }
  }
  try { localStorage.setItem('ui:co', JSON.stringify({ company_ui_layout: layout, company_ui_topbar: tb, company_ui_sidebar: sb, company_ui_side_w: co.company_ui_side_w || '', company_ui_table_pad: co.company_ui_table_pad || '', company_ui_table_font: co.company_ui_table_font || '', company_ui_table_colw: co.company_ui_table_colw || '', company_ui_actions: co.company_ui_actions || '' })); } catch { /* private mode */ }
}
export function applyCachedLayout() { try { applyLayout(JSON.parse(localStorage.getItem('ui:co') || '{}')); } catch { /* ignore */ } }

export function applyTheme(co = {}) {
  lastCo = co;
  applyLayout(co);
  const r = document.documentElement.style;
  const set = (k, v) => (v ? r.setProperty(k, v) : r.removeProperty(k));
  const c = HEX.test(co.company_theme_color || '') ? co.company_theme_color : '';
  set('--accent', c);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', c || '#0b6fdc');
  set('--mantine-color-brand-filled', c);
  set('--mantine-primary-color-filled', c);
  const hover = c ? `color-mix(in srgb, ${c} 85%, #000)` : '';
  set('--mantine-color-brand-filled-hover', hover);
  set('--mantine-primary-color-filled-hover', hover);
  set('--accent-soft', c ? `color-mix(in srgb, ${c} 12%, #fff)` : '');
  const fc = /^#[0-9a-fA-F]{6}$/.test(co.company_theme_font_color || '') ? co.company_theme_font_color : '';
  set('--ink', fc);
  set('--mantine-color-text', fc);
  const font = FONTS[co.company_theme_font] || '';
  set('--app-font', font);
  set('--mantine-font-family', font);
  const n = Number(co.company_theme_font_size);
  const size = n >= 12 && n <= 20 ? n : 0;
  set('--app-font-size', size ? `${size}px` : '');
  for (const [k, f] of [['xs', 0.82], ['sm', 0.95], ['md', 1], ['lg', 1.15], ['xl', 1.3]]) set(`--mantine-font-size-${k}`, size ? `${(size * f).toFixed(1)}px` : '');
}

// The whole look (theme + app logo/name) is cached so it is right on the very first paint, then refreshed from the server.
export const getBrand = () => { try { return JSON.parse(localStorage.getItem('brand') || '{}'); } catch { return {}; } };
export function saveBrand(co) { try { localStorage.setItem('brand', JSON.stringify(co)); } catch { /* too large or private mode */ } }
export function applyCachedTheme() { const b = getBrand(); if (b && typeof b === 'object') applyTheme(b); }
