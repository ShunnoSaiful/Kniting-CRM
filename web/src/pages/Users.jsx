import { useCallback, useEffect, useState } from 'react';
import HeadTabs from '../components/HeadTabs.jsx';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import { Inp, Sel } from '../components/Inputs.jsx';

const MODULES = ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'bill', 'stat',
  'sub_contract', 'production', 'store', 'expense', 'debit_balance', 'salary', 'employee', 'monthly_report', 'party', 'doc', 'bank'];
// Starting ticks for each label. The Admin can change any of them for any user.
const LABELS = {
  store: { modules: ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'store'], money: false },
  accounts: { modules: ['bill', 'sub_contract', 'expense', 'debit_balance', 'salary', 'employee', 'stat', 'monthly_report'], money: true },
  production: { modules: ['production'], money: false },
};
const defaultsFor = (label) => (LABELS[label] ? LABELS[label].modules.map((module) => ({ module, can_view: true, can_create: true, can_edit: false, can_print: true, can_see_money: LABELS[label].money })) : []);

export default function Users() {
  const { t } = useI18n();
  const [rows, setRows] = useState([]);
  const [dialog, setDialog] = useState(null);
  const load = useCallback(() => api('GET', '/api/users').then(setRows), []);
  useEffect(() => { load(); }, [load]);

  return (
    <section>
      <HeadTabs actions={[[t('add'), () => setDialog({})]]} />
      <table>
        <thead><tr><th>{t('username')}</th><th>{t('fullName')}</th><th>{t('email')}</th><th>{t('position')}</th><th>{t('active')}</th><th>{t('actions')}</th></tr></thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'muted'}>
              <td>{u.username}</td><td>{u.full_name}</td><td>{u.email}</td>
              <td>{u.is_admin ? 'Admin' : u.position || t('none')}</td>
              <td>{u.active ? t('active') : t('inactive')}</td>
              <td className="actions"><button className="link" onClick={() => setDialog({ id: u.id })}>{t('edit')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {dialog && <UserDialog id={dialog.id} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
    </section>
  );
}

function UserDialog({ id, onClose, onSaved }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ username: '', password: '', full_name: '', email: '', language: 'bn', label: '', position: '', active: true, is_authorizer: false });
  const [perms, setPerms] = useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [positions, setPositions] = useState([]);
  useEffect(() => { api('GET', '/api/users/positions').then(setPositions).catch(() => {}); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    if (!id) return;
    api('GET', `/api/users/${id}`).then(({ permissions, is_admin, ...u }) => {
      setForm({ ...u, email: u.email ?? '', label: u.label ?? '', position: u.position ?? '' });
      setPerms(permissions);
      setIsAdmin(is_admin);
    });
  }, [id]);

  const permFor = (m) => perms.find((p) => p.module === m);
  function toggle(m, key) {
    const p = permFor(m) || { module: m, can_view: false, can_create: false, can_edit: false, can_print: false, can_see_money: false };
    const next = { ...p, [key]: !p[key] };
    setPerms([...perms.filter((x) => x.module !== m), next]);
  }

  const KEYS5 = ['can_view', 'can_create', 'can_edit', 'can_print', 'can_see_money'];
  const blank = (m) => ({ module: m, can_view: false, can_create: false, can_edit: false, can_print: false, can_see_money: false });
  const rowAll = (m) => KEYS5.every((k) => permFor(m)?.[k]);
  const allOn = MODULES.every(rowAll);
  // Select all (or none) in one row, or in the whole table.
  function setRow(m, on) { setPerms([...perms.filter((x) => x.module !== m), { ...blank(m), ...Object.fromEntries(KEYS5.map((k) => [k, on])) }]); }
  function setAll(on) { setPerms(MODULES.map((m) => ({ ...blank(m), ...Object.fromEntries(KEYS5.map((k) => [k, on])) }))); }

  async function save(e) {
    e.preventDefault();
    setError('');
    try {
      let userId = id;
      if (id) {
        await api('PUT', `/api/users/${id}`, { full_name: form.full_name, email: form.email, language: form.language, label: form.label, position: form.position, active: form.active, is_authorizer: form.is_authorizer });
        if (!isAdmin) await api('PUT', `/api/users/${id}/permissions`, { permissions: perms.filter((p) => p.can_view || p.can_create || p.can_edit || p.can_print || p.can_see_money) });
      } else {
        const body = { ...form, label: form.label || null, position: form.position || null, permissions: perms.length ? perms.filter((p) => p.can_view || p.can_create || p.can_edit || p.can_print || p.can_see_money) : undefined };
        delete body.active;
        userId = (await api('POST', '/api/users', body)).id;
      }
      onSaved(userId);
    } catch (err) {
      setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }

  async function changePassword() {
    setError(''); setNotice('');
    try { await api('PUT', `/api/users/${id}/password`, { password: newPassword }); setNotice(t('passwordSaved')); setNewPassword(''); }
    catch (err) { setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }

  return (
    <Modal title={id ? t('edit') : t('add')} onClose={onClose} wide>
        <form onSubmit={save}>
          <label>{t('username')}<Inp value={form.username} onChange={set('username')} disabled={!!id} required /></label>
          {!id && <label>{t('password')}<Inp type="password" value={form.password} onChange={set('password')} minLength={8} required /></label>}
          <label>{t('fullName')}<Inp value={form.full_name} onChange={set('full_name')} required /></label>
          <label>{t('email')}<Inp type="email" value={form.email} onChange={set('email')} /></label>
          <label>{t('lang')}
            <Sel value={form.language} onChange={set('language')}><option value="bn">বাংলা</option><option value="en">English</option></Sel>
          </label>
          <label className="inline"><Inp type="checkbox" checked={!!form.is_authorizer} onChange={(e) => setForm({ ...form, is_authorizer: e.target.checked })} /> {t('authorizer')}</label>
          {!isAdmin && (
            <>
              <label>{t('position')}
                <Sel value={form.position} onChange={set('position')}>
                  <option value="">{t('none')}</option>
                  {form.position && !positions.includes(form.position) && <option value={form.position}>{form.position}</option>}
                  {positions.map((p) => <option key={p} value={p}>{p}</option>)}
                </Sel>
              </label>
              {positions.length === 0 && <p className="muted">{t('positionHint')}</p>}
              <label>{t('permPreset')}
                <Sel value={form.label} onChange={set('label')}>
                  <option value="">{t('none')}</option>
                  {Object.keys(LABELS).map((l) => <option key={l} value={l}>{t(l)}</option>)}
                </Sel>
              </label>
              <button type="button" className="link" onClick={() => setPerms(defaultsFor(form.label))}>{t('applyLabel')}</button>
              <h3>{t('permissions')}</h3>
              <table className="perm">
                <thead><tr><th><label className="inline"><Inp type="checkbox" checked={allOn} onChange={(e) => setAll(e.target.checked)} /> {t('selectAll')}</label></th><th>{t('canView')}</th><th>{t('canCreate')}</th><th>{t('canEdit')}</th><th>{t('canPrint')}</th><th>{t('canMoney')}</th><th>{t('selectRow')}</th></tr></thead>
                <tbody>
                  {MODULES.map((m) => (
                    <tr key={m}>
                      <td>{t(`nav.${m}`)}</td>
                      {['can_view', 'can_create', 'can_edit', 'can_print', 'can_see_money'].map((k) => (
                        <td key={k}><Inp type="checkbox" checked={!!permFor(m)?.[k]} onChange={() => toggle(m, k)} aria-label={`${t(`nav.${m}`)} ${k}`} /></td>
                      ))}
                      <td><Inp type="checkbox" checked={rowAll(m)} onChange={(e) => setRow(m, e.target.checked)} aria-label={`${t(`nav.${m}`)} ${t('selectRow')}`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {id && (
                <label className="inline"><Inp type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> {t('active')}</label>
              )}
            </>
          )}
          {isAdmin && <p className="muted">{t('adminNote')}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <button type="submit">{t('save')}</button>
        </form>
        {id && (
          <div style={{ marginTop: 14 }}>
            <label>{t('tempPassword')}<Inp type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></label>
            <button type="button" onClick={changePassword} disabled={newPassword.length < 8}>{t('setPassword')}</button>
          </div>
        )}
    </Modal>
  );
}
