import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import Field from '../components/Field.jsx';
import JobPicker from '../components/JobPicker.jsx';
import JobInfo from '../components/JobInfo.jsx';

const kg = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
const dhakaDay = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d);
};
const join = (v) => (v || []).join(', ');

export default function Production({ user }) {
  const { t, money } = useI18n();
  const [date, setDate] = useState(dhakaDay(-1)); // opens on the previous day; '' means See All
  const [rep, setRep] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [q, setQ] = useState('');
  const canCreate = user.is_admin || user.permissions.production?.can_create;
  const load = useCallback(() => api('GET', `/api/production${date ? `?date=${date}` : ''}`).then(setRep), [date]);
  useEffect(() => { load(); }, [load]);
  const showMoney = rep && 'amount' in rep.totals;
  const done = () => { setDialog(null); load(); };

  return (
    <section>
      <div className="toolbar">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 170 }} aria-label={t('date')} />
        <button className="secondary" onClick={() => setDate('')} disabled={!date}>{t('seeAll')}</button>
        <button className="secondary" onClick={() => setDate(dhakaDay(-1))}>{t('yesterday')}</button>
        <input type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200 }} />
        <span style={{ flex: 1 }} />
        <button className="secondary" onClick={() => window.print()}>{t('print')}</button>
        {user.is_admin && <button className="secondary" onClick={() => setDialog({ type: 'machines' })}>{t('machines')}</button>}
        {canCreate && <button onClick={() => setDialog({ type: 'entry' })}>{t('add')}</button>}
      </div>
      {rep && (
        <div className="stat-cards">
          <div className="stat"><span>{t('monthQty')}</span><strong>{kg(rep.month.qty)} kg</strong></div>
          {showMoney && <div className="stat"><span>{t('monthAmount')}</span><strong>{money(rep.month.amount)}</strong></div>}
        </div>
      )}
      <table>
        <thead><tr>
          <th>MC</th><th>Job ID</th><th>{t('party')}</th><th>F/T</th><th>F/Dia</th><th>SL</th><th>GSM</th><th>{t('color')}</th>
          <th>{t('shiftA')}: {t('operator')}</th><th className="num">{t('shiftA')} {t('qtyKg')}</th><th>{t('shiftB')}: {t('operator')}</th><th className="num">{t('shiftB')} {t('qtyKg')}</th><th className="num">{t('total')}</th>{showMoney && <><th className="num">{t('rate')}</th><th className="num">{t('amount')}</th></>}<th />
        </tr></thead>
        <tbody>
          {rep && rep.rows.filter((r) => !q || [r.mc_no, r.job_code, r.party_name_en, r.fabric_type, r.operator_a, r.operator_b].some((v) => v && String(v).toLowerCase().includes(q.toLowerCase()))).map((r) => (
            <tr key={`${r.machine_id}-${r.job_pk}`}>
              <td>{r.mc_no}</td><td>{r.job_code}</td><td>{r.party_name_en}</td><td>{r.fabric_type}</td><td>{join(r.attributes.f_dia)}</td><td>{join(r.attributes.sl)}</td><td>{join(r.attributes.f_gsm)}</td><td>{join(r.attributes.color)}</td>
              <td>{r.operator_a}</td><td className="num">{kg(r.qty_a)}</td>
              <td>{r.operator_b}</td><td className="num">{kg(r.qty_b)}</td><td className="num"><strong>{kg(r.total)}</strong></td>
              {showMoney && <><td className="num">{money(r.rate)}</td><td className="num">{money(r.amount)}</td></>}
              <td className="actions">{user.is_admin && <button className="link" onClick={() => setDialog({ type: 'entries', row: r })}>{t('entries')}</button>}</td>
            </tr>
          ))}
          {rep && !rep.rows.length && <tr><td colSpan={showMoney ? 16 : 14} className="muted">{t('noRows')}</td></tr>}
        </tbody>
        {rep && rep.rows.length > 0 && (
          <tfoot><tr>
            <td colSpan={8}>{t('total')}</td><td /><td className="num">{kg(rep.totals.qty_a)}</td><td /><td className="num">{kg(rep.totals.qty_b)}</td><td className="num">{kg(rep.totals.total)}</td>
            {showMoney && <><td className="num" title={t('avgRate')}>{money(rep.totals.avg_rate)}</td><td className="num">{money(rep.totals.amount)}</td></>}<td />
          </tr></tfoot>
        )}
      </table>
      {dialog?.type === 'entry' && <EntryForm onClose={() => setDialog(null)} onSaved={done} defaultDate={dhakaDay(0)} />}
      {dialog?.type === 'machines' && <Machines onClose={() => setDialog(null)} />}
      {dialog?.type === 'entries' && <Entries row={dialog.row} date={date} onClose={() => setDialog(null)} onChanged={load} />}
    </section>
  );
}

