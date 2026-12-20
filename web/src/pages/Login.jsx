import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, setToken } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function Login({ onSignedIn }) {
  const { t, lang, setLang } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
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
      <form onSubmit={submit} className="card">
        <h1>{t('appName')}</h1>
        <label>{t('username')}<input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" /></label>
        <label>{t('password')}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit">{t('signIn')}</button>
        <Link to="/forgot" className="link" style={{ display: 'block', margin: '8px 0' }}>{t('forgot')}</Link>
        <button type="button" className="link" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{t('language')}</button>
      </form>
    </div>
  );
}
