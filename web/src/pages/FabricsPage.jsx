import { useEffect, useMemo, useState } from 'react';
import StatStrip from '../components/StatStrip.jsx';
import { todayDhaka, sumBy, fmt } from '../lib/stats.js';
import HeadTabs from '../components/HeadTabs.jsx';
import { createPortal } from 'react-dom';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useList } from '../hooks.js';
import Modal from '../components/Modal.jsx';
import DataTable from '../components/DataTable.jsx';
import Field from '../components/Field.jsx';
import PartyPicker from '../components/PartyPicker.jsx';
import { useSearchParams } from 'react-router-dom';
import ApproveItems, { StatusBadge } from '../components/ApproveItems.jsx';
import JobPicker from '../components/JobPicker.jsx';
import JobInfo from '../components/JobInfo.jsx';
import JobBoxes from '../components/JobBoxes.jsx';
import { ChallanSheet, ReceiptSheet, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { Inp, Sel } from '../components/Inputs.jsx';
import { canDo, PrintGate } from '../lib/perm.jsx';

const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const ddmmyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}`; };
const BLANK = () => ({ job: null, roll: '', qty: '' });
const BILL_LABEL = { bill: 'Bill', no_bill: 'No Bill', pending: 'Pending' };

// Fabrics Delivery (outgoing: numbered, approved, printed) and Fabrics Received (incoming: sender's number, no print).
export default function FabricsPage({ kind, user }) {
  const { t } = useI18n();
  const api_ = `/api/${kind.replace('_', '-')}`;
  const outgoing = kind === 'fabrics_delivery';
  const [q, setQ] = useState('');
  const [rows, load] = useList(api_, q);
  const [dialog, setDialog] = useState(null);
  const canCreate = user.is_admin || user.permissions[kind]?.can_create;
  const canBill = user.is_admin || user.permissions[kind]?.can_create;
  const [rowError, setRowError] = useState('');
  async function billNow(id) {
    setRowError('');
    try { await api('POST', `${api_}/${id}/bill-now`); load(); }
    catch (err) { setRowError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }
  const done = () => { setDialog(null); load(); };
  const [sp, setSp] = useSearchParams();
  useEffect(() => { const o = sp.get('open'); if (o) { setDialog({ type: 'view', id: Number(o) }); setSp({}, { replace: true }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section>
      <div className="toolbar">
        <HeadTabs show={canCreate} actions={[[t('add'), () => setDialog({ type: 'form' })]]} />
      </div>
      {rowError && <p role="alert" className="error">{rowError}</p>}
      <StatStrip items={[
        { label: t('stTotalChallans'), value: fmt(rows.length, 0), icon: 'fabrics_delivery', sub: t('stAllTime') },
        { label: t('stTotalQty'), value: `${fmt(sumBy(rows, (r) => r.total_qty))} kg`, icon: 'store', tone: 'info' },
        { label: t('stBilled'), value: fmt(rows.filter((r) => r.bill_type === 'bill').length, 0), icon: 'bill', tone: 'ok' },
        { label: t('stNotBilled'), value: fmt(rows.filter((r) => r.bill_type !== 'bill').length, 0), icon: 'doc_notice', tone: 'warn' },
        { label: t('stToday'), value: fmt(rows.filter((r) => r.doc_date === todayDhaka()).length, 0), icon: 'sub_contract', tone: 'violet', sub: todayDhaka() },
      ]} />
      <DataTable
        quick={[{ key: 'bill', label: t('stBilled'), test: (r) => r.bill_type === 'bill' }, { key: 'nobill', label: t('stNotBilled'), test: (r) => r.bill_type !== 'bill' }]}
        columns={[
          { key: 'no', label: outgoing ? t('challanNo') : t('senderChallan'), render: (r) => (outgoing ? r.challan_no : r.external_challan_no) },
          { key: 'doc_date', label: t('date') },
          { key: 'party', label: t('party'), render: (r) => (r.owner_party ? `${r.owner_party} - ${r.party_name_en} (sub-contracted)` : r.party_name_en) },
          { key: 'jobs', label: 'Job ID' },
          { key: 'buyer', label: t('buyer') },
          { key: 'order_no', label: t('order') },
          { key: 'fabric_type', label: 'F/T' },
          { key: 'total_qty', label: t('qtyKg'), num: true, render: (r) => kg(r.total_qty) },
          { key: 'bill_type', label: t('billType'), render: (r) => <span className={`badge ${r.bill_type === 'bill' ? 'ok' : 'wait'}`}>{BILL_LABEL[r.bill_type]}{r.bill_no ? ` · ${r.bill_no}` : ''}</span> },
          outgoing && { key: 'approved', label: t('status'), render: (r) => <StatusBadge r={r} /> },
        ]}
        rows={rows}
        rowClass={(r) => (r.bill_type === 'pending' ? 'row-pending' : r.bill_type === 'no_bill' ? 'row-nobill' : '')}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('view')}</button>
            {outgoing && r.bill_type === 'pending' && canBill && <button className="link" onClick={() => billNow(r.id)}>{t('billNow')}</button>}
            {outgoing && <PrintGate><button className="link" onClick={() => setDialog({ type: 'view', id: r.id, print: true })}>{t('print')}</button></PrintGate>}
            {outgoing && <ApproveItems user={user} apiBase={api_} row={r} onDone={load} />}
            {canDo(user, kind, 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', id: r.id })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <Form kind={kind} api_={api_} id={dialog.id} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'view' && <View kind={kind} api_={api_} id={dialog.id} autoPrint={dialog.print} user={user} onClose={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'delete' && <Delete api_={api_} row={dialog.row} onClose={() => setDialog(null)} onDeleted={done} />}
    </section>
  );
}

function Form({ kind, api_, id, onClose, onSaved }) {
  const { t } = useI18n();
  const incoming = kind === 'fabrics_received';
  const [form, setForm] = useState({ doc_date: today(), party_id: null, party_label: '', vehicle_no: '', remarks: '', bill_type: 'pending', external_challan_no: '', received_by: '', receiver_contact: '', reference_bill_no: '' });
  const [challanNo, setChallanNo] = useState('');
  const [lines, setLines] = useState([BLANK()]);
  const [dup, setDup] = useState(null);
  const [over, setOver] = useState(null);
  const [paid, setPaid] = useState(null);
  const [pending, setPending] = useState(null); // Pending-bill challans of this party, offered when a Job is picked
  const [asked, setAsked] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setLine = (i, patch) => setLines(lines.map((l, x) => (x === i ? { ...l, ...patch } : l)));

  useEffect(() => {
    if (id) return;
    api('GET', '/api/challan-number/next').then((r) => setChallanNo(r.challan_no)).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!id) return;
    api('GET', `${api_}/${id}`).then(({ challan: c }) => {
      setChallanNo(c.challan_no || '');
      setForm({ doc_date: c.doc_date, party_id: c.party_id, party_label: c.party_name_en, vehicle_no: c.vehicle_no ?? '', remarks: c.remarks ?? '', bill_type: c.bill_type,
        external_challan_no: c.external_challan_no ?? '', received_by: c.received_by ?? '', receiver_contact: c.receiver_contact ?? '', reference_bill_no: c.reference_bill_no ?? '' });
      setLines(c.lines.map((l) => ({ job: { id: l.job_id, job_id: l.job_code, buyer: l.buyer, order_no: l.order_no, program_no: l.program_no, fabric_type: l.fabric_type, yarn: l.yarn, attributes: l.attributes }, roll: l.roll ?? '', qty: l.qty })));
    });
  }, [id, api_]);
  const total = useMemo(() => lines.reduce((s, l) => s + (Number(l.qty) || 0), 0), [lines]);

  async function askPending() {
    if (incoming || !form.party_id || String(asked) === String(form.party_id)) return;
    setAsked(form.party_id);
    try {
      const rows = await api('GET', `/api/fabrics-delivery/pending?party_id=${form.party_id}&except=${id || 0}`);
      if (rows.length) setPending({ rows, picked: new Set() });
    } catch { /* the prompt is only a reminder */ }
  }
  async function billPicked() {
    try {
      for (const cid of pending.picked) await api('POST', `/api/fabrics-delivery/${cid}/bill-now`);
      setPending(null);
    } catch (err) { setPending(null); setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }

  async function save(confirm = false) {
    if (!form.party_id) return setError(t('pickParty'));
    setError(''); setBusy(true);
    const { party_label, ...rest } = form;
    const body = { ...rest, confirm, lines: lines.map((l) => ({ job_id: l.job?.id, roll: l.roll, qty: l.qty })) };
    try {
      if (id) await api('PUT', `${api_}/${id}`, body); else await api('POST', api_, body);
      onSaved();
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409 && err.body.paid) setPaid(err.body.paid);
      else if (err instanceof ApiError && err.status === 409 && err.body.over) setOver(err.body.over);
      else if (err instanceof ApiError && err.status === 409 && err.body.duplicate) setDup(err.body.duplicate);
      else setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }

  return (
    <Modal title={`${id ? t('edit') + ' — ' : ''}${t(`nav.${kind}`)}`} onClose={onClose} xwide>
      {pending && (
        <div className="warning" role="alertdialog" aria-label={t('pendTitle')}>
          <strong>{t('pendTitle')}</strong>
          <table className="lines">
            <thead><tr><th /><th>{t('challanNo')}</th><th>{t('date')}</th><th>{t('buyer')}</th><th>{t('order')}</th><th>F/T</th><th className="num">{t('qtyKg')}</th></tr></thead>
            <tbody>
              {pending.rows.map((r) => (
                <tr key={r.id}>
                  <td><Inp type="checkbox" aria-label={r.challan_no} checked={pending.picked.has(r.id)}
                    onChange={(e) => { const s = new Set(pending.picked); if (e.target.checked) s.add(r.id); else s.delete(r.id); setPending({ ...pending, picked: s }); }} /></td>
                  <td>{r.challan_no}</td><td>{r.doc_date}</td><td>{r.buyer}</td><td>{r.order_no}</td><td>{r.fabric_type}</td><td className="num">{kg(r.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="form-actions">
            <button type="button" disabled={pending.picked.size === 0} onClick={billPicked}>{t('billNowBtn')}</button>
            <button type="button" className="secondary" onClick={() => setPending(null)}>{t('later')}</button>
          </div>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="job-form">
        <div className="grid4">
          {!incoming && <label>{t('challanNo')}<Inp value={challanNo} title={id ? '' : t('autoNo')} readOnly tabIndex={-1} className="readonly" /></label>}
          <Field label={t('date')} type="date" value={form.doc_date} onChange={set('doc_date')} required />
          <PartyPicker label={t('party')} value={form.party_id} valueLabel={form.party_label}
            onChange={(pid, label) => { setForm({ ...form, party_id: pid, party_label: label }); if (pid !== form.party_id) setLines([BLANK()]); }} />
          {incoming && <Field label={t('senderChallan')} value={form.external_challan_no} onChange={set('external_challan_no')} />}
          <label>{t('billType')}
            <Sel value={form.bill_type} onChange={set('bill_type')}>
              {Object.entries(BILL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Sel>
          </label>
        </div>
        <div className="grid4">
          <Field label={t('vehicle')} value={form.vehicle_no} onChange={set('vehicle_no')} />
          <Field label={t('receivedByName')} value={form.received_by} onChange={set('received_by')} />
          <Field label={t('receiverContact')} value={form.receiver_contact} onChange={set('receiver_contact')} />
          {incoming && <Field label={t('referenceBill')} value={form.reference_bill_no} onChange={set('reference_bill_no')} />}
          <Field as="textarea" rows={2} label={t('remarks')} value={form.remarks} onChange={set('remarks')} />
        </div>
        <JobBoxes lines={lines} />
        <div className="lines-box tall">
          <table className="lines">
            <thead><tr><th style={{ width: '20%' }}>Job ID</th><th>{t('details')}</th><th>{t('roll')}</th><th className="num">{t('qtyKg')}</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td><JobPicker partyId={form.party_id} anyParty via={incoming ? 'sub' : ''} value={l.job} label={`job ${i + 1}`} showStock={false} onChange={(job) => { setLine(i, { job }); if (job && !form.party_id && !incoming) setForm((f) => ({ ...f, party_id: job.party_id, party_label: job.party_name_en || f.party_label })); if (job) askPending(); }} /></td>
                  <td className="job-info"><JobInfo job={l.job} boxes /></td>
                  <td><Inp value={l.roll} onChange={(e) => setLine(i, { roll: e.target.value })} aria-label={`roll ${i + 1}`} /></td>
                  <td><Inp type="number" min="0" step="0.001" className="num" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label={`qty ${i + 1}`} /></td>
                  <td className="x">{lines.length > 1 && <button type="button" className="link danger" onClick={() => setLines(lines.filter((_, x) => x !== i))} aria-label={`remove ${i + 1}`}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="lines-foot">
          <button type="button" className="secondary" onClick={() => setLines([...lines, BLANK()])}>+ {t('addJobLine')}</button>
          <span className="total">{t('total')}: <strong>{kg(total)}</strong> kg</span>
        </div>
        {paid && (
          <div className="warning" role="alert">
            <strong>{t('paidTitle')}</strong>
            <p>{t('paidBody')} ({paid.count}, ৳ {kg(paid.amount)})</p>
            <button type="button" onClick={() => save(true)}>{t('saveAnyway')}</button>
          </div>
        )}
        {over && (
          <div className="warning" role="alert">
            <strong>{t('overTitle')}</strong>
            <ul>{over.map((o) => <li key={o.job_id}>{o.job}: {t('inStore')} {kg(o.available)} kg, {t('asked')} {kg(o.asked)} kg</li>)}</ul>
            <button type="button" onClick={() => save(true)}>{t('saveAnyway')}</button>
          </div>
        )}
        {dup && (
          <div className="warning" role="alert">
            <strong>{t('dupBillTitle')}</strong>
            <p>{t('dupBillBody')} {dup.map((d) => d.doc_date).join(', ')}</p>
            <button type="button" onClick={() => save(true)}>{t('saveAnyway')}</button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!dup && !over && !paid && (
          <div className="form-actions">
            <button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button>
            <button type="submit" disabled={busy}>{t('save')}</button>
          </div>
        )}
      </form>
    </Modal>
  );
}

function View({ kind, api_, id, user, onClose, autoPrint }) {
  const { t, money } = useI18n();
  const co = useCompany();
  const outgoing = kind === 'fabrics_delivery';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  const reload = () => api('GET', `${api_}/${id}`).then(setData);
  useEffect(() => { reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [autoDone, setAutoDone] = useState(false);
  useEffect(() => { if (autoPrint && data && data.challan.approved_at && !autoDone) { setAutoDone(true); print(); } }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const c = data.challan;
  const approved = !!c.approved_at;
  const showRate = c.lines.length > 0 && 'rate' in c.lines[0];
  const fail = (err) => setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));

  async function approve(mode) { setError(''); try { await api('POST', `${api_}/${id}/approve`, { mode }); await reload(); } catch (e) { fail(e); } }
  async function print() {
    setError('');
    try { await api('GET', `${api_}/${id}/print`); setPrinting(true); setTimeout(() => { window.addEventListener('afterprint', () => { setPrinting(false); if (autoPrint) onClose(); }, { once: true }); printNow(); }, 150); }
    catch (e) { fail(e); }
  }
  const sheet = {
    challanNo: c.challan_no, gatePassNo: c.gate_pass_no, date: ddmmyy(c.doc_date), party: c.party_name_en, address: c.party_address || '', contact: c.receiver_contact ? `${c.receiver_contact}${c.received_by ? ` (${c.received_by})` : ''}` : (c.party_phone || ''), vehicle: c.vehicle_no || '',
    lines: c.lines.map((l) => ({
      job: l.job_code, description: [l.yarn.map((y) => [y.count, y.brand, y.lot].filter(Boolean).join(' ')).join('+')], buyer: l.buyer, order: l.order_no,
      color: (l.attributes.color || []).join(', '), ft: l.fabric_type, mDia: (l.attributes.m_dia || []).join(', '), fDia: (l.attributes.f_dia || []).join(', '),
      fGsm: l.attributes.f_gsm || [], sl: l.attributes.sl || [], roll: /^\d+$/.test(l.roll || '') ? `${l.roll} Roll` : l.roll, rollCount: /^\d+$/.test(l.roll || '') ? Number(l.roll) : 0, qty: l.qty,
    })),
  };
  if (autoPrint && outgoing && approved) return printing ? createPortal(<div className="printable print-only"><ChallanSheet co={co} d={sheet} kind="fabrics_delivery" approval={{ userId: c.approved_by, name: c.approved_by_name, mode: c.signature_mode }} /></div>, document.body) : null;
  return (
    <Modal title={`${(outgoing ? c.challan_no : c.external_challan_no) || ''} — ${c.party_name_en}`} onClose={onClose} xwide onPrint={outgoing ? print : undefined} printDisabled={!approved} printTitle={approved ? '' : t('awaitingApproval')}>
      {outgoing && co && <div className="paper"><ChallanSheet co={co} d={sheet} kind="fabrics_delivery" approval={approved ? { userId: c.approved_by, name: c.approved_by_name, mode: c.signature_mode } : null} /></div>}
      {!outgoing && co && <div className="paper"><ReceiptSheet co={co} d={{ challanNo: c.external_challan_no, date: ddmmyy(c.doc_date), party: c.party_name_en, referenceBill: c.reference_bill_no || '', vehicle: c.vehicle_no || '', receivedBy: c.received_by || '', lines: c.lines.map((l) => ({ job: l.job_code, buyer: l.buyer, order: l.order_no, ft: l.fabric_type, roll: l.roll, qty: l.qty })) }} /></div>}
      {false && <div className="kv">
        <p><strong>{outgoing ? t('challanNo') : t('senderChallan')}:</strong> {outgoing ? c.challan_no : c.external_challan_no}</p>
        {outgoing && <p><strong>Gate Pass:</strong> {c.gate_pass_no}</p>}
        <p><strong>{t('date')}:</strong> {c.doc_date}</p>
        <p><strong>{t('vehicle')}:</strong> {c.vehicle_no}</p>
        <p><strong>{t('receivedByName')}:</strong> {c.received_by}</p><p><strong>{t('receiverContact')}:</strong> {c.receiver_contact}</p>
        {!outgoing && <p><strong>{t('referenceBill')}:</strong> {c.reference_bill_no}</p>}
        <p><strong>{t('billType')}:</strong> {BILL_LABEL[c.bill_type]}{c.bill ? ` · ${c.bill.bill_no}` : ''}{c.bill && 'total' in c.bill ? ` · ${money(c.bill.total)}` : ''}</p>
        <table>
          <thead><tr><th>Job ID</th><th>{t('details')}</th><th>{t('roll')}</th><th className="num">{t('qtyKg')}</th>{showRate && <th className="num">{t('rate')}</th>}</tr></thead>
          <tbody>{c.lines.map((l) => (
            <tr key={l.job_id}><td>{l.job_code}</td><td>{[l.buyer, l.order_no, l.fabric_type].filter(Boolean).join(' · ')}</td><td>{l.roll}</td><td className="num">{kg(l.qty)}</td>{showRate && <td className="num">{money(l.rate)}</td>}</tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={3}>{t('total')}</td><td className="num"><strong>{kg(c.total_qty)}</strong></td>{showRate && <td />}</tr></tfoot>
        </table>
      </div>}
      {outgoing && <p className="approval-line">{approved ? <span className="badge ok">{t('approvedBy')} {c.approved_by_name}</span> : <span className="badge wait">{t('awaitingApproval')}</span>}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {outgoing && (
        <div className="form-actions">
          {!approved && user.is_authorizer && <><button type="button" onClick={() => approve('online')}>{t('approveOnline')}</button><button type="button" className="secondary" onClick={() => approve('offline')}>{t('approveOffline')}</button></>}
        </div>
      )}
      <h3>{t('history')}</h3>
      <ul>{data.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} — {h.action} — {h.by}</li>)}</ul>
      {printing && createPortal(
        <div className="printable print-only"><ChallanSheet co={co} d={sheet} kind="fabrics_delivery" approval={{ userId: c.approved_by, name: c.approved_by_name, mode: c.signature_mode }} /></div>, document.body)}
    </Modal>
  );
}

function Delete({ api_, row, onClose, onDeleted }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [paid, setPaid] = useState(null);
  async function remove(confirm = false) {
    try { await api('DELETE', `${api_}/${row.id}`, { reason, confirm }); onDeleted(); }
    catch (err) { if (err instanceof ApiError && err.status === 409 && err.body.paid) setPaid(err.body.paid); else throw err; }
  }
  return (
    <Modal title={t('deleteChallanTitle')} onClose={onClose}>
      <p>{row.challan_no || row.external_challan_no} — {row.party_name_en}</p>
      {row.bill_no && <p className="muted">{t('billWillVoid')}</p>}
      <Field label={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      {paid && <div className="warning" role="alert"><strong>{t('paidTitle')}</strong><p>{t('paidBody')} ({paid.count}, ৳ {kg(paid.amount)})</p></div>}
      <button className="danger" onClick={() => remove(!!paid)}>{paid ? t('deleteAnyway') : t('delete')}</button>
    </Modal>
  );
}