function EntryForm({ onClose, onSaved, defaultDate }) {
  const { t } = useI18n();
  const [machines, setMachines] = useState([]);
  const [form, setForm] = useState({ entry_date: defaultDate, mc_no: '', shift: 'a', operator: '', roll: '', qty: '' });
  const [job, setJob] = useState(null);
  const [balance, setBalance] = useState(null); // { old_job, left_on, yarn_lines, rows }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  useEffect(() => { api('GET', '/api/machines').then(setMachines); }, []);

  async function save(balanceRows) {
    if (!job) return setError(t('pickJob'));
    setError(''); setBusy(true);
    try {
      await api('POST', '/api/production', { ...form, job_id: job.id, ...(balanceRows ? { balance: balanceRows } : {}) });
      onSaved();
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409 && err.body.needs_balance) {
        const nb = err.body.needs_balance;
        setBalance({ ...nb, rows: nb.yarn_lines.map((l) => ({ yarn_line_id: l.id, bag_ctn: '', qty: '' })) });
      } else setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }

  if (balance) {
    return (
      <Modal title={`${t('balanceYarn')} — ${balance.old_job}`} onClose={() => setBalance(null)} wide>
        <p>{t('balanceBody')} <strong>{balance.old_job}</strong> ({balance.left_on})</p>
        <table className="lines">
          <thead><tr><th>Count</th><th>Brand</th><th>Lot</th><th>Bag/CTN</th><th className="num">{t('qtyKg')}</th></tr></thead>
          <tbody>{balance.yarn_lines.map((l, i) => (
            <tr key={l.id}>
              <td>{l.count}</td><td>{l.brand}</td><td>{l.lot}</td>
              <td><input value={balance.rows[i].bag_ctn} aria-label={`balance bag ${i + 1}`} onChange={(e) => setBalance({ ...balance, rows: balance.rows.map((r, x) => (x === i ? { ...r, bag_ctn: e.target.value } : r)) })} /></td>
              <td><input type="number" min="0" step="0.001" className="num" value={balance.rows[i].qty} aria-label={`balance qty ${i + 1}`} onChange={(e) => setBalance({ ...balance, rows: balance.rows.map((r, x) => (x === i ? { ...r, qty: e.target.value } : r)) })} /></td>
            </tr>
          ))}</tbody>
        </table>
        <p className="muted">{t('balanceHint')}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={() => setBalance(null)}>{t('cancel')}</button>
          <button type="button" disabled={busy} onClick={() => save(balance.rows)}>{t('saveEntry')}</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={t("nav.production")} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save(null); }}>
        <div className="grid4">
          <Field label={t('date')} type="date" value={form.entry_date} onChange={set('entry_date')} required />
          <label>MC No
            <input list="mc-list" value={form.mc_no} onChange={set('mc_no')} required autoComplete="off" />
            <datalist id="mc-list">{machines.map((m) => <option key={m.id} value={m.mc_no} />)}</datalist>
          </label>
          <label>{t('shift')}
            <select value={form.shift} onChange={set('shift')}><option value="a">A</option><option value="b">B</option></select>
          </label>
          <Field label={t('operator')} value={form.operator} onChange={set('operator')} />
          <Field label={t('roll')} value={form.roll} onChange={set('roll')} />
          <Field label={t('qtyKg')} type="number" min="0" step="0.001" value={form.qty} onChange={set('qty')} required />
          <label style={{ gridColumn: 'span 2' }}>Job ID <JobPicker anyParty value={job} label="job" onChange={setJob} /></label>
        </div>
        {job && <div className="job-detail-box"><JobInfo job={job} /></div>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button>
          <button type="submit" disabled={busy}>{t('save')}</button>
        </div>
      </form>
    </Modal>
  );
}

