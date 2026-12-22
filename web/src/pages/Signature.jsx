import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import SignatureImage from '../components/SignatureImage.jsx';
import { Inp } from '../components/Inputs.jsx';
import { compressImage } from '../lib/image.js';

// For authorizers: upload or replace your own signature picture. It prints above "Authorised By" on challans you approve.
export default function Signature({ user }) {
  const { t } = useI18n();
  const [has, setHas] = useState(!!user.has_signature);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState('');
  // the signed-in user object is old by the time you come back here, so ask the server whether a signature is saved
  useEffect(() => { api('GET', '/api/me').then((m) => setHas(!!m.has_signature)).catch(() => {}); }, []);

  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setMsg('');
    let base64;
    try { base64 = (await compressImage(file, 200 * 1024, { mime: 'image/png', maxSide: 600 }).catch(() => compressImage(file, 200 * 1024, { maxSide: 600 }))).base64; } catch { return setMsg(t('sigTooBig')); }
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
