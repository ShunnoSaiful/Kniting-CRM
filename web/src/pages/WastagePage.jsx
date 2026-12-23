import { useEffect, useState } from 'react';
import StatStrip from '../components/StatStrip.jsx';
import { todayDhaka, sumBy, fmt } from '../lib/stats.js';
import HeadTabs from '../components/HeadTabs.jsx';
import { createPortal } from 'react-dom';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useList } from '../hooks.js';
import { useSearchParams } from 'react-router-dom';
import ApproveItems, { StatusBadge } from '../components/ApproveItems.jsx';
import Modal from '../components/Modal.jsx';
import DataTable from '../components/DataTable.jsx';
import Field from '../components/Field.jsx';
import { WastageSheet, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { Inp } from '../components/Inputs.jsx';
import { canDo, PrintGate } from '../lib/perm.jsx';

const API = '/api/wastage-delivery';
const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const errMsg = (err, t) => (err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
const BLANK = () => ({ description: '', bag_roll: '', qty: '', rate: '' });

export default function WastagePage({ user }) {
  const { t, money } = useI18n();
  const [q, setQ] = useState('');
  const [rows, load] = useList(API, q);
  const [dialog, setDialog] = useState(null);
  const canCreate = user.is_admin || user.permissions.wastage_delivery?.can_create;
  const showMoney = user.is_admin || user.permissions.wastage_delivery?.can_see_money;
  const [sp, setSp] = useSearchParams();
  useEffect(() => { const o = sp.get('open'); if (o) { setDialog({ type: 'view', id: Number(o) }); setSp({}, { replace: true }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => { setDialog(null); load(); };
  return (
    <section>
      <div className="toolbar">
        <span style={{ flex: 1 }} />
        <HeadTabs show={canCreate} actions={[[t('wdAdd'), () => setDialog({ type: 'form' })]]} />
      </div>
      <StatStrip items={[
        { label: t('stTotalChallans'), value: fmt(rows.length, 0), icon: 'wastage_delivery', sub: t('stAllTime') },
        { label: t('stApproved'), value: fmt(rows.filter((r) => r.approved).length, 0), icon: 'check', tone: 'ok' },
        { label: t('stAwait'), value: fmt(rows.filter((r) => !r.approved).length, 0), icon: 'doc_notice', tone: 'warn' },
        { label: t('stTotalQty'), value: `${fmt(sumBy(rows, (r) => r.total_qty))} kg`, icon: 'store', tone: 'info' },
        showMoney && { label: t('wdAmount'), value: `৳ ${fmt(sumBy(rows, (r) => r.amount), 2)}`, icon: 'bill', tone: 'violet' },
      ]} />
      <DataTable
        quick={[{ key: 'ok', label: t('stApproved'), test: (r) => !!r.approved }, { key: 'no', label: t('stNotApproved'), test: (r) => !r.approved }]}
        columns={[
          { key: 'challan_no', label: t('challanNo') },
          { key: 'doc_date', label: t('date') },
          { key: 'name', label: t('wdName') },
          { key: 'items', label: t('wdDescription') },
          { key: 'total_qty', label: t('qtyKg'), num: true, render: (r) => kg(r.total_qty) },
          showMoney && { key: 'amount', label: t('wdAmount'), num: true, render: (r) => money(r.amount) },
          { key: 'bill_no', label: t('wdBill') },
          { key: 'approved', label: t('status'), render: (r) => <StatusBadge r={r} /> },
        ]}
        rows={rows}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('view')}</button>
            <PrintGate><button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('print')}</button></PrintGate>
            <ApproveItems user={user} apiBase="/api/wastage-delivery" row={r} onDone={load} />
            {canDo(user, 'wastage_delivery', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', id: r.id })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <Form id={dialog.id} showMoney={showMoney} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'view' && <View id={dialog.id} user={user} onClose={() => setDialog(null)} />}
      {dialog?.type === 'delete' && <Remove row={dialog.row} onClose={() => setDialog(null)} onDone={done} />}
    </section>
  );
}

function Form({ id, showMoney, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ doc_date: today(), name: '', received_by: '', receiver_contact: '', remarks: '' });
  const [lines, setLines] = useState([BLANK()]);
  const [challanNo, setChallanNo] = useState('');
  const [paid, setPaid] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setLine = (i, patch) => setLines(lines.map((l, x) => (x === i ? { ...l, ...patch } : l)));

  useEffect(() => {
    if (!id) { api('GET', '/api/challan-number/next').then((r) => setChallanNo(r.challan_no)).catch(() => {}); return; }
    api('GET', `${API}/${id}`).then(({ challan: c }) => {
      setChallanNo(c.challan_no);
      setF({ doc_date: c.doc_date, name: c.name, received_by: c.received_by ?? '', receiver_contact: c.receiver_contact ?? '', remarks: c.remarks ?? '' });
      setLines(c.lines.map((l) => ({ description: l.description, bag_roll: l.bag_roll ?? '', qty: String(l.qty), rate: l.rate === undefined ? '' : String(l.rate) })));
    });
  }, [id]);

  async function save(confirm = false) {
    setError(''); setBusy(true);
    try {
      const body = { ...f, confirm, lines };
      if (id) await api('PUT', `${API}/${id}`, body); else await api('POST', API, body);
      onSaved();
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409 && err.body.paid) setPaid(err.body.paid); else setError(errMsg(err, t));
    }
  }
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  return (
    <Modal title={`${id ? t('edit') + ' — ' : ''}${t('nav.wastage_delivery')}`} onClose={onClose} xwide>
      <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="job-form">
        <div className="grid4">
          <label>{t('challanNo')}<Inp value={challanNo} title={id ? '' : t('autoNo')} readOnly tabIndex={-1} className="readonly" /></label>
          <Field label={t('date')} type="date" value={f.doc_date} onChange={set('doc_date')} required />
          <Field label={t('wdName')} value={f.name} onChange={set('name')} required />
          <Field label={t('receivedByName')} value={f.received_by} onChange={set('received_by')} />
          <Field label={t('receiverContact')} value={f.receiver_contact} onChange={set('receiver_contact')} />
          <div className="span-all" style={{ gridColumn: 'span 3' }}><Field label={t('remarks')} value={f.remarks} onChange={set('remarks')} /></div>
        </div>
        <div className="lines-box tall">
          <table className="lines">
            <thead><tr><th style={{ width: '38%' }}>{t('wdDescription')}</th><th>{t('wdBagRoll')}</th><th className="num">{t('qtyKg')}</th>{showMoney && <th className="num">{t('wdRate')}</th>}<th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td><Inp value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} aria-label={`description ${i + 1}`} /></td>
                  <td><Inp value={l.bag_roll} onChange={(e) => setLine(i, { bag_roll: e.target.value })} aria-label={`bag/roll ${i + 1}`} /></td>
                  <td><Inp type="number" min="0" step="0.001" className="num" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label={`qty ${i + 1}`} /></td>
                  {showMoney && <td><Inp type="number" min="0" step="0.01" className="num" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} aria-label={`rate ${i + 1}`} /></td>}
                  <td className="x">{lines.length > 1 && <button type="button" className="link danger" onClick={() => setLines(lines.filter((_, x) => x !== i))} aria-label={`remove ${i + 1}`}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="toolbar">
          <button type="button" className="secondary" onClick={() => setLines([...lines, BLANK()])}>{t('wdAddItem')}</button>
          <span style={{ flex: 1 }} />
          {showMoney && <b>{t('wdAmount')}: ৳ {total.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>}
        </div>
        {paid && (
          <div className="warning" role="alert">
            <strong>{t('paidTitle')}</strong>
            <p>{t('paidBody')} ({paid.count}, ৳ {kg(paid.amount)})</p>
            <button type="button" onClick={() => save(true)}>{t('saveAnyway')}</button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!paid && <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit" disabled={busy}>{t('save')}</button></div>}
      </form>
    </Modal>
  );
}

function View({ id, user, onClose }) {
  const { t, money } = useI18n();
  const co = useCompany();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  const reload = () => api('GET', `${API}/${id}`).then(setData);
  useEffect(() => { reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const c = data.challan;
  const approved = !!c.approved_at;
  const showRate = c.lines.length > 0 && 'rate' in c.lines[0];
  async function approve(mode) { setError(''); try { await api('POST', `${API}/${id}/approve`, { mode }); await reload(); } catch (e) { setError(errMsg(e, t)); } }
  async function print() {
    setError('');
    try { await api('GET', `${API}/${id}/print`); setPrinting(true); setTimeout(() => { window.addEventListener('afterprint', () => setPrinting(false), { once: true }); printNow(); }, 150); }
    catch (e) { setError(errMsg(e, t)); }
  }
  return (
    <Modal title={`${t('nav.wastage_delivery')} — ${c.challan_no}`} onClose={onClose} wide>
      <div className="toolbar">
        <PrintGate><button onClick={print}>{t('print')}</button></PrintGate>
        {!approved && user.is_authorizer && <><button onClick={() => approve('online')}>{t('approveOnline')}</button><button className="secondary" onClick={() => approve('offline')}>{t('approveOffline')}</button></>}
        <span className={`badge ${approved ? 'ok' : 'wait'}`}>{approved ? `${t('approvedBy')} ${c.approved_by_name}` : t('awaitingApproval')}</span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <dl className="view-list">
        <dt>{t('date')}</dt><dd>{c.doc_date}</dd><dt>{t('wdName')}</dt><dd>{c.name}</dd>
        <dt>{t('receivedByName')}</dt><dd>{c.received_by}</dd><dt>{t('receiverContact')}</dt><dd>{c.receiver_contact}</dd>
        {c.bill && <><dt>{t('wdBill')}</dt><dd>{c.bill.bill_no}{c.bill.total !== undefined ? ` — ${money(c.bill.total)}` : ''}</dd></>}
      </dl>
      <table>
        <thead><tr><th>{t('wdDescription')}</th><th>{t('wdBagRoll')}</th><th className="num">{t('qtyKg')}</th>{showRate && <th className="num">{t('wdRate')}</th>}</tr></thead>
        <tbody>{c.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td>{l.bag_roll}</td><td className="num">{kg(l.qty)}</td>{showRate && <td className="num">{money(l.rate)}</td>}</tr>)}</tbody>
      </table>
      {printing && co && createPortal(<div className="printable print-only"><WastageSheet co={co} c={c} approval={{ userId: c.approved_by, name: c.approved_by_name, mode: c.signature_mode }} /></div>, document.body)}
    </Modal>
  );
}

function Remove({ row, onClose, onDone }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [paid, setPaid] = useState(null);
  const [error, setError] = useState('');
  async function go(confirm) {
    try { await api('DELETE', `${API}/${row.id}`, { reason, confirm }); onDone(); }
    catch (err) { if (err instanceof ApiError && err.status === 409 && err.body.paid) setPaid(err.body.paid); else setError(errMsg(err, t)); }
  }
  return (
    <Modal title={`${t('delete')} — ${row.challan_no}`} onClose={onClose}>
      <p>{t('billDeleteWarn')}</p>
      <Field label={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      {paid && <div className="warning" role="alert"><strong>{t('paidTitle')}</strong><p>{t('paidBody')} ({paid.count}, ৳ {kg(paid.amount)})</p></div>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button className="danger" onClick={() => go(!!paid)}>{paid ? t('deleteAnyway') : t('delete')}</button></div>
    </Modal>
  );
}
