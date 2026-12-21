import { useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import SignatureImage from '../components/SignatureImage.jsx';
import { Inp } from '../components/Inputs.jsx';

// For authorizers: upload or replace your own signature picture. It prints above "Authorised By" on challans you approve.
export default function Signature({ user }) {
  const { t } = useI18n();
  const [has, setHas] = useState(!!user.has_signature);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState('');

  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setMsg('');
    if (file.size > 200 * 1024) return setMsg(t('sigTooBig'));
    const base64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    try { await api('PUT', '/api/me/signature', { image: base64 }); setHas(true); setVersion((v) => v + 1); setMsg(t('saved')); }
    catch (err) { setMsg(err instanceof ApiError ? err.message : t('serverError')); }
  }
  async function remove() {
    await api('DELETE', `/api/users/${user.id}/signature`);
    setHas(false); setMsg('');
  }

  return (
    <section>
      <p>{t('sigHelp')}</p>
      <div className="sig-box">{has ? <SignatureImage userId={user.id} version={version} /> : <span className="muted">{t('noSignature')}</span>}</div>
      <div className="toolbar">
        <label className="file-btn">{has ? t('sigReplace') : t('sigChoose')}<Inp type="file" accept="image/png,image/jpeg" onChange={pick} hidden /></label>
        {has && <button type="button" className="secondary" onClick={remove}>{t('sigRemove')}</button>}
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
