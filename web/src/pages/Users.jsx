import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';

const MODULES = ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'bill', 'stat',
  'sub_contract', 'production', 'store', 'expense', 'debit_balance', 'salary', 'monthly_report', 'party', 'doc', 'bank'];
// Starting ticks for each label. The Admin can change any of them for any user.
const LABELS = {
  store: { modules: ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'store'], money: false },
  accounts: { modules: ['bill', 'sub_contract', 'expense', 'debit_balance', 'salary', 'stat', 'monthly_report'], money: true },
  production: { modules: ['production'], money: false },
};
const defaultsFor = (label) => (LABELS[label] ? LABELS[label].modules.map((module) => ({ module, can_view: true, can_create: true, can_see_money: LABELS[label].money })) : []);

export default function Users() {
  const { t } = useI18n();
  const [rows, setRows] = useState([]);
  const [dialog, setDialog] = useState(null);
  const load = useCallback(() => api('GET', '/api/users').then(setRows), []);
  useEffect(() => { load(); }, [load]);

  return (
    <section>
      <div className="toolbar"><button onClick={() => setDialog({})}>{t('add')}</button></div>
      <table>
        <thead><tr><th>{t('username')}</th><th>{t('fullName')}</th><th>{t('email')}</th><th>{t('label')}</th><th>{t('active')}</th><th>{t('actions')}</th></tr></thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'muted'}>
              <td>{u.username}</td><td>{u.full_name}</td><td>{u.email}</td>
              <td>{u.is_admin ? 'Admin' : u.label ? t(u.label) : t('none')}</td>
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
  const [form, setForm] = useState({ username: '', password: '', full_name: '', email: '', language: 'bn', label: '', active: true, is_authorizer: false });
  const [perms, setPerms] = useState([]);
  const [roles, setRoles] = useState([]);
  useEffect(() => { api('GET', '/api/roles').then(setRoles).catch(() => {}); }, []);
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    if (!id) return;
    api('GET', `/api/users/${id}`).then(({ permissions, is_admin, ...u }) => {
      setForm({ ...u, email: u.email ?? '', label: u.label ?? '' });
      setPerms(permissions);
      setIsAdmin(is_admin);
    });
  }, [id]);

  const permFor = (m) => perms.find((p) => p.module === m);
  function toggle(m, key) {
    const p = permFor(m) || { module: m, can_view: false, can_create: false, can_see_money: false };
    const next = { ...p, [key]: !p[key] };
    setPerms([...perms.filter((x) => x.module !== m), next]);
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    try {
      let userId = id;
      if (id) {
        await api('PUT', `/api/users/${id}`, { full_name: form.full_name, email: form.email, language: form.language, label: form.label, active: form.active, is_authorizer: form.is_authorizer });
        if (!isAdmin) await api('PUT', `/api/users/${id}/permissions`, { permissions: perms.filter((p) => p.can_view || p.can_create || p.can_see_money) });
      } else {
        const body = { ...form, label: form.label || null, permissions: perms.length ? perms.filter((p) => p.can_view || p.can_create || p.can_see_money) : undefined };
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
          <label>{t('username')}<input value={form.username} onChange={set('username')} disabled={!!id} required /></label>
          {!id && <label>{t('password')}<input type="password" value={form.password} onChange={set('password')} minLength={8} required /></label>}
          <label>{t('fullName')}<input value={form.full_name} onChange={set('full_name')} required /></label>
          <label>{t('email')}<input type="email" value={form.email} onChange={set('email')} /></label>
          <label>{t('lang')}
            <select value={form.language} onChange={set('language')}><option value="bn">বাংলা</option><option value="en">English</option></select>
          </label>
          <label className="inline"><input type="checkbox" checked={!!form.is_authorizer} onChange={(e) => setForm({ ...form, is_authorizer: e.target.checked })} /> {t('authorizer')}</label>
          {!isAdmin && (
            <>
              <label>{t('label')}
                <select value={form.label} onChange={set('label')}>
                  <option value="">{t('none')}</option>
                  {Object.keys(LABELS).map((l) => <option key={l} value={l}>{t(l)}</option>)}
                </select>
              </label>
              <button type="button" className="link" onClick={() => setPerms(defaultsFor(form.label))}>{t('applyLabel')}</button>
              {roles.length > 0 && (
                <label>{t('rlApply')}
                  <select value="" onChange={(e) => { const r = roles.find((x) => String(x.id) === e.target.value); if (r) setPerms(r.permissions.map((p) => ({ ...p }))); }}>
                    <option value="">{t('none')}</option>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
              )}
              <h3>{t('permissions')}</h3>
              <table className="perm">
                <thead><tr><th></th><th>{t('canView')}</th><th>{t('canCreate')}</th><th>{t('canMoney')}</th></tr></thead>
                <tbody>
                  {MODULES.map((m) => (
                    <tr key={m}>
                      <td>{t(`nav.${m}`)}</td>
                      {['can_view', 'can_create', 'can_see_money'].map((k) => (
                        <td key={k}><input type="checkbox" checked={!!permFor(m)?.[k]} onChange={() => toggle(m, k)} aria-label={`${t(`nav.${m}`)} ${k}`} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {id && (
                <label className="inline"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> {t('active')}</label>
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
            <label>{t('tempPassword')}<input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></label>
            <button type="button" onClick={changePassword} disabled={newPassword.length < 8}>{t('setPassword')}</button>
          </div>
        )}
    </Modal>
  );
}
