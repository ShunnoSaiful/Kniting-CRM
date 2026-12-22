import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Inp } from './Inputs.jsx';
import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@mantine/hooks';

const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });

// Search Jobs of the chosen party (by Job ID, buyer or order). Reports the whole Job record so the form can show its details.
export default function JobPicker({ partyId, value, onChange, label, showStock = true, anyParty = false, via = '' }) {
  const enabled = !!partyId || anyParty;
  const { t } = useI18n();
  const [q, setQ] = useState(value?.job_id || '');
  const [open, setOpen] = useState(false);
  useEffect(() => { if (value?.job_id) setQ(value.job_id); }, [value?.job_id]); // a saved line fills in after the form opens
  const [dq] = useDebouncedValue(q, 150);
  const { data: options0 } = useQuery({ queryKey: ['job-options', partyId, via, dq], queryFn: () => api('GET', `/api/job-options?${partyId ? `party_id=${partyId}&` : ''}${via ? `via=${via}&` : ''}q=${encodeURIComponent(dq)}`), enabled: open && enabled });
  const options = options0 ?? [];
  return (
    <div className="job-picker">
      <Inp value={q} aria-label={label} placeholder={enabled ? 'A001' : t('pickPartyFirst')} disabled={!enabled} autoComplete="off"
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (value) onChange(null); }} />
      {open && enabled && (
        <ul className="picker" role="listbox">
          {options.map((o) => (
            <li key={o.id} role="option" onMouseDown={(e) => { e.preventDefault(); onChange(o); setQ(o.job_id); setOpen(false); }}>
              <strong>{o.job_id}</strong> {partyId && o.party_id && String(o.party_id) !== String(partyId) && <span className="badge wait">sub-contracted</span>} {o.buyer || ''} {o.order_no || ''} {showStock && <span className="muted">· {kg(o.in_store)} kg</span>}
            </li>
          ))}
          {!options.length && <li className="muted">{t('noRows')}</li>}
        </ul>
      )}
    </div>
  );
}
