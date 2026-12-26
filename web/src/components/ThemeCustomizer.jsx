import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n.jsx';
import Icon from './Icon.jsx';
import { api } from '../api.js';
import { applyTheme } from '../lib/theme.js';

const LAYOUTS = ['default', 'mini', 'boxed', 'rtl'];
const TOPBARS = [['white', '#ffffff'], ['dark', '#16202a'], ['accent', 'var(--accent)'], ['grey', '#e9edf2']];
const SIDEBARS = [['light', '#ffffff'], ['dark', '#16213a'], ['accent', 'var(--accent)'], ['slate', '#394155'], ['deep', '#0a3a6b']];
const ACCENTS = ['#0b6fdc', '#3b5bdb', '#6d3fc0', '#e83e8c', '#f97316', '#1f9d6b', '#dc2626'];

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

// A slider that previews live and saves when released. Empty means the built-in size.
function Size({ label, value, def, min, max, unit = 'px', onLive, onSave }) {
  const [v, setV] = useState(value || def);
  useEffect(() => { setV(value || def); }, [value, def]);
  return (
    <div className="size-row">
      <label><span>{label}</span><b>{v}{unit}</b></label>
      <input type="range" min={min} max={max} value={v} aria-label={label}
        onChange={(e) => { setV(e.target.value); onLive(e.target.value); }}
        onPointerUp={() => onSave(String(v))} onKeyUp={() => onSave(String(v))} onBlur={() => onSave(String(v))} />
    </div>
  );
}

const HEXRE = /^#[0-9a-fA-F]{6}$/;

