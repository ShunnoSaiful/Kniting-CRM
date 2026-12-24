// Mantine-based inputs with the same props the old plain inputs had (value + onChange(event)), so pages did not need rewriting.
// Every input gets a placeholder; dates can be typed (DD/MM/YYYY) or picked.
import { Children, isValidElement, useEffect, useState } from 'react';
import { InputBase, Textarea, TextInput } from '@mantine/core';
import Icon from './Icon.jsx';
import { WheelColumn, WheelSheet, WheelSelect } from './Wheel.jsx';
import { useI18n } from '../i18n.jsx';

export const DATE_FORMAT = 'DD/MM/YYYY';

// Typed dates: 15/03/2026, 15-03-2026, 15.3.2026 or 15032026 all mean 15 March 2026. Impossible dates (31/02) are refused.
export function parseTypedDate(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/) || raw.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// Month typed as 03/2026, 3-2026 or 032026.
export function parseTypedMonth(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/^(\d{1,2})[/\-.](\d{4})$/) || raw.match(/^(\d{2})(\d{4})$/);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return null;
  return `${m[2]}-${String(Number(m[1])).padStart(2, '0')}-01`;
}
const NATIVE = ['checkbox', 'radio', 'file', 'hidden', 'range', 'color'];

function usePlaceholder(label, placeholder, fallbackName) {
  const { lang, t } = useI18n();
  if (placeholder !== undefined) return placeholder;
  const l = typeof label === 'string' ? label : typeof fallbackName === 'string' ? fallbackName.replace(/[_-]+/g, ' ').replace(/\s*\d+$/, '').trim() : '';
  if (l) return lang === 'bn' ? `${l} লিখুন` : `Enter ${l.toLowerCase()}`;
  return t('phType');
}

// Native-event shape, so existing `onChange={(e) => set(e.target.value)}` code keeps working.
const fire = (onChange, value) => onChange?.({ target: { value }, currentTarget: { value } });

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  bn: ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'],
};
const pad2 = (n) => String(n).padStart(2, '0');
const iso = (v) => (v instanceof Date ? `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}` : v ? String(v).slice(0, 10) : '');
const CAL = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;

// A date (or month) you can type as DD/MM/YYYY or choose on three spinning wheels: day, month, year.
function WheelDate({ month, label, value, onChange, placeholder, required, disabled, min, max, className, style, name }) {
  const { lang } = useI18n();
  const fmt = (v) => { if (!v) return ''; const [y, m, d] = String(v).slice(0, 10).split('-'); return month ? `${m}/${y}` : `${d}/${m}/${y}`; };
  const [text, setText] = useState(fmt(value));
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState({ y: 2026, m: 1, d: 1 });
  useEffect(() => setText(fmt(value)), [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = (v) => fire(onChange, v);
  const typed = () => {
    if (!text.trim()) { if (!required) emit(''); else setText(fmt(value)); return; }
    const parsed = month ? parseTypedMonth(text)?.slice(0, 7) : parseTypedDate(text);
    if (parsed) emit(parsed); else setText(fmt(value));
  };
  const openSheet = () => {
    const base = value ? String(value).slice(0, 10).split('-').map(Number) : (() => { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()]; })();
    setPick({ y: base[0], m: base[1], d: base[2] || 1 }); setOpen(true);
  };
  const yearNow = new Date().getFullYear();
  const years = []; for (let y = Math.min(yearNow - 25, pick.y); y <= Math.max(yearNow + 10, pick.y); y++) years.push({ value: y, label: String(y) });
  const dim = new Date(pick.y, pick.m, 0).getDate();
  const days = Array.from({ length: dim }, (_, i) => ({ value: i + 1, label: pad2(i + 1) }));
  const months = MONTHS[lang === 'bn' ? 'bn' : 'en'].map((n, i) => ({ value: i + 1, label: n }));
  const done = () => {
    const d = Math.min(pick.d, dim);
    let v = month ? `${pick.y}-${pad2(pick.m)}` : `${pick.y}-${pad2(pick.m)}-${pad2(d)}`;
    const lo = iso(min), hi = iso(max); const cmp = month ? v : v; // clamp to the allowed range
    if (lo && cmp < (month ? lo.slice(0, 7) : lo)) v = month ? lo.slice(0, 7) : lo;
    if (hi && cmp > (month ? hi.slice(0, 7) : hi)) v = month ? hi.slice(0, 7) : hi;
    emit(v); setOpen(false);
  };
  return (
    <div className={className} style={{ position: 'relative', ...style }}>
      <TextInput
        label={label} name={name} value={text} onChange={(e) => setText(e.target.value)} onBlur={typed} onKeyDown={(e) => { if (e.key === 'Enter') typed(); }}
        placeholder={placeholder ?? (month ? 'MM/YYYY' : DATE_FORMAT)} required={required} disabled={disabled} inputMode="numeric"
        rightSection={<button type="button" className="wheel-open" onClick={openSheet} disabled={disabled} aria-label="Pick">{CAL}</button>}
      />
      <WheelSheet opened={open} onClose={() => setOpen(false)} title={label || (month ? 'Month' : 'Date')} onDone={done} onClear={!required ? () => { emit(''); setOpen(false); } : undefined}>
        {!month && <WheelColumn items={days} value={Math.min(pick.d, dim)} onChange={(d) => setPick((p) => ({ ...p, d }))} width="22%" label="Day" />}
        <WheelColumn items={months} value={pick.m} onChange={(m) => setPick((p) => ({ ...p, m }))} width={month ? '60%' : '48%'} label="Month" />
        <WheelColumn items={years} value={pick.y} onChange={(y) => setPick((p) => ({ ...p, y }))} width={month ? '40%' : '30%'} label="Year" />
      </WheelSheet>
    </div>
  );
}

export function DateField(props) { return <WheelDate {...props} />; }
// A month is stored as "YYYY-MM" (as before).
export function MonthField(props) { return <WheelDate month {...props} />; }

// The text of an <option>, and every option inside it (also through fragments and optgroups).
function collectOptions(children, out = []) {
  Children.forEach(children, (o) => {
    if (!isValidElement(o)) return;
    if (o.type === 'option') {
      const label = Children.toArray(o.props.children).join('');
      out.push({ value: o.props.value !== undefined ? String(o.props.value) : label, label, disabled: !!o.props.disabled });
    } else if (o.props?.children) collectOptions(o.props.children, out);
  });
  return out;
}

// A drop-down that opens as a spinning wheel. Same props as before: value, onChange(event) and <option> children.
export function Sel({ label, children, value, placeholder, required, disabled, name, onChange, className, style, ...rest }) {
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);
  const all = collectOptions(children);
  const blankOpt = all.find((o) => o.value === '' && !o.disabled);
  const items = all.filter((o) => !(o.value === '' && o.disabled)).map((o) => ({ ...o, label: o.label || '—' }));
  const cur = all.find((o) => o.value === String(value ?? '') && !(o.value === '' && o.disabled));
  const ph = placeholder ?? (lang === 'bn' ? 'বাছুন…' : 'Select…');
  const pick = (v) => { setOpen(false); if (v !== undefined && v !== String(value ?? '')) onChange?.({ target: { value: v, name }, currentTarget: { value: v, name } }); };
  return (
    <div className={className} style={{ position: 'relative', ...style }}>
      <InputBase
        component="button" type="button" label={label} required={required} disabled={disabled} pointer
        rightSection={<Icon name="chevron" size={14} />} rightSectionPointerEvents="none" onClick={() => setOpen(true)} {...rest}
      >
        <span className={cur && (cur.value !== '' || cur.label) ? '' : 'wheel-ph'}>{cur && (cur.value !== '' || cur.label) ? cur.label : ph}</span>
      </InputBase>
      {required && <input className="wheel-valid" tabIndex={-1} required value={value ?? ''} onChange={() => {}} aria-hidden />}
      {open && <WheelSelect title={label || ph} items={items} value={cur ? cur.value : items[0]?.value} onPick={pick} allowBlank={!!blankOpt && !required} />}
    </div>
  );
}