function Machines({ onClose }) {
  const { t } = useI18n();
  const [list, setList] = useState([]);
  const [no, setNo] = useState('');
  const [error, setError] = useState('');
  const load = () => api('GET', '/api/machines?all=1').then(setList);
  useEffect(() => { load(); }, []);
  const fail = (e) => setError(e instanceof ApiError && e.body?.error ? e.body.error : t('serverError'));
  async function add(e) { e.preventDefault(); setError(''); try { await api('POST', '/api/machines', { mc_no: no }); setNo(''); load(); } catch (err) { fail(err); } }
  async function patch(m, body) { setError(''); try { await api('PUT', `/api/machines/${m.id}`, body); load(); } catch (err) { fail(err); } }
  return (
    <Modal title={t('machines')} onClose={onClose} wide>
      <form onSubmit={add} className="toolbar"><input value={no} onChange={(e) => setNo(e.target.value)} placeholder="MC no" aria-label="MC no" style={{ maxWidth: 160 }} /><button type="submit" disabled={!no.trim()}>{t('add')}</button></form>
      {error && <p className="error" role="alert">{error}</p>}
      <table>
        <thead><tr><th>MC</th><th>{t('askBalance')}</th><th>{t('active')}</th></tr></thead>
        <tbody>{list.map((m) => (
          <tr key={m.id}>
            <td>{m.mc_no}</td>
            <td><input type="checkbox" checked={m.job_change_prompt} onChange={(e) => patch(m, { job_change_prompt: e.target.checked })} aria-label={`prompt ${m.mc_no}`} /></td>
            <td><input type="checkbox" checked={m.active} onChange={(e) => patch(m, { active: e.target.checked })} aria-label={`active ${m.mc_no}`} /></td>
          </tr>
        ))}</tbody>
      </table>
    </Modal>
  );
}

function Entries({ row, date, onClose, onChanged }) {
  const { t, money } = useI18n();
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api('GET', `/api/production/entries?machine_id=${row.machine_id}&job_id=${row.job_pk}${date ? `&date=${date}` : ''}`).then(setList), [row, date]);
  useEffect(() => { load(); }, [load]);
  const showMoney = list.length > 0 && 'amount' in list[0];
  async function saveEdit() { await api('PUT', `/api/production/${edit.id}`, { qty: edit.qty, operator: edit.operator, roll: edit.roll, shift: edit.shift, entry_date: edit.entry_date }); setEdit(null); await load(); onChanged(); }
  async function remove(e) { await api('DELETE', `/api/production/${e.id}`, { reason: 'deleted from the Production screen' }); await load(); onChanged(); }
  return (
    <Modal title={`MC ${row.mc_no} — ${row.job_code}`} onClose={onClose} xwide>
      <table>
        <thead><tr><th>{t('date')}</th><th>{t('shift')}</th><th>{t('operator')}</th><th>{t('roll')}</th><th className="num">{t('qtyKg')}</th>{showMoney && <th className="num">{t('amount')}</th>}<th /></tr></thead>
        <tbody>{list.map((e) => (edit?.id === e.id ? (
          <tr key={e.id}>
            <td><input type="date" value={edit.entry_date} onChange={(x) => setEdit({ ...edit, entry_date: x.target.value })} /></td>
            <td><select value={edit.shift} onChange={(x) => setEdit({ ...edit, shift: x.target.value })}><option value="a">A</option><option value="b">B</option></select></td>
            <td><input value={edit.operator || ''} onChange={(x) => setEdit({ ...edit, operator: x.target.value })} /></td>
            <td><input value={edit.roll || ''} onChange={(x) => setEdit({ ...edit, roll: x.target.value })} /></td>
            <td><input type="number" step="0.001" className="num" value={edit.qty} onChange={(x) => setEdit({ ...edit, qty: x.target.value })} /></td>
            {showMoney && <td />}
            <td className="actions"><button className="link" onClick={saveEdit}>{t('save')}</button><button className="link" onClick={() => setEdit(null)}>{t('cancel')}</button></td>
          </tr>
        ) : (
          <tr key={e.id}>
            <td>{e.entry_date}</td><td>{e.shift.toUpperCase()}</td><td>{e.operator}</td><td>{e.roll}</td><td className="num">{kg(e.qty)}</td>{showMoney && <td className="num">{money(e.amount)}</td>}
            <td className="actions"><button className="link" onClick={() => setEdit({ ...e })}>{t('edit')}</button><button className="link danger" onClick={() => remove(e)}>{t('delete')}</button></td>
          </tr>
        )))}</tbody>
      </table>
    </Modal>
  );
}
