import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, setToken } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Flag from '../components/Flag.jsx';
import { Inp } from '../components/Inputs.jsx';
import { getBrand } from '../lib/theme.js';
import { LoginSchema, check } from '../schemas.js';

const KEY = 'lastUser';
function remembered() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}

export default function Login({ onSignedIn }) {
  const { t, lang, setLang } = useI18n();
  const [last, setLast] = useState(remembered);
  const [username, setUsername] = useState(last?.username || '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    const bad = check(LoginSchema, { username, password }, t);
    if (bad) return setError(bad);
    try {
      const { token } = await api('POST', '/api/login', { username, password });
      setToken(token);
      const me = await api('GET', '/api/me');
      try { localStorage.setItem(KEY, JSON.stringify({ username, name: me.name || me.full_name || me.username || username })); } catch { /* ignore */ }
      onSignedIn(me);
    } catch (err) {
      setError(err.status === 401 ? t('wrongLogin') : t('serverError'));
    }
  }

  function another() {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    setLast(null); setUsername(''); setPassword(''); setError('');
  }

  const logo = getBrand().company_app_logo;
  const shown = last?.name || last?.username || '';
  return (
    <div className="login">
      <form noValidate onSubmit={submit} className="card">
        {logo && <img className="login-logo" src={logo} alt="" />}
        <h1>{t('welcomeBack')}</h1>
        {last ? (
          <>
            <div className="login-avatar" aria-hidden="true">{shown.charAt(0).toUpperCase()}</div>
            <p className="login-user">{shown}</p>
          </>
        ) : (
          <p className="login-sub">{t('welcomeSub')}</p>
        )}
        {!last && (
          <label>{t('username')}<Inp value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" /></label>
        )}
        <label>
          {t('password')}
          <span className="pw-wrap">
            <Inp type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={!!last} autoComplete="current-password" />
            <button type="button" className="pw-eye" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" />
                {!show && <path d="M3 3l18 18" />}
              </svg>
            </button>
          </span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit">{t('signIn')}</button>
        <Link to="/forgot" className="link" style={{ display: 'block', margin: '8px 0' }}>{t('forgot')}</Link>
        {last && <button type="button" className="link" onClick={another}>{lang === 'bn' ? 'অন্য অ্যাকাউন্টে লগইন' : 'Use another account'}</button>}
        <button type="button" className="link" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}><Flag code={lang === 'bn' ? 'en' : 'bn'} size={13} /> {lang === 'bn' ? 'English' : 'বাংলা'}</button>
      </form>
    </div>
  );
}
