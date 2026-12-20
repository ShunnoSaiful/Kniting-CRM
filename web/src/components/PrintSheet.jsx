import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

// One A4 page for challans, bills and reports. It always prints the latest values, in the language the
// user has chosen, with English digits. Content goes in `children`; the header and signature block are shared.
// Company details are placeholders until the client supplies them (plan task 0.4).
const COMPANY = {
  en: { name: 'Company Name', address: 'Factory address, city', phone: 'Phone: 00000 000000' },
  bn: { name: 'কোম্পানির নাম', address: 'কারখানার ঠিকানা, শহর', phone: 'ফোন: 00000 000000' },
};

export function PrintSheet({ title, meta = [], children, signatures = ['preparedBy', 'receivedBy', 'authorisedBy'] }) {
  const { t, lang } = useI18n();
  const [co, setCo] = useState(null);
  useEffect(() => { api('GET', '/api/company').then(setCo).catch(() => {}); }, []);
  // The Admin's Settings win; any blank field falls back to the placeholder.
  const d = COMPANY[lang];
  const pick = (own, fallback) => (own && own.trim()) || fallback;
  const bn = lang === 'bn';
  const c = {
    name: pick(co && (bn ? co.company_name_bn || co.company_name : co.company_name), d.name),
    address: pick(co && (bn ? co.company_address_bn || co.company_address : co.company_address), d.address),
    phone: co && co.company_phone ? `${bn ? 'ফোন' : 'Phone'}: ${co.company_phone}` : d.phone,
  };
  return (
    <article className="sheet">
      <header className="sheet-head">
        <h1>{c.name}</h1>
        <p>{c.address} · {c.phone}</p>
        <h2>{title}</h2>
      </header>
      <dl className="sheet-meta">
        {meta.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
      {children}
      <footer className="sheet-sign">
        {signatures.map((s) => <div key={s}><span />{t(s)}</div>)}
      </footer>
    </article>
  );
}

export const printNow = () => window.print();
