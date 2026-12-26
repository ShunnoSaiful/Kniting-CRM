import { useEffect, useMemo, useState } from 'react';
import StatStrip from '../components/StatStrip.jsx';
import { todayDhaka, sumBy, fmt } from '../lib/stats.js';
import HeadTabs from '../components/HeadTabs.jsx';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useList } from '../hooks.js';
import Modal from '../components/Modal.jsx';
import DataTable from '../components/DataTable.jsx';
import Field from '../components/Field.jsx';
import PartyPicker from '../components/PartyPicker.jsx';
import { Inp } from '../components/Inputs.jsx';
import { canDo, PrintGate } from '../lib/perm.jsx';

const KINDS = ['m_dia', 'f_dia', 'sl', 'f_gsm', 'color'];
const SINGLE = ['m_dia', 'f_dia', 'f_gsm', 'color']; // one value each; SL may have several
const KIND_LABEL = { m_dia: 'M/Dia', f_dia: 'F/Dia', sl: 'SL', f_gsm: 'F/GSM', color: 'Color' };
const BLANK_LINE = { count: '', brand: '', lot: '', bag_ctn: '', qty: '' };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()); // YYYY-MM-DD in Dhaka
const kg = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 });

export default function YarnReceived({ user }) {
  const { t, money } = useI18n();
  const [q, setQ] = useState('');
  const [rows, load] = useList('/api/jobs', q);
  const [dialog, setDialog] = useState(null);
  const canCreate = user.is_admin || user.permissions.yarn_received?.can_create;
  const showMoney = rows.length > 0 && 'rate' in rows[0];
  const done = (made) => { const jid = made?.job_id || made?.job?.job_id; setDialog(jid ? { type: 'created', jobId: jid } : null); load(); };
  return (
    <section>
      <div className="toolbar">
        <HeadTabs show={canCreate} actions={[[t('add'), () => setDialog({ type: 'form' })]]} />
      </div>
      <StatStrip items={[
        { label: t('stJobs'), value: fmt(rows.length, 0), icon: 'yarn_received', sub: t('stAllTime') },
        { label: t('stTotalRecv'), value: `${fmt(sumBy(rows, (r) => r.received_qty))} kg`, icon: 'store', tone: 'info' },
        { label: t('stParties'), value: fmt(new Set(rows.map((r) => r.party_name_en)).size, 0), icon: 'party', tone: 'violet' },
        { label: t('stToday'), value: fmt(rows.filter((r) => String(r.received_date).slice(0, 10) === todayDhaka()).length, 0), icon: 'sub_contract', tone: 'ok', sub: todayDhaka() },
      ]} />
      <DataTable
        columns={[
          { key: 'job_id', label: 'Job ID' },
          { key: 'received_date', label: t('date') },
          { key: 'party', label: t('party'), render: (r) => r.party_name_en },
          { key: 'buyer', label: t('buyer') },
          { key: 'order_no', label: t('order') },
          { key: 'fabric_type', label: 'F/T' },
          { key: 'received_qty', label: t('receivedKg'), num: true, render: (r) => kg(r.received_qty) },
          showMoney && { key: 'rate', label: t('rate'), num: true, render: (r) => (r.rate == null ? '' : money(r.rate)) },
        ]}
        rows={rows}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('view')}</button>
            {canDo(user, 'yarn_received', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', id: r.id })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <JobForm id={dialog.id} user={user} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'created' && <JobCreated jobId={dialog.jobId} onClose={() => setDialog(null)} />}
      {dialog?.type === 'view' && <JobView id={dialog.id} onClose={() => setDialog(null)} />}
      {dialog?.type === 'delete' && <DeleteJob row={dialog.row} onClose={() => setDialog(null)} onDeleted={done} />}
    </section>
  );
}

// SL may have several values: a normal-sized box like the others, extra boxes stack below it.
function ListInput({ label, values, onChange }) {
  const items = values.length ? values : [''];
  return (
    <div className="sl-field">
      <span className="sl-l">{label}</span>
      {items.map((v, i) => (
        <div key={i} className="sl-row">
          <Inp value={v} aria-label={`${label} ${i + 1}`} onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))} />
          {i === items.length - 1 && <button type="button" className="sl-add" onClick={() => onChange([...items, ''])} aria-label={`${label} +`}>+</button>}
          {items.length > 1 && <button type="button" className="sl-add danger" onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label={`${label} -`}>×</button>}
        </div>
      ))}
    </div>
  );
}

