import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, getToken, setToken } from './api.js';
import { useI18n } from './i18n.jsx';
import Login from './pages/Login.jsx';
import Parties from './pages/Parties.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import Signature from './pages/Signature.jsx';
import YarnReceived from './pages/YarnReceived.jsx';
import ChallanPage from './pages/ChallanPage.jsx';
import FabricsPage from './pages/FabricsPage.jsx';
import BillPage from './pages/BillPage.jsx';
import MonthlyReport from './pages/MonthlyReport.jsx';
import SubContract from './pages/SubContract.jsx';
import Stat from './pages/Stat.jsx';
import Salary from './pages/Salary.jsx';
import Expense from './pages/Expense.jsx';
import Store from './pages/Store.jsx';
import Home from './pages/Home.jsx';
import WastagePage from './pages/WastagePage.jsx';
import Production from './pages/Production.jsx';
import Icon from './components/Icon.jsx';
import { RecordPage, DocFiles, LcPage } from './pages/Doc.jsx';
import PrintSample from './pages/PrintSample.jsx';
import ResetPassword from './pages/ResetPassword.jsx';

// Sidebar order follows the Part 1 requirements. A page is listed only when the user may view it.
const MENU = ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'bill', 'stat',
  'sub_contract', 'production', 'store', 'expense', 'salary', 'monthly_report', 'party', 'users', 'settings', 'print_sample', 'signature', 'doc_profile', 'doc_quotation', 'doc_files', 'doc_lc', 'doc_notice'];
// The menu keeps the client's order inside each group; the headings only help the eye.
const GROUPS = [
  ['inventory', ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'stat', 'production', 'store']],
  ['finance', ['bill', 'sub_contract', 'expense']],
  ['hrm', ['salary']],
  ['reports', ['monthly_report']],
  ['doc', ['doc_profile', 'doc_quotation', 'doc_files', 'doc_lc', 'doc_notice']],
  ['system', ['party', 'users', 'settings', 'signature', 'print_sample']],
];
const BUILT = { doc_profile: (props) => <RecordPage section="profile" {...props} />, doc_quotation: (props) => <RecordPage section="quotation" {...props} />, doc_notice: (props) => <RecordPage section="notice" {...props} />, doc_files: DocFiles, doc_lc: LcPage, monthly_report: MonthlyReport, sub_contract: SubContract, stat: Stat, salary: Salary, expense: Expense, store: Store, production: Production, fabrics_delivery: (props) => <FabricsPage kind="fabrics_delivery" {...props} />, fabrics_received: (props) => <FabricsPage kind="fabrics_received" {...props} />, wastage_delivery: WastagePage, bill: BillPage, yarn_delivery: (props) => <ChallanPage kind="yarn_delivery" {...props} />, yarn_return: (props) => <ChallanPage kind="yarn_return" {...props} />, yarn_received: YarnReceived, signature: Signature, party: Parties, users: Users, settings: Settings, print_sample: PrintSample };

function Placeholder() {
  const { t } = useI18n();
  return <p className="muted">{t('comingSoon')}</p>;
}

export default function App() {
  const { t, lang, setLang } = useI18n();
  const { pathname } = useLocation();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!getToken()) return setReady(true);
    api('GET', '/api/me').then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  if (!user) {
    return (
      <Routes>
        <Route path="/reset" element={<ResetPassword />} />
        <Route path="/forgot" element={<ResetPassword forgot />} />
        <Route path="*" element={<Login onSignedIn={setUser} />} />
      </Routes>
    );
  }

  const may = (m) => user.is_admin || user.permissions[m]?.can_view;
  const visible = MENU.filter((m) => (m === 'signature' ? user.is_authorizer : m === 'users' || m === 'settings' || m === 'print_sample' ? user.is_admin : m.startsWith('doc_') ? may('doc') : may(m)));

  return (
    <div className={`shell${menuOpen ? ' menu-open' : ''}`}>
      <div className="scrim" onClick={() => setMenuOpen(false)} />
      <aside className="sidebar" onClick={() => setMenuOpen(false)}>
        <h1>{t('appName')}</h1>
        <nav>
          <div className="nav-group"><NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}><Icon name="home" />{t('nav.home')}</NavLink></div>
          {GROUPS.map(([g, items]) => {
            const mine = items.filter((m) => visible.includes(m));
            if (!mine.length) return null;
            return (
              <div key={g} className="nav-group">
                <span className="nav-head">{t(`grp.${g}`)}</span>
                {mine.map((m) => <NavLink key={m} to={`/${m}`} className={({ isActive }) => (isActive ? 'active' : '')}><Icon name={m} />{t(`nav.${m}`)}</NavLink>)}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="menu-btn secondary" aria-label="Menu" onClick={() => setMenuOpen(true)}><Icon name="menu" size={20} /></button>
          <h2 className="title">{pathname === '/' ? t('nav.home') : t(`nav.${pathname.slice(1)}`) !== `nav.${pathname.slice(1)}` ? t(`nav.${pathname.slice(1)}`) : ''}</h2>
          <span className="who"><i className="avatar">{(user.full_name || '?').trim().slice(0, 1).toUpperCase()}</i><span className="who-name">{user.full_name}</span></span>
          <button className="link" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{t('language')}</button>
          <button className="link" onClick={() => window.print()}>{t('print')}</button>
          <button className="link" onClick={() => { setToken(null); setUser(null); }}>{t('signOut')}</button>
        </header>
        <main className="content">
          <Routes>
            <Route path="/" element={<Home user={user} />} />
            {visible.map((m) => {
              const Page = BUILT[m] || Placeholder;
              return <Route key={m} path={`/${m}`} element={<Page user={user} />} />;
            })}
            <Route path="*" element={<Placeholder />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
