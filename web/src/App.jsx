import { useEffect, useRef, useState } from 'react';
import { applyTheme, getBrand, saveBrand } from './lib/theme.js';
import ThemeCustomizer from './components/ThemeCustomizer.jsx';
import { useMantineColorScheme } from '@mantine/core';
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
import Employee from './pages/Employee.jsx';
import Salary from './pages/Salary.jsx';
import Expense from './pages/Expense.jsx';
import Store from './pages/Store.jsx';
import Home from './pages/Home.jsx';
import WastagePage from './pages/WastagePage.jsx';
import Production from './pages/Production.jsx';
import Flag from './components/Flag.jsx';
import Icon from './components/Icon.jsx';
import { RecordPage, DocFiles, LcPage } from './pages/Doc.jsx';
import { BankPage, CreditPage } from './pages/Finance2.jsx';
import PrintSample from './pages/PrintSample.jsx';
import Trash from './pages/Trash.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import { UserContext } from './lib/perm.jsx';

// Sidebar order follows the Part 1 requirements. A page is listed only when the user may view it.
const MENU = ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'bill', 'stat',
  'sub_contract', 'production', 'store', 'expense', 'employee', 'salary', 'monthly_report', 'party', 'users', 'settings', 'print_sample', 'trash', 'signature', 'doc_profile', 'doc_quotation', 'doc_files', 'doc_lc', 'doc_notice', 'bank', 'credit_voucher'];
// The menu keeps the client's order inside each group; the headings only help the eye.
const GROUPS = [
  ['inventory', ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'stat', 'production', 'store']],
  ['finance', ['bill', 'credit_voucher', 'sub_contract', 'bank', 'expense']],
  ['hrm', ['employee', 'salary']],
  ['reports', ['monthly_report']],
  ['doc', ['doc_profile', 'doc_quotation', 'doc_files', 'doc_lc', 'doc_notice']],
  ['system', ['party', 'users', 'settings', 'signature', 'print_sample', 'trash']],
];
const BUILT = { trash: Trash, employee: Employee, bank: BankPage, credit_voucher: CreditPage, doc_profile: (props) => <RecordPage section="profile" {...props} />, doc_quotation: (props) => <RecordPage section="quotation" {...props} />, doc_notice: (props) => <RecordPage section="notice" {...props} />, doc_files: DocFiles, doc_lc: LcPage, monthly_report: MonthlyReport, sub_contract: SubContract, stat: Stat, salary: Salary, expense: Expense, store: Store, production: Production, fabrics_delivery: (props) => <FabricsPage kind="fabrics_delivery" {...props} />, fabrics_received: (props) => <FabricsPage kind="fabrics_received" {...props} />, wastage_delivery: WastagePage, bill: BillPage, yarn_delivery: (props) => <ChallanPage kind="yarn_delivery" {...props} />, yarn_return: (props) => <ChallanPage kind="yarn_return" {...props} />, yarn_received: YarnReceived, signature: Signature, party: Parties, users: Users, settings: Settings, print_sample: PrintSample };

const GROUP_ICON = { inventory: 'store', finance: 'bill', hrm: 'salary', reports: 'monthly_report', doc: 'doc_files', system: 'settings' };