// Admin only. Every choice is saved for the whole company, so all users see the same look.
export default function ThemeCustomizer({ dark, setDark }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [slot, setSlot] = useState(null);
  useEffect(() => { setSlot(document.getElementById('cust-slot')); }, []);
  const [co, setCo] = useState({});
  const [err, setErr] = useState('');
  useEffect(() => { api('GET', '/api/settings').then((s) => setCo(Object.fromEntries(Object.entries(s).filter(([k]) => k.startsWith('company_'))))).catch(() => {}); }, []);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const save = async (changes) => {
    const next = { ...co, ...changes };
    setCo(next); applyTheme(next); setErr('');
    try { await api('PUT', '/api/settings', changes); } catch (e) { setErr(e.message || 'Could not save'); }
  };
  const layout = co.company_ui_layout || 'default';
  const topbar = co.company_ui_topbar || 'white';
  const sidebar = co.company_ui_sidebar || 'light';
  const accent = HEXRE.test(co.company_theme_color || '') ? co.company_theme_color : '';
  const reset = () => { save({ company_ui_layout: '', company_ui_topbar: '', company_ui_sidebar: '', company_theme_color: '', company_ui_side_w: '', company_ui_table_pad: '', company_ui_table_font: '', company_ui_table_colw: '', company_ui_actions: '' }); setDark(false); };
  const sw = (on, color, label, onClick) => (
    <button key={label} type="button" className={`sw${on ? ' on' : ''}`} style={{ background: color }} title={label} aria-label={label} aria-pressed={on} onClick={onClick}>{on && <Icon name="check" size={14} />}</button>
  );
  // Any colour: a rainbow swatch that opens the browser's colour picker.
  const any = (value, onPick, label) => (
    <label className={`sw sw-any${HEXRE.test(value) ? ' on' : ''}`} title={label} style={HEXRE.test(value) ? { background: value } : undefined}>
      <input type="color" value={HEXRE.test(value) ? value : '#336699'} onChange={(e) => onPick(e.target.value)} aria-label={label} />
      {HEXRE.test(value) ? <Icon name="check" size={14} /> : <Icon name="plus" size={14} />}
    </label>
  );
  return createPortal(
    <>
      {slot ? createPortal(<button type="button" className="menu-btn no-print" aria-label={t('cuTitle')} title={t('cuTitle')} onClick={() => setOpen(true)}><Icon name="gear" size={20} /></button>, slot)
        : <button type="button" className="cust-fab no-print" aria-label={t('cuTitle')} title={t('cuTitle')} onClick={() => setOpen(true)}><Icon name="gear" size={20} /></button>}
      {open && <div className="cust-scrim" onClick={() => setOpen(false)} />}
      <aside className={`cust${open ? ' open' : ''}`} aria-hidden={!open} aria-label={t('cuTitle')}>
        <header>
          <div><h3>{t('cuTitle')}</h3><p>{t('cuSubAdmin')}</p></div>
          <button type="button" className="cust-x" aria-label={t('close')} onClick={() => setOpen(false)}><Icon name="close" size={16} /></button>
        </header>
        <div className="cust-body">
          {err && <p className="error" role="alert">{err}</p>}
          <section>
            <h4>{t('cuLayout')}</h4>
            <div className="lay-grid">
              {LAYOUTS.map((l) => (
                <button key={l} type="button" className={`lay${layout === l ? ' on' : ''}`} aria-pressed={layout === l} onClick={() => save({ company_ui_layout: l === 'default' ? '' : l })}><Thumb kind={l} /><span>{t(`cuL_${l}`)}</span></button>
              ))}
            </div>
          </section>
          <section><h4>{t('cuTopbar')}</h4><div className="sw-row">{TOPBARS.map(([k, c]) => sw(topbar === k, c, k, () => save({ company_ui_topbar: k === 'white' ? '' : k })))}{any(topbar, (c) => save({ company_ui_topbar: c }), t('cuAnyColor'))}</div></section>
          <section>
            <h4>{t('cuMode')}</h4>
            <div className="mode-row">
              <button type="button" className={!dark ? 'on' : ''} onClick={() => setDark(false)}><Icon name="sun" size={16} />{t('tbLight')}</button>
              <button type="button" className={dark ? 'on' : ''} onClick={() => setDark(true)}><Icon name="moon" size={16} />{t('tbDark')}</button>
            </div>
          </section>
          <section><h4>{t('cuSidebar')}</h4><div className="sw-row">{SIDEBARS.map(([k, c]) => sw(sidebar === k, c, k, () => save({ company_ui_sidebar: k === 'light' ? '' : k })))}{any(sidebar, (c) => save({ company_ui_sidebar: c }), t('cuAnyColor'))}</div></section>
          <section>
            <h4>{t('cuSizes')}</h4>
            <Size label={t('cuSideW')} value={co.company_ui_side_w} def={248} min={200} max={340} onLive={(v) => applyTheme({ ...co, company_ui_side_w: v })} onSave={(v) => save({ company_ui_side_w: v === '248' ? '' : v })} />
            <Size label={t('cuTablePad')} value={co.company_ui_table_pad} def={12} min={3} max={26} onLive={(v) => applyTheme({ ...co, company_ui_table_pad: v })} onSave={(v) => save({ company_ui_table_pad: v === '12' ? '' : v })} />
            <Size label={t('cuTableFont')} value={co.company_ui_table_font} def={14} min={11} max={20} onLive={(v) => applyTheme({ ...co, company_ui_table_font: v })} onSave={(v) => save({ company_ui_table_font: v === '14' ? '' : v })} />
            <Size label={t('cuColW')} value={co.company_ui_table_colw} def={0} min={0} max={200} onLive={(v) => applyTheme({ ...co, company_ui_table_colw: v === '0' ? '' : v })} onSave={(v) => save({ company_ui_table_colw: v === '0' ? '' : v })} />
            <div className="size-row">
              <label><span>{t('cuActions')}</span></label>
              <div className="mode-row">
                <button type="button" className={(co.company_ui_actions || 'icons') === 'icons' ? 'on' : ''} onClick={() => save({ company_ui_actions: '' })}>{t('cuActIcons')}</button>
                <button type="button" className={co.company_ui_actions === 'menu' ? 'on' : ''} onClick={() => save({ company_ui_actions: 'menu' })}>{t('cuActMenu')}</button>
              </div>
            </div>
          </section>
          <section><h4>{t('cuColors')}</h4><div className="sw-row">{ACCENTS.map((c, i) => sw((accent || ACCENTS[0]) === c, c, c, () => save({ company_theme_color: i === 0 ? '' : c })))}{any(ACCENTS.includes(accent) ? '' : accent, (c) => save({ company_theme_color: c }), t('cuAnyColor'))}</div></section>
          <button type="button" className="secondary cust-reset" onClick={reset}>{t('cuReset')}</button>
        </div>
      </aside>
    </>, document.body);
}
