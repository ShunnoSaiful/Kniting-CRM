import { PrintGate } from '../lib/perm.jsx';
import FitWidth from '../components/FitWidth.jsx';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import Field from '../components/Field.jsx';
import { SalarySheet, PaySlip, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { Inp } from '../components/Inputs.jsx';

const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit' }).format(new Date());
const errMsg = (err, t) => (err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
const whole = (n) => Math.round(Number(n)).toLocaleString('en-US');

// One cell you can click and type in. Saves when you leave it or press Enter; Esc puts the old value back.
function Cell({ row, field, text, disabled, onSave, width }) {
  const [v, setV] = useState(String(row[field] ?? ''));
  const [bad, setBad] = useState(false);
  useEffect(() => { setV(String(row[field] ?? '')); }, [row[field]]);
  async function commit() {
    if (v === String(row[field] ?? '')) return;
    try { setBad(false); await onSave(row.id, field, v); } catch { setBad(true); setV(String(row[field] ?? '')); }
  }
  return (
    <Inp className={`cell${bad ? ' bad' : ''}${text ? ' cell-text' : ''}`} style={{ width }} value={v} disabled={disabled} inputMode={text ? 'text' : 'decimal'}
      onChange={(e) => setV(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(String(row[field] ?? '')); e.currentTarget.blur(); } }} />
  );
}

export default function Salary({ user }) {
  const { t } = useI18n();
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [printing, setPrinting] = useState(null); // 'sheet' or a row
  const [ask, setAsk] = useState(null); // {message, yes} pop-up confirmation
  const co = useCompany();
  const canEdit = user.is_admin || user.permissions.salary?.can_create;
  const load = useCallback(() => api('GET', `/api/salary/sheet?month=${month}`).then(setData).catch((e) => setError(errMsg(e, t))), [month, t]);
  useEffect(() => { setData(null); setError(''); load(); }, [load]);

  const run = (fn) => async (...a) => { setError(''); try { await fn(...a); } catch (e) { setError(errMsg(e, t)); throw e; } };
  const create = run(async () => setData(await api('POST', '/api/salary/sheet', { month })));
  const status = run(async (what) => setData(await api('POST', `/api/salary/sheet/${month}/${what}`)));
  const remove = run(async (r) => { await api('DELETE', `/api/salary/rows/${r.id}`); await load(); });
  const save = run(async (id, field, value) => {
    const row = await api('PATCH', `/api/salary/rows/${id}`, { [field]: value });
    await load(); return row;
  });
  const [slip, setSlip] = useState(null);
  function print(what) { setPrinting(what); setTimeout(() => { window.addEventListener('afterprint', () => setPrinting(null), { once: true }); printNow(); }, 150); }

  const final = data?.status === 'final';
  const lock = !canEdit || final;
  const T = data?.totals;
  const numL = (r, f, w = 62) => <td className="info-cell num">{f === 'gross' ? whole(r[f]) : r[f]}</td>; // fixed by the Employee page, shown as plain text
  const num = (r, f, w = 62) => <td><Cell row={r} field={f} disabled={lock} onSave={save} width={w} /></td>;
  return (
    <section>
      <div className="toolbar">
        <Inp type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ maxWidth: 170 }} aria-label={t('exMonth')} />
        {data?.exists && <span className={`badge ${final ? 'ok' : ''}`}>{final ? t('shFinal') : t('shDraft')}</span>}
        <span style={{ flex: 1 }} />
        {data?.exists && !final && canEdit && <button className="secondary" onClick={() => setAdding(true)}>{t('shAdd')}</button>}
        {data?.exists && !final && user.is_admin && data.rows.length > 0 && <button onClick={() => setAsk({ message: t('shFinalizeAsk'), yes: () => status('finalize') })}>{t('shFinalize')}</button>}
        {data?.exists && final && user.is_admin && <button className="secondary" onClick={() => status('reopen')}>{t('shReopen')}</button>}
        {data?.exists && <button disabled={!final} title={final ? '' : t('shPrintHint')} onClick={() => print('sheet')}>{t('slPrintSheet')}</button>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {data && !data.exists && (
        <p>{t('shNone')} {canEdit && <button onClick={create}>{t('shCreate')} {month}</button>}</p>
      )}
      {data?.exists && (
        <FitWidth><div className="wide-scroll">
          <table className="sheet-edit">
            <thead><tr>
              <th>{t('shSl')}</th><th>{t('stName')}</th><th>{t('slDesignation')}</th><th>{t('empJoining')}</th><th>{t('shGross')}</th><th>{t('shDom')}</th><th>{t('shWork')}</th><th>{t('slAbsent')}</th><th>{t('shPresent')}</th>
              <th>{t('shPerDay')}</th><th>{t('slTotalSalary')}</th><th>{t('shOtDay')}</th><th>{t('slOtAllow')}</th><th>{t('slDoubleMc')}</th><th>{t('slNightBill')}</th><th>{t('slAttBonus')}</th><th>{t('slMobileBill')}</th><th>{t('slDeduct')}</th><th>{t('shTotal')}</th><th />
            </tr></thead>
            <tbody>
              {data.rows.length === 0 && <tr><td colSpan={20} className="muted">{t('shEmpty')}</td></tr>}
              {data.rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  <td className="info-cell">{r.name_en}</td>
                  <td className="info-cell">{r.designation}</td>
                  <td className="info-cell">{r.joining_date || ''}</td>
                  {numL(r, 'gross', 64)}{numL(r, 'dom', 34)}{numL(r, 'work_days', 34)}{num(r, 'absent', 38)}{num(r, 'present', 38)}
                  <td className="num">{whole(r.per_day)}</td><td className="num">{whole(r.total_salary)}</td>
                  {num(r, 'ot_days', 38)}{num(r, 'ot_allowance', 58)}{num(r, 'double_mc', 58)}{num(r, 'night_bill', 52)}{num(r, 'attendance_bonus', 52)}{num(r, 'mobile_bill', 52)}{num(r, 'deduction', 56)}
                  <td className="num"><b>{whole(r.total_amount)}</b></td>
                  <td className="actions">
                    {final && <button className="link" onClick={() => print(r)}>{t('slSlip')}</button>}
                    {!final && user.is_admin && <button className="link danger" onClick={() => setAsk({ message: `${t('delete')}: ${r.name_en}?`, yes: () => remove(r) })} aria-label={t('delete')}>×</button>}
                  </td>
                </tr>
              ))}
            </tbody>
            {T && data.rows.length > 0 && (
              <tfoot><tr><td colSpan={4}>{t('exTotal')}</td><td className="num">{whole(T.gross)}</td><td colSpan={5} /><td className="num">{whole(T.total_salary)}</td><td />
                <td className="num">{whole(T.ot_allowance)}</td><td className="num">{whole(T.double_mc)}</td><td className="num">{whole(T.night_bill)}</td><td className="num">{whole(T.attendance_bonus)}</td><td className="num">{whole(T.mobile_bill)}</td><td className="num">{whole(T.deduction)}</td><td className="num">{whole(T.total_amount)}</td><td /></tr></tfoot>
            )}
          </table>
        </div></FitWidth>
      )}
      {ask && (
        <Modal title={t('warning')} onClose={() => setAsk(null)}>
          <p>{ask.message}</p>
          <div className="form-actions"><button type="button" className="secondary" onClick={() => setAsk(null)}>{t('cancel')}</button><button type="button" onClick={() => { const y = ask.yes; setAsk(null); y(); }}>OK</button></div>
        </Modal>
      )}
      {adding && <AddDialog month={month} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {slip && co && (
        <Modal title={`${t('slSlip')} — ${slip.name_en}`} onClose={() => setSlip(null)} xwide onPrint={() => print(slip)}>
          <div className="paper"><PaySlip co={co} r={slip} month={month} /></div>
        </Modal>
      )}
      {printing && co && data && createPortal(<div className="printable print-only">{printing === 'sheet' ? <SalarySheet co={co} d={data} /> : <PaySlip co={co} r={printing} month={month} />}</div>, document.body)}
    </section>
  );
}

function AddDialog({ month, onClose, onDone }) {
  const { t } = useI18n();
  const [emps, setEmps] = useState([]);
  const [empId, setEmpId] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api('GET', '/api/employees').then(setEmps).catch(() => {}); }, []);
  async function submit(e) {
    e.preventDefault();
    if (!empId) return setError(t('empPick'));
    try { await api('POST', `/api/salary/sheet/${month}/rows`, { employee_id: Number(empId) }); onDone(); } catch (err) { setError(errMsg(err, t)); }
  }
  return (
    <Modal title={t('shAdd')} onClose={onClose}>
      <form onSubmit={submit}>
        <Field as="select" label={t('nav.employee')} value={empId} onChange={(e) => setEmpId(e.target.value)} autoFocus>
          <option value="">—</option>
          {emps.map((e) => <option key={e.id} value={e.id}>{e.code} — {e.name_en}{e.designation ? ` (${e.designation})` : ''}</option>)}
        </Field>
        <p className="muted">{t('empAddNote')}</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}
