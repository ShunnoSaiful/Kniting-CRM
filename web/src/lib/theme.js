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
const ACC = 'ui:accent';
export const getUserAccent = () => { try { return localStorage.getItem(ACC) || ''; } catch { return ''; } };
// A colour picked in the Theme Customizer wins over the one the Admin set for everybody.
export function setUserAccent(c) { try { if (c) localStorage.setItem(ACC, c); else localStorage.removeItem(ACC); } catch { /* private mode */ } applyTheme(lastCo); }

export function applyTheme(co = {}) {
  lastCo = co;
  const r = document.documentElement.style;
  const set = (k, v) => (v ? r.setProperty(k, v) : r.removeProperty(k));
  const mine = getUserAccent();
  const c = /^#[0-9a-fA-F]{6}$/.test(mine || co.company_theme_color || '') ? (mine || co.company_theme_color) : '';
  set('--accent', c);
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