function JobForm({ id, user, onClose, onSaved }) {
  const { t } = useI18n();
  const canMoney = user.is_admin || user.permissions.yarn_received?.can_see_money;
  const [form, setForm] = useState({
    received_date: today(), party_id: null, party_label: '', supplier_challan_no: '', buyer: '', order_no: '', program_no: '', vehicle_no: '',
    transport_cost: '', conveyance: '', program_qty: '', rate: '', fabric_type: '',
  });
  const [lines, setLines] = useState([{ ...BLANK_LINE }]);
  const [attrs, setAttrs] = useState(Object.fromEntries(KINDS.map((k) => [k, ['']])));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    if (!id) return;
    api('GET', `/api/jobs/${id}`).then(({ job }) => {
      setForm({
        received_date: job.received_date, party_id: job.party_id, party_label: job.party_name_en, supplier_challan_no: job.supplier_challan_no ?? '',
        buyer: job.buyer ?? '', order_no: job.order_no ?? '', program_no: job.program_no ?? '', vehicle_no: job.vehicle_no ?? '',
        transport_cost: job.transport_cost ?? '', conveyance: job.conveyance ?? '', program_qty: job.program_qty ?? '', rate: job.rate ?? '', fabric_type: job.fabric_type ?? '',
      });
      setLines(job.lines.map((l) => ({ count: l.count ?? '', brand: l.brand ?? '', lot: l.lot ?? '', bag_ctn: l.bag_ctn ?? '', qty: l.qty })));
      setAttrs(Object.fromEntries(KINDS.map((k) => [k, job.attributes[k].length ? job.attributes[k] : ['']])));
    });
  }, [id]);

  const total = useMemo(() => lines.reduce((s, l) => s + (Number(l.qty) || 0), 0), [lines]);
  const setLine = (i, k) => (e) => setLines(lines.map((l, x) => (x === i ? { ...l, [k]: e.target.value } : l)));

  async function save(e) {
    e.preventDefault();
    if (!form.party_id) return setError(t('pickParty'));
    setError(''); setBusy(true);
    const { party_label, ...rest } = form;
    const body = { ...rest, lines, attributes: attrs };
    try {
      if (id) { await api('PUT', `/api/jobs/${id}`, body); onSaved(); } else { const made = await api('POST', '/api/jobs', body); onSaved(made); }
    } catch (err) {
      setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
      setBusy(false);
    }
  }

  return (
    <Modal title={id ? t('edit') : t('nav.yarn_received')} onClose={onClose} xwide>
      <form onSubmit={save} className="job-form">
        <div className="grid5">
          <Field label={t('date')} type="date" value={form.received_date} onChange={set('received_date')} required />
          <PartyPicker label={t('party')} value={form.party_id} valueLabel={form.party_label} onChange={(pid, label) => setForm({ ...form, party_id: pid, party_label: label })} />
          <Field label={t('supplierChallan')} value={form.supplier_challan_no} onChange={set('supplier_challan_no')} />
          <Field label={t('buyer')} value={form.buyer} onChange={set('buyer')} />
          <Field label={t('order')} value={form.order_no} onChange={set('order_no')} />
          <Field label={t('program')} value={form.program_no} onChange={set('program_no')} />
          <Field label={t('vehicle')} value={form.vehicle_no} onChange={set('vehicle_no')} />
          <Field label={t('programQty')} type="number" min="0" step="0.001" value={form.program_qty} onChange={set('program_qty')} />
          <Field label="F/T" value={form.fabric_type} onChange={set('fabric_type')} placeholder="S/J" />
          {SINGLE.map((k) => (
            <Field key={k} label={KIND_LABEL[k]} value={attrs[k][0] || ''} onChange={(e) => setAttrs({ ...attrs, [k]: [e.target.value] })} />
          ))}
          {canMoney && <Field label={t('transportCost')} type="number" min="0" step="1" value={form.transport_cost} onChange={set('transport_cost')} />}
          {canMoney && <Field label={t('conveyance')} type="number" min="0" step="1" value={form.conveyance} onChange={set('conveyance')} />}
          {canMoney && <Field label={t('rate')} type="number" min="0" step="0.01" value={form.rate} onChange={set('rate')} />}
          <ListInput label="SL" values={attrs.sl} onChange={(v) => setAttrs({ ...attrs, sl: v })} />
        </div>

        <div className="lines-box">
          <table className="lines">
            <thead><tr><th>Count</th><th>Brand</th><th>Lot</th><th>Bag/CTN</th><th className="num">{t('qtyKg')}</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  {['count', 'brand', 'lot', 'bag_ctn'].map((k) => <td key={k}><Inp value={l[k]} onChange={setLine(i, k)} aria-label={`${k} ${i + 1}`} /></td>)}
                  <td><Inp type="number" min="0" step="0.001" value={l.qty} onChange={setLine(i, 'qty')} aria-label={`qty ${i + 1}`} className="num" /></td>
                  <td className="x">{lines.length > 1 && <button type="button" className="link danger" onClick={() => setLines(lines.filter((_, x) => x !== i))} aria-label={`remove ${i + 1}`}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="lines-foot">
          <button type="button" className="secondary" onClick={() => setLines([...lines, { ...BLANK_LINE }])}>+ {t('addLine')}</button>
          <span className="total">{t('receivedKg')}: <strong>{kg(total)}</strong></span>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button>
          <button type="submit" disabled={busy}>{t('save')}</button>
        </div>
      </form>
    </Modal>
  );
}

