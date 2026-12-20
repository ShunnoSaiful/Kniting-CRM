import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

// Type to search parties (English or Bangla, typo-tolerant), then choose one. Reports the party id.
export default function PartyPicker({ value, valueLabel = '', onChange, label }) {
  const { t } = useI18n();
  const [q, setQ] = useState(valueLabel);
  const [options, setOptions] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (valueLabel) setQ(valueLabel); }, [valueLabel]); // a saved record fills in after the form opens
  useEffect(() => {
    if (!open) return undefined;
    const h = setTimeout(() => api('GET', `/api/parties/options?q=${encodeURIComponent(q)}`).then(setOptions).catch(() => setOptions([])), 200);
    return () => clearTimeout(h);
  }, [q, open]);
  return (
    <label>{label}
      <input value={q} placeholder={t('search')} autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (value) onChange(null, ''); }} />
      {open && (
        <ul className="picker" role="listbox">
          {options.map((o) => (
            <li key={o.id} role="option" onMouseDown={(e) => { e.preventDefault(); onChange(o.id, o.name_en); setQ(o.name_en); setOpen(false); }}>
              {o.name_en}{o.name_bn ? ` / ${o.name_bn}` : ''}
            </li>
          ))}
          {!options.length && <li className="muted">{t('noRows')}</li>}
        </ul>
      )}
      <input type="hidden" value={value || ''} required readOnly />
    </label>
  );
}
