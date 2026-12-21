// Mantine-based inputs with the same props the old plain inputs had (value + onChange(event)), so pages did not need rewriting.
// Every input gets a placeholder; dates can be typed (DD/MM/YYYY) or picked.
import { Children, isValidElement } from 'react';
import { NativeSelect, Textarea, TextInput } from '@mantine/core';
import { DateInput } from '@mantine/dates';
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

export function DateField({ label, value, onChange, placeholder, required, disabled, min, max, className, style, name }) {
  return (
    <DateInput
      label={label} name={name} value={value || null} onChange={(v) => fire(onChange, v || '')}
      valueFormat={DATE_FORMAT} dateParser={parseTypedDate} placeholder={placeholder ?? DATE_FORMAT} required={required} disabled={disabled}
      clearable={!required} minDate={min} maxDate={max} className={className} style={style} popoverProps={{ withinPortal: true }}
    />
  );
}

// A month is stored as "YYYY-MM" (as before); the picker works with the first day of that month.
export function MonthField({ label, value, onChange, placeholder, required, disabled, className, style }) {
  return (
    <DateInput
      label={label} value={value ? `${value}-01` : null} onChange={(v) => fire(onChange, v ? String(v).slice(0, 7) : '')}
      valueFormat="MM/YYYY" dateParser={parseTypedMonth} placeholder={placeholder ?? 'MM/YYYY'} required={required} disabled={disabled} clearable={!required}
      minLevel="year" defaultLevel="year" className={className} style={style} popoverProps={{ withinPortal: true }}
    />
  );
}

export function Sel({ label, children, value, placeholder, required, ...rest }) {
  const { lang } = useI18n();
  const options = Children.toArray(children);
  const hasBlank = options.some((o) => isValidElement(o) && o.props.value === '');
  const blank = !hasBlank && (value === '' || value == null);
  return (
    <NativeSelect label={label} value={value ?? ''} required={required} {...rest}>
      {blank && <option value="" disabled>{placeholder ?? (lang === 'bn' ? 'বাছুন…' : 'Select…')}</option>}
      {children}
    </NativeSelect>
  );
}

export function Txt({ label, placeholder, ...rest }) {
  const ph = usePlaceholder(label, placeholder, rest['aria-label'] || rest.title || rest.name);
  return <Textarea label={label} placeholder={ph} autosize minRows={2} {...rest} />;
}

// Inside a table, an input with no label of its own takes its column heading as the placeholder.
const fromColumnHeading = (el) => {
  const td = el?.closest?.('td');
  const th = td?.closest('table')?.tHead?.rows[0]?.cells[td.cellIndex];
  const text = th?.textContent?.replace(/[↕▲▼]/g, '').trim();
  if (text) el.placeholder = text;
};

export function Inp({ type = 'text', label, placeholder, ...rest }) {
  const ph = usePlaceholder(label, placeholder, rest['aria-label'] || rest.title || rest.name);
  if (NATIVE.includes(type)) return <input type={type} {...rest} />;
  if (type === 'date') return <DateField label={label} placeholder={placeholder} {...rest} />;
  if (type === 'month') return <MonthField label={label} placeholder={placeholder} {...rest} />;
  const bare = !label && placeholder === undefined && !rest['aria-label'] && !rest.title;
  return <TextInput type={type} label={label} placeholder={ph} ref={bare ? fromColumnHeading : undefined} {...rest} />;
}
