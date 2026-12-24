import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import { Inp, Sel } from '../components/Inputs.jsx';
import Icon from '../components/Icon.jsx';

// Everything that was deleted lands here. Only the Admin sees this page: restore an item, or delete it for good.
export default function Trash() {
  const { t } = useI18n();
  const [data, setData] = useState({ types: [], rows: [] });
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => api('GET', `/api/trash?type=${encodeURIComponent(type)}&q=${encodeURIComponent(q)}`).then(setData).catch((e) => setError(e.message)), [type, q]);
  useEffect(() => { const h = setTimeout(load, 200); return () => clearTimeout(h); }, [load]);

  const act = async (fn, ok) => {
    setError(''); setMsg('');
    try { await fn(); setMsg(ok); load(); } catch (e) { setError(e instanceof ApiError || e.message ? e.message : String(e)); }
  };
  const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false }).replace(',', '') : '');

  return (
    <section>
      <div className="toolbar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <Sel label={t('trashType')} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{t('trashAll')}</option>
          {data.types.map((x) => <option key={x.key} value={x.key}>{x.title}</option>)}
        </Sel>
        <Inp label={t('search')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} />
      </div>
      {error && <p className="error">{error}</p>}
      {msg && <p className="notice">{msg}</p>}
      <table>
        <thead><tr><th>{t('trashType')}</th><th>{t('trashItem')}</th><th>{t('trashDeletedAt')}</th><th>{t('trashDeletedBy')}</th><th>{t('trashReason')}</th><th>{t('actions')}</th></tr></thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan="6" className="muted">{t('trashEmpty')}</td></tr>}
          {data.rows.map((r) => (
            <tr key={`${r.type}-${r.id}`}>
              <td>{r.title}</td><td>{r.label}</td><td>{when(r.deleted_at)}</td><td>{r.deleted_by_name || ''}</td><td>{r.reason || ''}</td>
              <td className="actions">
                <button className="link" onClick={() => act(() => api('POST', `/api/trash/${r.type}/${r.id}/restore`), t('trashRestored'))}>{t('trashRestore')}</button>
                <button className="link danger" onClick={() => setConfirm(r)}><Icon name="trash" size={14} /> {t('trashDeleteForever')}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {confirm && (
        <Modal title={t('trashDeleteForever')} onClose={() => setConfirm(null)}>
          <p>{t('trashConfirm')}</p>
          <p><b>{confirm.title}</b>: {confirm.label}</p>
          <div className="form-actions">
            <button type="button" className="secondary" onClick={() => setConfirm(null)}>{t('cancel')}</button>
            <button type="button" className="danger" onClick={() => { const r = confirm; setConfirm(null); act(() => api('DELETE', `/api/trash/${r.type}/${r.id}`), t('trashGone')); }}>{t('trashDeleteForever')}</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