export function Txt({ label, placeholder, ...rest }) {
  const ph = usePlaceholder(label, placeholder, rest['aria-label'] || rest.title || rest.name);
  return <Textarea label={label} placeholder={ph} rows={3} {...rest} />;
}

// Inside a table, an input with no label of its own takes its column heading as the placeholder.
const fromColumnHeading = (el) => {
  const td = el?.closest?.('td');
  const th = td?.closest('table')?.tHead?.rows[0]?.cells[td.cellIndex];
  const text = th?.textContent?.replace(/[↕▲▼]/g, '').trim();
  if (text) el.placeholder = text;
};

// Remembers what was typed in each field (per browser) and offers it back as suggestions, like DM-N-14 in Vehicle No.
const sgKey = (label, rest) => {
  const raw = typeof label === 'string' ? label : rest['aria-label'] || rest.name || '';
  return String(raw).toLowerCase().replace(/\s*\d+$/, '').replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 40);
};
const readHistory = (k) => { try { return JSON.parse(localStorage.getItem(`sg:${k}`) || '[]'); } catch { return []; } };
const remember = (k, v) => {
  const t = String(v || '').trim();
  if (!k || t.length < 2 || t.length > 60) return;
  try { localStorage.setItem(`sg:${k}`, JSON.stringify([t, ...readHistory(k).filter((x) => x !== t)].slice(0, 40))); } catch { /* storage full or blocked */ }
};

export function Inp({ type = 'text', label, placeholder, ...rest }) {
  const ph = usePlaceholder(label, placeholder, rest['aria-label'] || rest.title || rest.name);
  if (NATIVE.includes(type)) return <input type={type} {...rest} />;
  if (type === 'date') return <DateField label={label} placeholder={placeholder} {...rest} />;
  if (type === 'month') return <MonthField label={label} placeholder={placeholder} {...rest} />;
  const bare = !label && placeholder === undefined && !rest['aria-label'] && !rest.title;
  const suggest = type === 'text' && !rest.readOnly && !rest.disabled && !rest.list;
  const key = suggest ? sgKey(label, rest) : '';
  const opts = key ? readHistory(key) : [];
  const listId = key ? `sg-${key}` : undefined;
  const { onBlur, ...others } = rest;
  return (
    <>
      <TextInput type={type} label={label} placeholder={ph} ref={bare ? fromColumnHeading : undefined} autoComplete="off" list={listId} {...others}
        onBlur={(e) => { if (key) remember(key, e.target.value); onBlur?.(e); }} />
      {listId && opts.length > 0 && <datalist id={listId}>{opts.map((o) => <option key={o} value={o} />)}</datalist>}
    </>
  );
}
