import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, setToken } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Inp } from '../components/Inputs.jsx';
import { LoginSchema, check } from '../schemas.js';

export default function Login({ onSignedIn }) {
  const { t, lang, setLang } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    const bad = check(LoginSchema, { username, password }, t);
    if (bad) return setError(bad);
    try {
      const { token } = await api('POST', '/api/login', { username, password });
      setToken(token);
      onSignedIn(await api('GET', '/api/me'));
    } catch (err) {
      setError(err.status === 401 ? t('wrongLogin') : t('serverError'));
    }
  }

  return (
    <div className="login">
      <form noValidate onSubmit={submit} className="card">
        <div className="login-mark">{(t('appName') || 'B').charAt(0)}</div>
        <h1>{t('welcomeBack')}</h1>
        <p className="login-sub">{t('welcomeSub')}</p>
        <label>{t('username')}<Inp value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" /></label>
        <label>{t('password')}<Inp type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit">{t('signIn')}</button>
        <Link to="/forgot" className="link" style={{ display: 'block', margin: '8px 0' }}>{t('forgot')}</Link>
        <button type="button" className="link" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{t('language')}</button>
      </form>
    </div>
  );
}