// A small dropdown that closes when you click anywhere else.
function Drop({ button, children, align = 'right', cls = '', iconBtn = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  return (
    <div className="drop" ref={ref}>
      <button type="button" className={`drop-btn${iconBtn ? ' icon' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>{button}</button>
      {open && <div className={`drop-menu ${align} ${cls}`} onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

function Placeholder() {
  const { t } = useI18n();
  return <p className="muted">{t('comingSoon')}</p>;
}

// Default mark: a bold B on a dark square, used until a logo is uploaded in Settings.
function BrandMark() {
  return <svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true"><rect width="40" height="40" rx="8" fill="#e5484d" /><path d="M8 11h24M8 29h24" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" /><path d="M14 11v18h8a5 5 0 0 0 0-9h-8M14 20h7a4.5 4.5 0 0 0 0-9" fill="none" stroke="#1c1c22" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export default function App() {
  const { t, lang, setLang } = useI18n();
  const { pathname } = useLocation();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState({});
  const [waiting, setWaiting] = useState(0);
  const [pending, setPending] = useState([]);
  const [appLogo, setAppLogo] = useState(() => getBrand().company_app_logo || '');
  const [appName, setAppName] = useState(() => getBrand().company_app_name || '');
  const [showName, setShowName] = useState(() => getBrand().company_app_show_name !== '0');
  const { setColorScheme } = useMantineColorScheme();
  // Light by default (not the phone's setting); dark only when the user chooses it.
  const [dark, setDarkState] = useState(() => { try { return localStorage.getItem('themeChoice') === 'dark'; } catch { return false; } });
  const setDark = (v) => { const on = typeof v === 'function' ? v(dark) : v; setDarkState(on); try { localStorage.setItem('themeChoice', on ? 'dark' : 'light'); } catch { /* private mode */ } };
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; setColorScheme(dark ? 'dark' : 'light'); }, [dark]);

  useEffect(() => {
    if (!getToken()) return setReady(true);
    api('GET', '/api/me').then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const f = () => { const b = getBrand(); setAppLogo(b.company_app_logo || ''); setAppName(b.company_app_name || ''); setShowName(b.company_app_show_name !== '0'); };
    window.addEventListener('brand', f); return () => window.removeEventListener('brand', f);
  }, []);

  useEffect(() => {
    if (!user) return;
    api('GET', '/api/dashboard?period=total').then((d) => setWaiting(Number(d.waiting_approval) || 0)).catch(() => {});
    api('GET', '/api/approvals/pending').then(setPending).catch(() => {});
    api('GET', '/api/company').then((c) => { setAppLogo(c.company_app_logo || ''); setAppName(c.company_app_name || ''); setShowName(c.company_app_show_name !== '0'); applyTheme(c); saveBrand(c); }).catch(() => {});
  }, [user, pathname]);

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
  const visible = MENU.filter((m) => (m === 'signature' ? user.is_authorizer : m === 'users' || m === 'settings' || m === 'print_sample' || m === 'trash' ? user.is_admin : m === 'credit_voucher' ? (user.is_admin || (user.permissions.bill?.can_view && user.permissions.bill?.can_see_money)) : m.startsWith('doc_') ? may('doc') : may(m)));

  const current = '/' + pathname.split('/')[1];
  const toggleGroup = (g, hasActive) => setOpenGroups((o) => ({ ...o, [g]: !(o[g] ?? hasActive) }));
  const title = pathname === '/' ? t('nav.home') : t(`nav.${pathname.slice(1)}`) !== `nav.${pathname.slice(1)}` ? t(`nav.${pathname.slice(1)}`) : '';

  return (
    <UserContext.Provider value={user}>
    <div className={`shell${menuOpen ? ' menu-open' : ''}${collapsed ? ' collapsed' : ''}`}>
      <div className="scrim" onClick={() => setMenuOpen(false)} />
      <aside className="sidebar">
        <h1 className={`brand${appLogo && !showName ? " logo-only" : ""}`}>{appLogo && <img src={appLogo} alt="" />}{appName && showName && <span>{appName}</span>}</h1>
        <nav>
          <NavLink to="/" end className={({ isActive }) => `top-link${isActive ? ' active' : ''}`} onClick={() => setMenuOpen(false)}><Icon name="home" /><span>{t('nav.home')}</span></NavLink>
          {GROUPS.map(([g, items]) => {
            const mine = items.filter((m) => visible.includes(m));
            if (!mine.length) return null;
            const hasActive = mine.some((m) => current === `/${m}`);
            const open = openGroups[g] ?? hasActive;
            return (
              <div key={g} className={`nav-group${open ? ' open' : ''}${hasActive ? ' has-active' : ''}`}>
                <button type="button" className="nav-head" onClick={() => toggleGroup(g, hasActive)} aria-expanded={open}>
                  <Icon name={GROUP_ICON[g] || 'doc_files'} /><span>{t(`grp.${g}`)}</span><Icon name="chevron" size={14} />
                </button>
                <div className="nav-collapse" aria-hidden={!open}>
                  <div className="nav-sub" inert={!open}>
                    {mine.map((m) => <NavLink key={m} to={`/${m}`} onClick={() => setMenuOpen(false)} className={({ isActive }) => (isActive ? 'active' : '')}>{t(`nav.${m}`)}</NavLink>)}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>
        <div className="side-ver">v1.0</div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="menu-btn" aria-label="Menu" onClick={() => (window.innerWidth <= 900 ? setMenuOpen(true) : setCollapsed(!collapsed))}><Icon name="menu" size={22} /></button>
          <span className="topbar-path" />
          <span className="grow" />
          <Drop button={<><Flag code={lang} size={14} />{lang === 'bn' ? 'বাংলা' : 'English'}<Icon name="chevron" size={12} /></>}>
            <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}><Flag code="en" size={14} />English</button>
            <button type="button" className={lang === 'bn' ? 'on' : ''} onClick={() => setLang('bn')}><Flag code="bn" size={14} />বাংলা</button>
          </Drop>
          <button type="button" className="menu-btn" title={dark ? t('tbLight') : t('tbDark')} aria-label={dark ? t('tbLight') : t('tbDark')} onClick={() => setDark(!dark)}><Icon name={dark ? 'sun' : 'moon'} size={20} /></button>
          <span id="cust-slot" className="cust-slot" />
          <Drop cls="notif" button={<><Icon name="bell" size={20} />{waiting > 0 && <i>{waiting > 99 ? '99+' : waiting}</i>}</>} iconBtn>
            <div className="drop-name">{t('tbNotif')}</div>
            {pending.length ? pending.map((p) => <NavLink key={p.id} to={`/${p.kind}?open=${p.id}`}>{p.challan_no} — {p.party} <small>{t('needsApproval')}</small></NavLink>) : <div className="none">{t('tbNoNotif')}</div>}
          </Drop>
          <Drop button={<span className="who"><i className="avatar">{(user.full_name || '?').trim().slice(0, 1).toUpperCase()}</i><span className="who-name">{user.full_name}</span></span>}>
            <div className="drop-name">{user.full_name}<small>{user.is_admin ? 'Admin' : user.username}</small></div>
            <button type="button" className="with-ic" onClick={() => window.print()}><Icon name="printer" size={16} /><span>{t('print')}</span></button>
            <button type="button" className="out with-ic" onClick={() => { setToken(null); setUser(null); }}><Icon name="logout" size={16} /><span>{t('signOut')}</span></button>
          </Drop>
        </header>
        <main className="content">
          {pathname !== '/' && (
            <div className="page-head">
              <div className="page-title">
                <h2>{title}</h2>
                <nav className="crumbs" aria-label="breadcrumb">
                  <NavLink to="/">{t('nav.home')}</NavLink><span>/</span>
                  {GROUPS.find(([, ms]) => ms.includes(pathname.slice(1))) && <><span>{t(`grp.${GROUPS.find(([, ms]) => ms.includes(pathname.slice(1)))[0]}`)}</span><span>/</span></>}
                  <strong>{title}</strong>
                </nav>
              </div>
              <div className="head-right"><div id="head-export" /><div id="head-actions" /></div>
            </div>
          )}
          <div className={pathname === '/' ? 'page-body home-body' : 'page-body'}>
            <Routes>
              <Route path="/" element={<Home user={user} />} />
              {visible.map((m) => {
                const Page = BUILT[m] || Placeholder;
                return <Route key={m} path={`/${m}`} element={<Page user={user} />} />;
              })}
              <Route path="*" element={<Placeholder />} />
            </Routes>
          </div>
        </main>
        {user.is_admin && <ThemeCustomizer dark={dark} setDark={setDark} />}
        <footer className="foot flex items-center justify-between gap-4 text-sm"><span>© {new Date().getFullYear()} {t('appName')}. {t('footRights')}</span></footer>
      </div>
    </div>
    </UserContext.Provider>
  );
}
