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
import JobPicker from '../components/JobPicker.jsx';
import JobInfo from '../components/JobInfo.jsx';
import JobBoxes from '../components/JobBoxes.jsx';
import { ChallanSheet, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { Inp } from '../components/Inputs.jsx';
import { canDo, PrintGate } from '../lib/perm.jsx';
import { useSearchParams } from 'react-router-dom';
import ApproveItems, { StatusBadge } from '../components/ApproveItems.jsx';

const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const ddmmyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}`; };
const BLANK = () => ({ job: null, yarn_key: '', bag_ctn: '', delivery_qty: '' });
const yarnKey = (y) => [y.count, y.brand, y.lot].map((x) => x || '').join('|');
const yarnText = (y) => [y.count, y.brand, y.lot].filter(Boolean).join(' · ');

// One screen for both Yarn Delivery and Yarn Return: same form, same rules, different title and URL.
export default function ChallanPage({ kind, user }) {
  const { t } = useI18n();
  const api_ = `/api/${kind.replace('_', '-')}`;
  const [q, setQ] = useState('');
  const [rows, load] = useList(api_, q);
  const [dialog, setDialog] = useState(null);
  const canCreate = user.is_admin || user.permissions[kind]?.can_create;
  const done = () => { setDialog(null); load(); };
  const [sp, setSp] = useSearchParams();
  useEffect(() => { const o = sp.get('open'); if (o) { setDialog({ type: 'view', id: Number(o) }); setSp({}, { replace: true }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section>
      <div className="toolbar">
        <HeadTabs show={canCreate} actions={[[t('add'), () => setDialog({ type: 'form' })]]} />
      </div>
      <StatStrip items={[
        { label: t('stTotalChallans'), value: fmt(rows.length, 0), icon: kind, sub: t('stAllTime') },
        { label: t('stApproved'), value: fmt(rows.filter((r) => r.approved).length, 0), icon: 'check', tone: 'ok' },
        { label: t('stAwait'), value: fmt(rows.filter((r) => !r.approved).length, 0), icon: 'doc_notice', tone: 'warn', sub: t('needsApproval') },
        { label: t('stTotalQty'), value: `${fmt(sumBy(rows, (r) => r.total_qty))} kg`, icon: 'store', tone: 'info' },
        { label: t('stToday'), value: fmt(rows.filter((r) => r.doc_date === todayDhaka()).length, 0), icon: 'sub_contract', tone: 'violet', sub: todayDhaka() },
      ]} />
      <DataTable
        quick={[{ key: 'ok', label: t('stApproved'), test: (r) => !!r.approved }, { key: 'no', label: t('stNotApproved'), test: (r) => !r.approved }]}
        columns={[
          { key: 'challan_no', label: t('challanNo') },
          { key: 'doc_date', label: t('date') },
          { key: 'party', label: t('party'), render: (r) => r.party_name_en },
          { key: 'jobs', label: 'Job ID' },
          { key: 'buyer', label: t('buyer') },
          { key: 'order_no', label: t('order') },
          ...(kind === 'yarn_return'
            ? [{ key: 'yarn_count', label: t('yCount') }, { key: 'yarn_brand', label: t('yBrand') }, { key: 'yarn_lot', label: t('yLot') }]
            : [{ key: 'fabric_type', label: 'F/T' }, { key: 'vehicle_no', label: t('vehicle') }]),
          { key: 'total_qty', label: t('qtyKg'), num: true, render: (r) => kg(r.total_qty) },
          { key: 'approved', label: t('status'), render: (r) => <StatusBadge r={r} /> },
        ]}
        rows={rows}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('view')}</button>
            <PrintGate><button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('print')}</button></PrintGate>
            <ApproveItems user={user} apiBase={api_} row={r} onDone={load} />
            {canDo(user, kind, 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', id: r.id })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <Form kind={kind} api_={api_} id={dialog.id} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'view' && <View kind={kind} api_={api_} id={dialog.id} user={user} onClose={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'delete' && <Delete api_={api_} row={dialog.row} onClose={() => setDialog(null)} onDeleted={done} />}
    </section>
  );
}

function Form({ kind, api_, id, onClose, onSaved }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ doc_date: today(), party_id: null, party_label: '', vehicle_no: '', received_by: '', receiver_contact: '', remarks: '' });
  const [challanNo, setChallanNo] = useState('');
  const [lines, setLines] = useState([BLANK()]);
  const [over, setOver] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setLine = (i, patch) => setLines(lines.map((l, x) => (x === i ? { ...l, ...patch } : l)));
  // Choosing a Job first is fine: for Yarn Return the party follows the Job, and its yarn is picked from the Job's own yarn lines.
  const pickJob = (i, job) => {
    const one = job?.yarn?.length === 1 ? yarnKey(job.yarn[0]) : '';
    setLine(i, { job, yarn_key: one });
    if (job && !form.party_id && kind !== 'yarn_delivery') setForm((f) => ({ ...f, party_id: job.party_id, party_label: job.party_name_en || f.party_label }));
  };

  useEffect(() => {
    if (id) return;
    api('GET', '/api/challan-number/next').then((r) => setChallanNo(r.challan_no)).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!id) return;
    api('GET', `${api_}/${id}`).then(({ challan: c }) => {
      setChallanNo(c.challan_no || '');
      setForm({ doc_date: c.doc_date, party_id: c.party_id, party_label: c.party_name_en, vehicle_no: c.vehicle_no ?? '', received_by: c.received_by ?? '', receiver_contact: c.receiver_contact ?? '', remarks: c.remarks ?? '' });
      setLines(c.lines.map((l) => ({ job: { id: l.job_id, job_id: l.job_code, buyer: l.buyer, order_no: l.order_no, program_no: l.program_no, fabric_type: l.fabric_type, yarn: l.yarn, attributes: l.attributes }, yarn_key: l.yarn_count || l.yarn_brand || l.yarn_lot ? yarnKey({ count: l.yarn_count, brand: l.yarn_brand, lot: l.yarn_lot }) : '', bag_ctn: l.bag_ctn ?? '', delivery_qty: l.delivery_qty })));
    });
  }, [id, api_]);

  const total = useMemo(() => lines.reduce((s, l) => s + (Number(l.delivery_qty) || 0), 0), [lines]);

  async function save(confirm = false) {
    if (!form.party_id) return setError(t('pickParty'));
    setError(''); setBusy(true);
    const { party_label, ...rest } = form;
    const body = { ...rest, confirm, lines: lines.map((l) => { const [yarn_count, yarn_brand, yarn_lot] = (l.yarn_key || '||').split('|'); return { job_id: l.job?.id, yarn_count, yarn_brand, yarn_lot, bag_ctn: l.bag_ctn, delivery_qty: l.delivery_qty }; }) };
    try {
      if (id) await api('PUT', `${api_}/${id}`, body); else await api('POST', api_, body);
      onSaved();
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409 && err.body.over) setOver(err.body.over);
      else setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }

  return (
    <Modal title={`${id ? t('edit') + ' — ' : ''}${t(`nav.${kind}`)}`} onClose={onClose} xwide>
      <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="job-form">
        <div className="grid4">
          {<label>{t('challanNo')}<Inp value={challanNo} title={id ? '' : t('autoNo')} readOnly tabIndex={-1} className="readonly" /></label>}
          <Field label={t('date')} type="date" value={form.doc_date} onChange={set('doc_date')} required />
          <PartyPicker label={t('party')} value={form.party_id} valueLabel={form.party_label}
            onChange={(pid, label) => { setForm({ ...form, party_id: pid, party_label: label }); if (pid !== form.party_id && kind !== 'yarn_delivery') setLines([BLANK()]); }} />
        </div>
        <div className="grid4">
          <Field label={t('vehicle')} value={form.vehicle_no} onChange={set('vehicle_no')} />
          <Field label={t('receivedByName')} value={form.received_by} onChange={set('received_by')} />
          <Field label={t('receiverContact')} value={form.receiver_contact} onChange={set('receiver_contact')} />
          <Field label={t('remarks')} value={form.remarks} onChange={set('remarks')} />
                </div>
        <JobBoxes lines={lines} />
        <div className="lines-box tall">
          <table className="lines">
            <thead><tr><th style={{ width: '16%' }}>Job ID</th><th>{t('details')}</th><th className="col-count">{t('yCount')} / {t('yBrand')} / {t('yLot')}</th><th>Bag/CTN</th><th className="num">{t('qtyKg')}</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.job
                    ? <div className="job-fixed"><strong>{l.job.job_id}</strong><button type="button" className="link" onClick={() => setLine(i, { job: null, yarn_key: '' })} aria-label={`change job ${i + 1}`}>✎</button></div>
                    : <JobPicker partyId={kind === 'yarn_delivery' ? null : form.party_id} anyParty label={`job ${i + 1}`} onChange={(job) => pickJob(i, job)} />}</td>
                  <td className="job-info"><JobInfo job={l.job} boxes /></td>
                  <td className="col-count">{l.job ? (
                    <select value={l.yarn_key} onChange={(e) => setLine(i, { yarn_key: e.target.value })} aria-label={`yarn ${i + 1}`}>
                      <option value="">—</option>
                      {(l.job.yarn || []).map((y) => <option key={yarnKey(y)} value={yarnKey(y)}>{yarnText(y)}</option>)}
                    </select>) : <span className="muted">—</span>}</td>
                  <td><Inp value={l.bag_ctn} onChange={(e) => setLine(i, { bag_ctn: e.target.value })} aria-label={`bag ${i + 1}`} /></td>
                  <td><Inp type="number" min="0" step="0.001" className="num" value={l.delivery_qty} onChange={(e) => setLine(i, { delivery_qty: e.target.value })} aria-label={`qty ${i + 1}`} /></td>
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
        {over && (
          <div className="warning" role="alert">
            <strong>{t('overTitle')}</strong>
            <ul>{over.map((o) => <li key={o.job_id}>{o.job}: {t('inStore')} {kg(o.available)} kg, {t('asked')} {kg(o.asked)} kg</li>)}</ul>
            <button type="button" onClick={() => save(true)}>{t('saveAnyway')}</button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!over && (
          <div className="form-actions">
            <button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button>
            <button type="submit" disabled={busy}>{t('save')}</button>
          </div>
        )}
      </form>
    </Modal>
  );
}

function View({ kind, api_, id, user, onClose }) {
  const { t } = useI18n();
  const co = useCompany();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  const reload = () => api('GET', `${api_}/${id}`).then(setData);
  useEffect(() => { reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const c = data.challan;
  const approved = !!c.approved_at;

  async function approve(mode) {
    setError('');
    try { await api('POST', `${api_}/${id}/approve`, { mode }); await reload(); }
    catch (err) { setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }
  async function print() {
    setError('');
    try { await api('GET', `${api_}/${id}/print`); setPrinting(true); setTimeout(() => { window.addEventListener('afterprint', () => setPrinting(false), { once: true }); printNow(); }, 150); }
    catch (err) { setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }

  const sheet = {
    challanNo: c.challan_no, gatePassNo: c.gate_pass_no, date: ddmmyy(c.doc_date), party: c.party_name_en, address: c.party_address || '',
    contact: c.party_phone || '', vehicle: c.vehicle_no || '',
    lines: c.lines.map((l) => ({
      job: l.job_code, description: [l.yarn.map((y) => [y.count, y.brand, y.lot].filter(Boolean).join(' ')).join('+')], buyer: l.buyer, order: l.order_no,
      color: (l.attributes.color || []).join(', '), ft: l.fabric_type, mDia: (l.attributes.m_dia || []).join(', '), fDia: (l.attributes.f_dia || []).join(', '),
      fGsm: l.attributes.f_gsm || [], sl: l.attributes.sl || [], roll: l.bag_ctn, qty: l.delivery_qty,
    })),
  };

  return (
    <Modal title={`${c.challan_no} — ${c.party_name_en}`} onClose={onClose} xwide>
      <div className="kv">
        <p><strong>{t('challanNo')}:</strong> {c.challan_no}</p>
        <p><strong>Gate Pass:</strong> {c.gate_pass_no}</p>
        <p><strong>{t('date')}:</strong> {c.doc_date}</p>
        <p><strong>{t('vehicle')}:</strong> {c.vehicle_no}</p>
        <table>
          <thead><tr><th>Job ID</th><th>{t('details')}</th><th>Bag/CTN</th><th className="num">{t('qtyKg')}</th></tr></thead>
          <tbody>{c.lines.map((l) => (
            <tr key={l.job_id}><td>{l.job_code}</td><td>{[l.buyer, l.order_no].filter(Boolean).join(' · ')}<br /><span className="muted">{l.yarn.map((y) => [y.count, y.brand, y.lot].filter(Boolean).join(' ')).join(' + ')}</span></td>
              <td>{l.bag_ctn}</td><td className="num">{kg(l.delivery_qty)}</td></tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={3}>{t('total')}</td><td className="num"><strong>{kg(c.total_qty)}</strong></td></tr></tfoot>
        </table>
      </div>
      <p className="approval-line">
        {approved ? <span className="badge ok">{t('approvedBy')} {c.approved_by_name}</span> : <span className="badge wait">{t('awaitingApproval')}</span>}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        {!approved && user.is_authorizer && <><button type="button" onClick={() => approve('online')}>{t('approveOnline')}</button><button type="button" className="secondary" onClick={() => approve('offline')}>{t('approveOffline')}</button></>}
        <PrintGate><button type="button" className="secondary" disabled={!approved} onClick={print} title={approved ? '' : t('awaitingApproval')}>{t('print')}</button></PrintGate>
      </div>
      <h3>{t('history')}</h3>
      <ul>{data.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} — {h.action} — {h.by}</li>)}</ul>
      {printing && createPortal(
        <div className="printable print-only">
          <ChallanSheet co={co} d={sheet} kind={kind} approval={{ userId: c.approved_by, name: c.approved_by_name, mode: c.signature_mode }} />
        </div>, document.body)}
    </Modal>
  );
}

function Delete({ api_, row, onClose, onDeleted }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  async function remove() { await api('DELETE', `${api_}/${row.id}`, { reason }); onDeleted(); }
  return (
    <Modal title={t('deleteChallanTitle')} onClose={onClose}>
      <p>{row.challan_no} — {row.party_name_en}</p>
      <Field label={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button className="danger" onClick={remove}>{t('delete')}</button>
    </Modal>
  );
}
