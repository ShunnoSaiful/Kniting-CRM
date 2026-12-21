import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Inp } from '../components/Inputs.jsx';

// Without `forgot` this is the page the emailed link opens (/reset?token=...). With it, the page asks for an email.
export default function ResetPassword({ forgot = false }) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      if (forgot) {
        await api('POST', '/api/password/forgot', { email: value });
        setMessage(t('linkSent'));
      } else {
        await api('POST', '/api/password/reset', { token: params.get('token'), password: value });
        setMessage(t('resetDone'));
      }
    } catch (err) {
      setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }

  return (
    <div className="login">
      <form onSubmit={submit} className="card">
        <h1>{t('appName')}</h1>
        {!message && (
          <label>
            {forgot ? t('email') : t('newPassword')}
            <Inp type={forgot ? 'email' : 'password'} value={value} onChange={(e) => setValue(e.target.value)} required minLength={forgot ? undefined : 8} autoFocus />
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {!message && <button type="submit">{forgot ? t('sendLink') : t('save')}</button>}
        <Link to="/" className="link" style={{ display: 'block', marginTop: 10 }}>{t('backToSignIn')}</Link>
      </form>
    </div>
  );
}
