import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Inp } from './Inputs.jsx';
import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@mantine/hooks';

// Type to search parties (English or Bangla, typo-tolerant), then choose one. Reports the party id.
export default function PartyPicker({ value, valueLabel = '', onChange, label }) {
  const { t } = useI18n();
  const [q, setQ] = useState(valueLabel);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (valueLabel) setQ(valueLabel); }, [valueLabel]); // a saved record fills in after the form opens
  const [dq] = useDebouncedValue(q, 200);
  const { data: options0 } = useQuery({ queryKey: ['party-options', dq], queryFn: () => api('GET', `/api/parties/options?q=${encodeURIComponent(dq)}`), enabled: open });
  const options = options0 ?? [];
  return (
    <div className="job-picker">
      <Inp label={label} value={q} placeholder={t('search')} autoComplete="off"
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
      <Inp type="hidden" value={value || ''} required readOnly />
    </div>
  );
}
