import { useEffect, useState } from 'react';
import StatStrip from '../components/StatStrip.jsx';
import { todayDhaka, sumBy, fmt } from '../lib/stats.js';
import HeadTabs from '../components/HeadTabs.jsx';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useList } from '../hooks.js';
import Modal from '../components/Modal.jsx';
import DataTable from '../components/DataTable.jsx';
import Field from '../components/Field.jsx';
import { Inp } from '../components/Inputs.jsx';
import { PartySchema, check } from '../schemas.js';
import { canDo, PrintGate } from '../lib/perm.jsx';

const EMPTY = { name_en: '', name_bn: '', phone: '', address: '', opening_receivable: '', opening_payable: '', opening_as_of: '' };

export default function Parties({ user }) {
  const { t, money } = useI18n();
  const [q, setQ] = useState('');
  const [rows, load] = useList('/api/parties', q);
  const [dialog, setDialog] = useState(null); // {type: 'form'|'delete'|'view', party?}
  const canCreate = user.is_admin || user.permissions.party?.can_create;
  const showMoney = rows.length > 0 && 'opening_receivable' in rows[0];


  return (
    <section>
      <div className="toolbar">
        <HeadTabs show={canCreate} actions={[[t('add'), () => setDialog({ type: 'form' })]]} />
      </div>
      <StatStrip items={[
        { label: t('stParties'), value: fmt(rows.length, 0), icon: 'party', sub: t('stAllTime') },
        showMoney && { label: t('receivable'), value: `৳ ${fmt(sumBy(rows, (r) => r.opening_receivable), 2)}`, icon: 'bill', tone: 'ok' },
        showMoney && { label: t('payable'), value: `৳ ${fmt(sumBy(rows, (r) => r.opening_payable), 2)}`, icon: 'expense', tone: 'warn' },
      ]} />
      <DataTable
        columns={[
          { key: 'name_en', label: t('nameEn') },
          { key: 'name_bn', label: t('nameBn') },
          { key: 'phone', label: t('phone') },
          showMoney && { key: 'opening_receivable', label: t('receivable'), num: true, render: (p) => money(p.opening_receivable) },
          showMoney && { key: 'opening_payable', label: t('payable'), num: true, render: (p) => money(p.opening_payable) },
        ]}
        rows={rows}
        rowActions={(p) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', party: p })}>{t('view')}</button>
            {canDo(user, 'party', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', party: p })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', party: p })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <PartyForm party={dialog.party} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'delete' && <DeleteDialog party={dialog.party} onClose={() => setDialog(null)} onDeleted={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'view' && <ViewDialog party={dialog.party} onClose={() => setDialog(null)} />}
    </section>
  );
}

function PartyForm({ party, onClose, onSaved }) {
  const { t } = useI18n();
  const [form, setForm] = useState(() => (party ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, party[k] ?? ''])) : EMPTY));
  const [similar, setSimilar] = useState(null);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save(confirm = false) {
    setError('');
    const bad = check(PartySchema, form, t);
    if (bad) return setError(bad);
    const body = { ...form, confirm };
    if (party && body.opening_as_of) body.opening_as_of = String(body.opening_as_of).slice(0, 10);
    try {
      if (party) await api('PUT', `/api/parties/${party.id}`, body);
      else await api('POST', '/api/parties', body);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body.similar) setSimilar(err.body.similar);
      else if (err instanceof ApiError && err.status === 409) setError(t('nameExists'));
      else setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }

  return (
    <Modal title={party ? t('edit') : t('add')} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={t('nameEn')} value={form.name_en} onChange={set('name_en')} required />
        <Field label={t('nameBn')} value={form.name_bn} onChange={set('name_bn')} />
        <Field label={t('phone')} value={form.phone} onChange={set('phone')} inputMode="tel" />
        <Field label={t('address')} value={form.address} onChange={set('address')} />
        <Field label={t('receivable')} type="number" min="0" step="0.01" value={form.opening_receivable} onChange={set('opening_receivable')} />
        <Field label={t('payable')} type="number" min="0" step="0.01" value={form.opening_payable} onChange={set('opening_payable')} />
        <Field label={t('asOf')} type="date" value={String(form.opening_as_of).slice(0, 10)} onChange={set('opening_as_of')} />
        {error && <p className="error" role="alert">{error}</p>}
        {similar && (
          <div className="warning" role="alert" ref={(el) => el && el.scrollIntoView({ block: 'nearest' })}>
            <strong>{t('similarTitle')}</strong>
            <p>{t('similarBody')}</p>
            <ul>{similar.map((s) => <li key={s.id}>{s.name_en}{s.name_bn ? ` / ${s.name_bn}` : ''}</li>)}</ul>
            <button type="button" onClick={() => save(true)}>{party ? t('saveAnyway') : t('addAnyway')}</button>
          </div>
        )}
        {!similar && <button type="submit">{t('save')}</button>}
      </form>
    </Modal>
  );
}

function DeleteDialog({ party, onClose, onDeleted }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  async function remove() {
    await api('DELETE', `/api/parties/${party.id}`, { reason });
    onDeleted();
  }
  return (
    <Modal title={t('deleteTitle')} onClose={onClose}>
      <p>{party.name_en}</p>
      <Field label={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button className="danger" onClick={remove}>{t('delete')}</button>
    </Modal>
  );
}

// An edited value shows struck through with the new value beneath it. Printing uses the latest value only.
function ViewDialog({ party, onClose }) {
  const { t } = useI18n();
  const [data, setData] = useState(null);
  useEffect(() => { api('GET', `/api/parties/${party.id}`).then(setData); }, [party.id]);
  if (!data) return null;
  const p = data.party;
  const edits = data.history.filter((h) => h.action === 'update');
  const changedFields = Object.fromEntries(edits.flatMap((h) => Object.keys(h.new_values || {}).map((k) => [k, h.old_values[k]])));
  const field = (label, key) => (
    <p><strong>{label}:</strong>{' '}
      {key in changedFields && <del className="old">{String(changedFields[key] ?? '')}</del>}
      <span className="current">{String(p[key] ?? '')}</span>
    </p>
  );
  return (
    <Modal title={p.name_en} onClose={onClose}>
      <div className="printable">
        {field(t('nameEn'), 'name_en')}{field(t('nameBn'), 'name_bn')}{field(t('phone'), 'phone')}{field(t('address'), 'address')}
        {'opening_receivable' in p && <>{field(t('receivable'), 'opening_receivable')}{field(t('payable'), 'opening_payable')}</>}
      </div>
      <h3>{t('history')}</h3>
      <ul>{data.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} — {h.action} — {h.by}</li>)}</ul>
      <PrintGate><button onClick={() => window.print()}>{t('print')}</button></PrintGate>
    </Modal>
  );
}
