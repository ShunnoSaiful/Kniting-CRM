import { useEffect, useState } from 'react';
import StatStrip from '../components/StatStrip.jsx';
import { todayDhaka, sumBy, fmt } from '../lib/stats.js';
import HeadTabs from '../components/HeadTabs.jsx';
import { api, ApiError, fetchImageUrl } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useList } from '../hooks.js';
import Modal from '../components/Modal.jsx';
import DataTable from '../components/DataTable.jsx';
import Field from '../components/Field.jsx';
import { Inp } from '../components/Inputs.jsx';
import { compressImage } from '../lib/image.js';
import { canDo } from '../lib/perm.jsx';

const EMPTY = { name_en: '', name_bn: '', designation: '', salary: '', joining_date: '', father_name: '', mother_name: '', nid_no: '', phone: '', nominee_name: '', nominee_phone: '', nominee_relation: '' };

function Photo({ id, version = 0 }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true, made = null;
    if (id) fetchImageUrl(`/api/employees/${id}/photo`).then((u) => { made = u; if (live) setUrl(u); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id, version]);
  return url ? <img src={url} alt="" className="emp-photo" /> : <span className="emp-photo empty" />;
}

export default function Employee({ user }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [rows, load] = useList('/api/employees?all=1', q);
  const [dialog, setDialog] = useState(null);
  const canCreate = user.is_admin || user.permissions.employee?.can_create;
  const done = () => { setDialog(null); load(); };
  return (
    <section>
      <div className="toolbar">
        <HeadTabs show={canCreate} actions={[[t('add'), () => setDialog({ type: 'form' })]]} />
      </div>
      <StatStrip items={[
        { label: t('stEmployees'), value: fmt(rows.length, 0), icon: 'users', sub: t('stAllTime') },
        { label: t('stTotalSalary'), value: `৳ ${fmt(sumBy(rows, (r) => r.salary), 0)}`, icon: 'salary', tone: 'ok' },
        { label: t('stAvgSalary'), value: `৳ ${fmt(rows.length ? sumBy(rows, (r) => r.salary) / rows.length : 0, 0)}`, icon: 'salary', tone: 'info' },
        { label: t('stDesignations'), value: fmt(new Set(rows.map((r) => r.designation).filter(Boolean)).size, 0), icon: 'roles', tone: 'violet' },
      ]} />
      <DataTable
        columns={[
          { key: 'photo', label: '', render: (r) => (r.has_photo ? <Photo id={r.id} /> : <span className="emp-photo empty" />) },
          { key: 'code', label: t('empCode') },
          { key: 'name_en', label: t('stName') },
          { key: 'designation', label: t('slDesignation') },
          { key: 'salary', label: t('shGross'), num: true, render: (r) => Number(r.salary).toLocaleString('en-US') },
          { key: 'joining_date', label: t('empJoining') },
          { key: 'phone', label: t('phone') },
          { key: 'nominee_name', label: t('empNominee') },
        ]}
        rows={rows}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', row: r })}>{t('view')}</button>
            {canDo(user, 'employee', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', row: r })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <EmpForm row={dialog.row} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'view' && <EmpView row={dialog.row} onClose={() => setDialog(null)} />}
      {dialog?.type === 'delete' && (
        <Modal title={t('delete')} onClose={() => setDialog(null)}>
          <p>{dialog.row.name_en}</p>
          <button className="danger" onClick={async () => { await api('DELETE', `/api/employees/${dialog.row.id}`); done(); }}>{t('delete')}</button>
        </Modal>
      )}
    </section>
  );
}

function EmpView({ row, onClose }) {
  const { t } = useI18n();
  const items = [['empCode', row.code], ['stName', row.name_en], ['slDesignation', row.designation], ['shGross', row.salary], ['empJoining', row.joining_date], ['empFather', row.father_name], ['empMother', row.mother_name], ['empNid', row.nid_no], ['phone', row.phone], ['empNominee', row.nominee_name], ['empNomineePhone', row.nominee_phone], ['empRelation', row.nominee_relation]];
  return (
    <Modal title={row.name_en} onClose={onClose}>
      {row.has_photo && <Photo id={row.id} />}
      <div className="kv">{items.filter(([, v]) => v !== null && v !== '' && v !== undefined).map(([k, v]) => <p key={k}><strong>{t(k)}:</strong> {v}</p>)}</div>
    </Modal>
  );
}

function EmpForm({ row, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState(row ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, row[k] ?? ''])) : EMPTY);
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function pick(e) {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try { setPhoto(await compressImage(file, 190 * 1024, { maxSide: 500 })); } catch { setError(t('sigTooBig')); }
  }
  async function submit(e) {
    e.preventDefault();
    try {
      const body = { ...f, salary: f.salary === '' ? 0 : Number(f.salary), joining_date: f.joining_date || null };
      const { id } = row ? await api('PUT', `/api/employees/${row.id}`, body) : await api('POST', '/api/employees', body);
      if (photo) await api('PUT', `/api/employees/${id}/photo`, { image: photo.base64 });
      onSaved();
    } catch (err) { setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }
  return (
    <Modal title={row ? t('edit') : t('empAdd')} onClose={onClose} wide>
      <form onSubmit={submit} className="grid2">
        <Field label={t('stName')} value={f.name_en} onChange={set('name_en')} required autoFocus />
        <Field label={t('nameBn')} value={f.name_bn} onChange={set('name_bn')} />
        <Field label={t('slDesignation')} value={f.designation} onChange={set('designation')} />
        <Field label={t('shGross')} type="number" min="0" value={f.salary} onChange={set('salary')} />
        <Field label={t('empJoining')} type="date" value={f.joining_date} onChange={set('joining_date')} />
        <Field label={t('empNid')} value={f.nid_no} onChange={set('nid_no')} />
        <Field label={t('empFather')} value={f.father_name} onChange={set('father_name')} />
        <Field label={t('empMother')} value={f.mother_name} onChange={set('mother_name')} />
        <Field label={t('phone')} value={f.phone} onChange={set('phone')} />
        <Field label={t('empNominee')} value={f.nominee_name} onChange={set('nominee_name')} />
        <Field label={t('empNomineePhone')} value={f.nominee_phone} onChange={set('nominee_phone')} />
        <Field label={t('empRelation')} value={f.nominee_relation} onChange={set('nominee_relation')} />
        <div className="span-all logo-row">
          <label className="file-btn">{t('empPhoto')}<Inp type="file" accept="image/*" hidden onChange={pick} /></label>
          {photo ? <img className="emp-photo" alt="" src={URL.createObjectURL(photo.blob)} /> : row?.has_photo ? <Photo id={row.id} /> : null}
          <span className="muted">≤ 200 KB, {t('empPhotoAuto')}</span>
        </div>
        {error && <p role="alert" className="error span-all">{error}</p>}
        <div className="form-actions span-all"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}
