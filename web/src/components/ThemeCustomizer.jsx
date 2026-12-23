import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n.jsx';
import Icon from './Icon.jsx';
import { setUserAccent, getUserAccent } from '../lib/theme.js';

const KEY = 'ui:prefs';
const DEFAULTS = { layout: 'default', topbar: 'white', sidebar: 'light' };
const LAYOUTS = ['default', 'mini', 'boxed', 'rtl'];
const TOPBARS = [['white', '#ffffff'], ['dark', '#16202a'], ['accent', 'var(--accent)'], ['grey', '#e9edf2']];
const SIDEBARS = [['light', '#ffffff'], ['dark', '#16213a'], ['accent', 'var(--accent)'], ['slate', '#394155'], ['deep', '#0a3a6b']];
const ACCENTS = ['#0b6b5d', '#3b5bdb', '#6d3fc0', '#e83e8c', '#f97316', '#1f9d6b', '#dc2626'];

const load = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return DEFAULTS; } };

// Applies the saved choices to the page. Called once when the app opens and again after every change.
export function applyPrefs(p = load()) {
  const r = document.documentElement;
  r.dataset.layout = p.layout; r.dataset.topbar = p.topbar; r.dataset.sidebar = p.sidebar;
  r.dir = p.layout === 'rtl' ? 'rtl' : 'ltr';
}

// A thumbnail of each layout.
function Thumb({ kind }) {
  const side = kind === 'mini' ? 5 : 12;
  const x = kind === 'rtl' ? 100 - side - 2 : 2;
  const bx = kind === 'rtl' ? 2 : side + 4;
  return (
    <svg viewBox="0 0 100 64" width="100%" aria-hidden="true">
      <rect x="1" y="1" width="98" height="62" rx="5" fill="#fff" stroke="currentColor" strokeOpacity=".35" />
      {kind === 'boxed' && <rect x="12" y="4" width="76" height="56" rx="3" fill="none" stroke="currentColor" strokeOpacity=".5" />}
      <rect x={kind === 'boxed' ? 14 : x} y={kind === 'boxed' ? 6 : 4} width={side} height={kind === 'boxed' ? 52 : 56} rx="2" fill="currentColor" opacity=".55" />
      <rect x={kind === 'boxed' ? 14 + side + 3 : bx} y={kind === 'boxed' ? 6 : 4} width={kind === 'boxed' ? 60 - side : 96 - side - 8} height="6" rx="2" fill="currentColor" opacity=".3" />
      <rect x={kind === 'boxed' ? 14 + side + 3 : bx} y="16" width={kind === 'boxed' ? 60 - side : 96 - side - 8} height="40" rx="2" fill="currentColor" opacity=".12" />
    </svg>
  );
}

export default function ThemeCustomizer({ dark, setDark }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [p, setP] = useState(load);
  const [accent, setAccent] = useState(getUserAccent());
  useEffect(() => { applyPrefs(p); try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ } }, [p]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const set = (k, v) => setP((cur) => ({ ...cur, [k]: v }));
  const pickAccent = (c) => { setAccent(c); setUserAccent(c); };
  const reset = () => { setP(DEFAULTS); pickAccent(''); setDark(false); };
  const sw = (on, color, label, onClick) => (
    <button key={label} type="button" className={`sw${on ? ' on' : ''}`} style={{ background: color }} title={label} aria-label={label} aria-pressed={on} onClick={onClick}>{on && <Icon name="check" size={14} />}</button>
  );
  return createPortal(
    <>
      <button type="button" className="cust-fab no-print" aria-label={t('cuTitle')} title={t('cuTitle')} onClick={() => setOpen(true)}><Icon name="gear" size={20} /></button>
      {open && <div className="cust-scrim" onClick={() => setOpen(false)} />}
      <aside className={`cust${open ? ' open' : ''}`} aria-hidden={!open} aria-label={t('cuTitle')}>
        <header>
          <div><h3>{t('cuTitle')}</h3><p>{t('cuSub')}</p></div>
          <button type="button" className="cust-x" aria-label={t('close')} onClick={() => setOpen(false)}><Icon name="close" size={16} /></button>
        </header>
        <div className="cust-body">
          <section>
            <h4>{t('cuLayout')}</h4>
            <div className="lay-grid">
              {LAYOUTS.map((l) => (
                <button key={l} type="button" className={`lay${p.layout === l ? ' on' : ''}`} aria-pressed={p.layout === l} onClick={() => set('layout', l)}><Thumb kind={l} /><span>{t(`cuL_${l}`)}</span></button>
              ))}
            </div>
          </section>
          <section><h4>{t('cuTopbar')}</h4><div className="sw-row">{TOPBARS.map(([k, c]) => sw(p.topbar === k, c, k, () => set('topbar', k)))}</div></section>
          <section>
            <h4>{t('cuMode')}</h4>
            <div className="mode-row">
              <button type="button" className={!dark ? 'on' : ''} onClick={() => setDark(false)}><Icon name="sun" size={16} />{t('tbLight')}</button>
              <button type="button" className={dark ? 'on' : ''} onClick={() => setDark(true)}><Icon name="moon" size={16} />{t('tbDark')}</button>
            </div>
          </section>
          <section><h4>{t('cuSidebar')}</h4><div className="sw-row">{SIDEBARS.map(([k, c]) => sw(p.sidebar === k, c, k, () => set('sidebar', k)))}</div></section>
          <section><h4>{t('cuColors')}</h4><div className="sw-row">{ACCENTS.map((c, i) => sw((accent || ACCENTS[0]) === c, c, c, () => pickAccent(i === 0 ? '' : c)))}</div></section>
          <button type="button" className="secondary cust-reset" onClick={reset}>{t('cuReset')}</button>
        </div>
      </aside>
    </>, document.body);
}