// Old values of an edited field show struck through above the new one. Printing always shows the latest only.
function JobView({ id, onClose }) {
  const { t, money } = useI18n();
  const [data, setData] = useState(null);
  useEffect(() => { api('GET', `/api/jobs/${id}`).then(setData); }, [id]);
  if (!data) return null;
  const j = data.job;
  const old = {};
  for (const h of data.history.filter((x) => x.action === 'update')) for (const k of Object.keys(h.new_values || {})) if (!(k in old)) old[k] = h.old_values[k];
  const show = (v) => (Array.isArray(v) || (v && typeof v === 'object') ? JSON.stringify(v) : String(v ?? ''));
  const row = (label, key, value = j[key]) => (
    <p><strong>{label}:</strong> {key in old && <del className="old">{show(old[key])}</del>} <span className="current">{show(value)}</span></p>
  );
  const cell = (label, key, value = j[key]) => (
    <>
      <th scope="row">{label}</th>
      <td>{key in old && <del className="old">{show(old[key])}</del>} <span className="current">{show(value)}</span></td>
    </>
  );
  const pairs = [
    [['Job ID', 'job_id'], [t('date'), 'received_date']],
    [[t('supplierChallan'), 'supplier_challan_no'], [t('buyer'), 'buyer']],
    [[t('order'), 'order_no'], [t('program'), 'program_no']],
    [[t('vehicle'), 'vehicle_no'], [t('programQty'), 'program_qty']],
    [['F/T', 'fabric_type'], null],
  ];
  if ('rate' in j) pairs.push([[t('transportCost'), 'transport_cost'], [t('conveyance'), 'conveyance']], [[t('rate'), 'rate', j.rate == null ? '' : money(j.rate)], null]);
  return (
    <Modal title={`${j.job_id} — ${j.party_name_en}`} onClose={onClose} xwide>
      <div className="kv-table">
        <table className="view-t">
          <tbody>
            <tr><th scope="row">{t('party')}</th><td colSpan={3}>{j.party_name_en}</td></tr>
            {pairs.map((p, i) => <tr key={i}>{cell(...p[0])}{p[1] ? cell(...p[1]) : <td colSpan={2} />}</tr>)}
            {KINDS.map((k) => <tr key={k}><th scope="row">{KIND_LABEL[k]}</th><td colSpan={3}>{j.attributes[k].join(', ')}</td></tr>)}
          </tbody>
        </table>
        <table className="view-t lines">
          <thead><tr><th>Count</th><th>Brand</th><th>Lot</th><th>Bag/CTN</th><th className="num">{t('qtyKg')}</th></tr></thead>
          <tbody>{j.lines.map((l, i) => <tr key={i}><td>{l.count}</td><td>{l.brand}</td><td>{l.lot}</td><td>{l.bag_ctn}</td><td className="num">{kg(l.qty)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={4}>{t('receivedKg')}</td><td className="num"><strong>{kg(j.received_qty)}</strong></td></tr></tfoot>
        </table>
        {Object.keys(old).some((k) => k === 'lines' || k === 'attributes') && <p className="muted">{t('linesEdited')}</p>}
      </div>
      <h3>{t('history')}</h3>
      <ul>{data.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} — {h.action} — {h.by}</li>)}</ul>
    </Modal>
  );
}

// Shown after a job is saved: the new Job ID, with a close button.
function JobCreated({ jobId, onClose }) {
  const { t } = useI18n();
  return (
    <div className="jobpop-back" onClick={onClose} role="dialog" aria-modal="true">
      <div className="jobpop" onClick={(e) => e.stopPropagation()}>
        <svg className="jobpop-tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M15 27l8 8 14-16" /></svg>
        <p className="jobpop-l">{t('jobCreated')}</p>
        <p className="jobpop-id">{jobId}</p>
        <button type="button" onClick={onClose} autoFocus>{t('close')}</button>
      </div>
    </div>
  );
}

function DeleteJob({ row, onClose, onDeleted }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  async function remove() { await api('DELETE', `/api/jobs/${row.id}`, { reason }); onDeleted(); }
  return (
    <Modal title={t('deleteJobTitle')} onClose={onClose}>
      <p>{row.job_id} — {row.party_name_en}</p>
      <p className="muted">{t('jobIdNotReused')}</p>
      <Field label={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button className="danger" onClick={remove}>{t('delete')}</button>
    </Modal>
  );
}
