import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Field from '../components/Field.jsx';
import { compressImage } from '../lib/image.js';
import { applyTheme, FONT_CHOICES } from '../lib/theme.js';
import { Inp, Sel } from '../components/Inputs.jsx';

// Admin-only: company details for the print header, and the mail server used for password-reset emails.
export default function Settings() {
  const { t } = useI18n();
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const [testTo, setTestTo] = useState('');
  useEffect(() => { api('GET', '/api/settings').then(setF); }, []);
  if (!f) return null;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const say = (m) => setMsg(m);

  const pickLogoFor = (key) => async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { base64, mime } = await compressImage(file, 280 * 1024, { mime: file.type === 'image/png' ? 'image/png' : 'image/jpeg', maxSide: 600 }).catch(() => compressImage(file, 280 * 1024, { maxSide: 600 }));
      setF((cur) => ({ ...cur, [key]: `data:${mime};base64,${base64}` }));
    } catch { say(t('stLogoBig')); }
  };
  const pickLogo = pickLogoFor('company_logo');
  const pickAppLogo = pickLogoFor('company_app_logo');

  async function save(e) {
    e.preventDefault();
    try {
      const { smtp_pass_set, ...body } = f;
      const saved = await api('PUT', '/api/settings', body);
      setF(saved); applyTheme(saved);
      say(t('saved'));
    } catch (err) { say(err instanceof ApiError ? err.message : String(err)); }
  }
  async function sendTest() {
    say('…');
    try {
      const r = await api('POST', '/api/settings/test-email', { to: testTo });
      say(r.sent ? t('testSent') : t('testNotSent'));
    } catch (err) { say(err instanceof ApiError ? err.message : String(err)); }
  }

  return (
    <section>
      <form onSubmit={save} className="settings">
        <h3>{t('companyHeader')}</h3>
        <Field label={t('companyNameEn')} value={f.company_name} onChange={set('company_name')} />
        <Field label={t('companyNameBn')} value={f.company_name_bn} onChange={set('company_name_bn')} />
        <Field label={t('addressEn')} value={f.company_address} onChange={set('company_address')} />
        <Field label={t('addressBn')} value={f.company_address_bn} onChange={set('company_address_bn')} />
        <Field label={t('phone')} value={f.company_phone} onChange={set('company_phone')} />
        <Field label={t('stTagline')} value={f.company_tagline} onChange={set('company_tagline')} />
        <Field label={t('stShort')} value={f.company_short_name} onChange={set('company_short_name')} />
        <Field type="email" label="Email" value={f.company_email} onChange={set('company_email')} />
        <Field label={t('stBankName')} value={f.company_bank_name} onChange={set('company_bank_name')} />
        <Field label={t('stBankBranch')} value={f.company_bank_branch} onChange={set('company_bank_branch')} />
        <Field label={t('stBankAccount')} value={f.company_bank_account} onChange={set('company_bank_account')} />
        <div className="logo-row">
          <label className="file-btn">{t('stLogo')}<Inp type="file" accept="image/png,image/jpeg" hidden onChange={pickLogo} /></label>
          {f.company_logo ? <><img src={f.company_logo} alt="" className="logo-preview" /><button type="button" className="secondary" onClick={() => setF({ ...f, company_logo: '' })}>{t('delete')}</button></> : <span className="muted">PNG / JPEG, 300 KB</span>}
        </div>
        <div className="logo-row">
          <label className="file-btn">{t('stAppLogo')}<Inp type="file" accept="image/png,image/jpeg" hidden onChange={pickAppLogo} /></label>
          {f.company_app_logo ? <><img src={f.company_app_logo} alt="" className="logo-preview" /><button type="button" className="secondary" onClick={() => setF({ ...f, company_app_logo: '' })}>{t('delete')}</button></> : <span className="muted">PNG / JPEG, 300 KB</span>}
        </div>
        <Field label={t('stAppName')} value={f.company_app_name} onChange={set('company_app_name')} placeholder="BackslashERP" />
        <label className="check-row"><input type="checkbox" checked={f.company_app_show_name !== '0'} onChange={(e) => setF({ ...f, company_app_show_name: e.target.checked ? '1' : '0' })} /> {t('stAppShowName')}</label>
        <h3>{t('stTheme')}</h3>
        <div className="theme-row">
          <label>{t('stThemeColor')}<Inp type="color" value={f.company_theme_color || '#2b2be3'} onChange={(e) => { setF({ ...f, company_theme_color: e.target.value }); applyTheme({ ...f, company_theme_color: e.target.value }); }} /></label>
          <label>{t('stThemeFontColor')}<Inp type="color" value={f.company_theme_font_color || '#1b2430'} onChange={(e) => { setF({ ...f, company_theme_font_color: e.target.value }); applyTheme({ ...f, company_theme_font_color: e.target.value }); }} /></label>
          <label>{t('stThemeFont')}
            <Sel value={f.company_theme_font || ''} onChange={(e) => { setF({ ...f, company_theme_font: e.target.value }); applyTheme({ ...f, company_theme_font: e.target.value }); }}>
              <option value="">{t('stThemeDefault')}</option>
              {FONT_CHOICES.map((k) => <option key={k} value={k}>{t(`font_${k}`)}</option>)}
            </Sel>
          </label>
          <label>{t('stThemeSize')}
            <Sel value={f.company_theme_font_size || ''} onChange={(e) => { setF({ ...f, company_theme_font_size: e.target.value }); applyTheme({ ...f, company_theme_font_size: e.target.value }); }}>
              <option value="">{t('stThemeDefault')}</option>
              {[12, 13, 14, 15, 16, 17, 18, 20].map((n) => <option key={n} value={String(n)}>{n} px</option>)}
            </Sel>
          </label>
          <button type="button" className="secondary" onClick={() => { const z = { ...f, company_theme_color: '', company_theme_font: '', company_theme_font_size: '', company_theme_font_color: '' }; setF(z); applyTheme(z); }}>{t('stThemeReset')}</button>
        </div>
        <h3>{t('mailServer')}</h3>
        <Field label={t('smtpHost')} value={f.smtp_host} onChange={set('smtp_host')} placeholder="smtp.example.com" />
        <Field label={t('smtpPort')} value={f.smtp_port} onChange={set('smtp_port')} placeholder="587" />
        <Field as="select" label={t('smtpSecure')} value={f.smtp_secure} onChange={set('smtp_secure')}>
          <option value="">STARTTLS (587)</option>
          <option value="true">SSL (465)</option>
        </Field>
        <Field label={t('smtpUser')} value={f.smtp_user} onChange={set('smtp_user')} autoComplete="off" />
        <Field type="password" label={t('smtpPass')} value={f.smtp_pass || ''} onChange={set('smtp_pass')} autoComplete="new-password"
          placeholder={f.smtp_pass_set ? '••••••• (' + t('keepIfBlank') + ')' : ''} />
        <Field label={t('mailFrom')} value={f.mail_from} onChange={set('mail_from')} placeholder="Factory <no-reply@example.com>" />
        <div className="toolbar"><button type="submit">{t('save')}</button></div>
      </form>
      <div className="toolbar">
        <Inp type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="name@example.com" />
        <button type="button" onClick={sendTest} disabled={!testTo}>{t('sendTest')}</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
