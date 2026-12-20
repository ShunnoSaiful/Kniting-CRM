import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });

// Search Jobs of the chosen party (by Job ID, buyer or order). Reports the whole Job record so the form can show its details.
export default function JobPicker({ partyId, value, onChange, label, showStock = true, anyParty = false }) {
  const enabled = !!partyId || anyParty;
  const { t } = useI18n();
  const [q, setQ] = useState(value?.job_id || '');
  const [options, setOptions] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (value?.job_id) setQ(value.job_id); }, [value?.job_id]); // a saved line fills in after the form opens
  useEffect(() => {
    if (!open || !enabled) return undefined;
    const h = setTimeout(() => api('GET', `/api/job-options?${partyId ? `party_id=${partyId}&` : ''}q=${encodeURIComponent(q)}`).then(setOptions).catch(() => setOptions([])), 150);
    return () => clearTimeout(h);
  }, [q, open, partyId, enabled]);
  return (
    <div className="job-picker">
      <input value={q} aria-label={label} placeholder={enabled ? 'A001' : t('pickPartyFirst')} disabled={!enabled} autoComplete="off"
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (value) onChange(null); }} />
      {open && enabled && (
        <ul className="picker" role="listbox">
          {options.map((o) => (
            <li key={o.id} role="option" onMouseDown={(e) => { e.preventDefault(); onChange(o); setQ(o.job_id); setOpen(false); }}>
              <strong>{o.job_id}</strong> {o.buyer || ''} {o.order_no || ''} {showStock && <span className="muted">· {kg(o.in_store)} kg</span>}
            </li>
          ))}
          {!options.length && <li className="muted">{t('noRows')}</li>}
        </ul>
      )}
    </div>
  );
}
