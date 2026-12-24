import { useCallback, useEffect, useState } from 'react';
import HeadTabs from '../components/HeadTabs.jsx';
import { createPortal } from 'react-dom';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import Field from '../components/Field.jsx';
import { VoucherSheet, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { Inp, Sel, Txt } from '../components/Inputs.jsx';
import { useGet } from '../hooks.js';
import { ExpenseSchema, check } from '../schemas.js';
import { canDo, PrintGate } from '../lib/perm.jsx';

const ddmmyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}`; };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const can = (user, m, a) => user.is_admin || user.permissions[m]?.[a];
const errMsg = (err, t) => (err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));

export default function Expense({ user }) {
  const { t } = useI18n();
  const [tab, setTab] = useState(can(user, 'expense', 'can_view') ? 'cash' : 'debit');
  return (
    <section>
      <div className="toolbar" role="tablist">
        {can(user, 'expense', 'can_view') && <button role="tab" aria-selected={tab === 'cash'} className={tab === 'cash' ? '' : 'secondary'} onClick={() => setTab('cash')}>{t('exCash')}</button>}
        {can(user, 'debit_balance', 'can_view') && <button role="tab" aria-selected={tab === 'debit'} className={tab === 'debit' ? '' : 'secondary'} onClick={() => setTab('debit')}>{t('exDebit')}</button>}
      </div>
      {tab === 'cash' ? <CashBook user={user} /> : <DebitBalance user={user} />}
    </section>
  );
}

function CashBook({ user }) {
  const { t, lang, money } = useI18n();
  const co = useCompany();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [dialog, setDialog] = useState(null);
  const [voucher, setVoucher] = useState(null);
  const [q, setQ] = useState('');
  const [data, load] = useGet(`/api/expense?month=${month}`);
  const canCreate = can(user, 'expense', 'can_create');
  const shown = data ? data.rows.filter((r) => !q || [r.description, r.received_by, r.category_en, r.category_bn, r.voucher_no].some((v) => v && String(v).toLowerCase().includes(q.toLowerCase()))) : [];
  const done = () => { setDialog(null); load(); };
  const catName = (r) => (lang === 'bn' && r.category_bn) || r.category_en || '';
  function printVoucher(r) {
    setVoucher({ voucherNo: r.voucher_no, date: r.entry_date, account: catName(r), receivedFrom: r.received_by || '', lines: [{ key: r.id, particulars: r.description || '', amount: r.amount }] });
    setTimeout(() => { window.addEventListener('afterprint', () => setVoucher(null), { once: true }); printNow(); }, 150);
  }
  async function remove(r) {
    const reason = window.prompt(t('reason'));
    if (reason === null) return;
    await api('DELETE', `/api/expense/${r.id}`, { reason }); load();
  }
  return (
    <>
      <div className="toolbar">
        {canCreate && <button className="secondary" onClick={() => setDialog({ type: 'entry', kind: 'cash_received' })}>{t('exAddCash')}</button>}
        <Inp type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ maxWidth: 170 }} aria-label={t('exMonth')} />
        <Inp type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 220 }} />
        <span style={{ flex: 1 }} />
        {user.is_admin && <button className="secondary" onClick={() => setDialog({ type: 'cats' })}>{t('exCategories')}</button>}
        <PrintGate><button className="secondary" onClick={() => window.print()}>{t('print')}</button></PrintGate>
        <HeadTabs show={canCreate} actions={[[t('exAddExpense'), () => setDialog({ type: 'entry', kind: 'expense' })]]} />
      </div>
      <table>
        <thead><tr><th>{t('date')}</th><th>{t('exDesc')}</th><th className="num">{t('exCostAmt')}</th><th className="num">{t('exTotalCostAmt')}</th><th className="num">{t('exReceived')}</th><th className="num">{t('exBalance')}</th><th /></tr></thead>
        <tbody>
          {data && (
            <>
              <tr className="muted-row"><td colSpan={2}><em>{t('exBF')}</em></td><td /><td /><td /><td className="num">{money(data.brought_forward)}</td><td /></tr>
              <tr className="mr-total"><td colSpan={2}>{t('exTotal')}</td><td className="num">{money(data.totals.cost)}</td><td /><td className="num">{money(data.totals.received)}</td><td className="num">{money(data.totals.closing)}</td><td /></tr>
            </>
          )}
          {data && shown.map((r) => (
            <tr key={r.id}>
              <td>{ddmmyy(r.entry_date)}</td>
              <td>{r.description}{(r.category_en || r.received_by || r.voucher_no) && <div className="sub-note">{[catName(r), r.received_by, r.voucher_no && `${t('exVoucher')} ${r.voucher_no}`].filter(Boolean).join(' · ')}</div>}</td>
              <td className="num">{r.kind === 'expense' ? money(r.amount) : ''}</td><td className="num">{money(r.total_cost)}</td><td className="num">{r.kind === 'cash_received' ? money(r.amount) : ''}</td><td className="num"><strong>{money(r.balance)}</strong></td>
              <td className="actions">
                <button className="link" onClick={() => setDialog({ type: 'view', row: r })}>{t('view')}</button>
                {r.voucher_no && <PrintGate><button className="link" onClick={() => printVoucher(r)}>{t('print')}</button></PrintGate>}
                {canDo(user, 'expense', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'entry', kind: r.kind, row: r })}>{t('edit')}</button>}
                {user.is_admin && <button className="link danger" onClick={() => remove(r)}>{t('delete')}</button>}
              </td>
            </tr>
          ))}
          {data && !shown.length && <tr><td colSpan={7} className="muted">{t('noRows')}</td></tr>}
        </tbody>
      </table>
      {dialog?.type === 'view' && <ViewEntry row={dialog.row} catName={catName} onClose={() => setDialog(null)} onPrint={() => { const r = dialog.row; setDialog(null); printVoucher(r); }} />}
      {dialog?.type === 'entry' && <EntryForm kind={dialog.kind} row={dialog.row} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'cats' && <Categories onClose={() => setDialog(null)} />}
      {voucher && createPortal(<div className="printable print-only"><VoucherSheet co={co} d={voucher} /></div>, document.body)}
    </>
  );
}

function EntryForm({ kind, row, onClose, onSaved }) {
  const { t, lang } = useI18n();
  const [cats, setCats] = useState([]);
  const [f, setF] = useState({ entry_date: row?.entry_date || today(), category_id: row?.category_id || '', description: row?.description || '', received_by: row?.received_by || '', amount: row?.amount ?? '' });
  const [error, setError] = useState('');
  useEffect(() => { if (kind === 'expense') api('GET', '/api/expense/categories').then(setCats); }, [kind]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const bad = check(ExpenseSchema, f, t);
    if (bad) return setError(bad);
    try {
      if (row) await api('PUT', `/api/expense/${row.id}`, f); else await api('POST', '/api/expense', { ...f, kind });
      onSaved();
    } catch (err) { setError(errMsg(err, t)); }
  }
  return (
    <Modal title={kind === 'expense' ? t('exAddExpense') : t('exAddCash')} onClose={onClose} wide>
      <form noValidate onSubmit={submit}>
        <div className="grid4">
          <Field label={t('date')} type="date" value={f.entry_date} onChange={set('entry_date')} required />
          {kind === 'expense' && (
            <label style={{ gridColumn: 'span 2' }}>{t('exCategory')}
              <Sel value={f.category_id} onChange={set('category_id')} required><option value="" />{cats.map((c) => <option key={c.id} value={c.id}>{(lang === 'bn' && c.name_bn) || c.name_en}</option>)}</Sel>
            </label>
          )}
          <Field label={t('exAmount')} type="number" min="0.01" step="0.01" value={f.amount} onChange={set('amount')} required />
          <label style={{ gridColumn: kind === 'expense' ? 'span 2' : 'span 3' }}>{t('exDesc')}<Txt rows={2} value={f.description} onChange={set('description')} /></label>
          {kind === 'expense' && <label style={{ gridColumn: 'span 2' }}>{t('exRecvBy')}<Inp value={f.received_by} onChange={set('received_by')} /></label>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function Categories({ onClose }) {
  const { t } = useI18n();
  const [list, setList] = useState([]);
  const [en, setEn] = useState('');
  const [bn, setBn] = useState('');
  const [error, setError] = useState('');
  const load = () => api('GET', '/api/expense/categories?all=1').then(setList);
  useEffect(() => { load(); }, []);
  async function add(e) {
    e.preventDefault();
    try { await api('POST', '/api/expense/categories', { name_en: en, name_bn: bn }); setEn(''); setBn(''); setError(''); load(); } catch (err) { setError(errMsg(err, t)); }
  }
  return (
    <Modal title={t('exCategories')} onClose={onClose} wide>
      <form onSubmit={add} className="grid4">
        <label style={{ gridColumn: 'span 2' }}>{t('exNameEn')}<Inp value={en} onChange={(e) => setEn(e.target.value)} required /></label>
        <label style={{ gridColumn: 'span 1' }}>{t('exNameBn')}<Inp value={bn} onChange={(e) => setBn(e.target.value)} /></label>
        <button type="submit" style={{ alignSelf: 'end' }}>{t('add')}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <table>
        <thead><tr><th>{t('exNameEn')}</th><th>{t('exNameBn')}</th><th>{t('active')}</th></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id}><td>{c.name_en}</td><td>{c.name_bn}</td>
              <td><Inp type="checkbox" checked={c.active} onChange={async (e) => { await api('PUT', `/api/expense/categories/${c.id}`, { active: e.target.checked }); load(); }} aria-label={t('active')} /></td></tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

function DebitBalance({ user }) {
  const { t, money } = useI18n();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [adding, setAdding] = useState(false);
  const [data, load] = useGet(`/api/debit-balance?month=${month}`);
  const canCreate = can(user, 'debit_balance', 'can_create');
  async function clear(r) { await api('POST', `/api/debit-balance/${r.id}/clear`, {}); load(); }
  async function remove(r) {
    const reason = window.prompt(t('reason'));
    if (reason === null) return;
    await api('DELETE', `/api/debit-balance/${r.id}`, { reason }); load();
  }
  return (
    <>
      <div className="toolbar">
        <Inp type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ maxWidth: 170 }} aria-label={t('exMonth')} />
        <span style={{ flex: 1 }} />
        {canCreate && <button onClick={() => setAdding(true)}>{t('exAddRow')}</button>}
      </div>
      {data && <div className="stat-cards"><div className="stat"><span>{t('exDebit')}</span><strong>{money(data.total)}</strong></div></div>}
      <table>
        <thead><tr><th>{t('exName')}</th><th>{t('exNote')}</th><th>{t('exSince')}</th><th className="num">{t('exAmount')}</th><th /></tr></thead>
        <tbody>
          {data && data.rows.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td>{r.note}</td><td>{r.period.slice(0, 7)}</td><td className="num">{money(r.amount)}</td>
              <td className="actions">
                {canCreate && <button className="link" onClick={() => clear(r)}>{t('exClear')}</button>}
                {user.is_admin && <button className="link" onClick={() => remove(r)}>{t('delete')}</button>}
              </td></tr>
          ))}
          {data && !data.rows.length && <tr><td colSpan={5} className="muted">{t('noRows')}</td></tr>}
        </tbody>
        {data && data.rows.length > 0 && <tfoot><tr><td colSpan={3}>{t('exTotal')}</td><td className="num">{money(data.total)}</td><td /></tr></tfoot>}
      </table>
      {adding && <DebitForm month={month} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </>
  );
}

function DebitForm({ month, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ period: month, name: '', amount: '', note: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    try { await api('POST', '/api/debit-balance', f); onSaved(); } catch (err) { setError(errMsg(err, t)); }
  }
  return (
    <Modal title={t('exAddRow')} onClose={onClose} wide>
      <form noValidate onSubmit={submit}>
        <div className="grid4">
          <Field label={t('exSince')} type="month" value={f.period} onChange={set('period')} required />
          <label style={{ gridColumn: 'span 2' }}>{t('exName')}<Inp value={f.name} onChange={set('name')} required /></label>
          <Field label={t('exAmount')} type="number" min="0.01" step="0.01" value={f.amount} onChange={set('amount')} required />
          <label style={{ gridColumn: 'span 4' }}>{t('exNote')}<Inp value={f.note} onChange={set('note')} /></label>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function ViewEntry({ row, catName, onClose, onPrint }) {
  const { t } = useI18n();
  const co = useCompany();
  const d = { voucherNo: row.voucher_no, date: row.entry_date, account: catName(row), receivedFrom: row.received_by || '', lines: [{ key: row.id, particulars: row.description || '', amount: row.amount }] };
  return (
    <Modal title={row.kind === 'expense' ? t('exAddExpense') : t('exAddCash')} onClose={onClose} xwide onPrint={row.voucher_no ? onPrint : undefined}>
      <div className="paper">{co && <VoucherSheet co={co} d={d} />}</div>
    </Modal>
  );
}
