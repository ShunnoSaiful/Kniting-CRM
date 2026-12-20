import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import Field from '../components/Field.jsx';
import DataTable from '../components/DataTable.jsx';
import PartyPicker from '../components/PartyPicker.jsx';
import Icon from '../components/Icon.jsx';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const can = (user, m, a) => user.is_admin || user.permissions[m]?.[a];
const errMsg = (err, t) => (err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));

function Tabs({ tab, setTab, items }) {
  return (
    <div className="page-tabs" role="tablist">
      {items.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
    </div>
  );
}

// ---------------- Bank Accounts ----------------
export function BankPage({ user }) {
  const { t, money } = useI18n();
  const [tab, setTab] = useState('accounts');
  const [data, setData] = useState({ accounts: [], totals: { balance: 0, deposit: 0, withdraw: 0 } });
  const [txns, setTxns] = useState([]);
  const [dialog, setDialog] = useState(null); // { type: 'bank'|'txn'|'edit_txn', row? }
  const [q, setQ] = useState('');
  const canCreate = can(user, 'bank', 'can_create');
  const load = useCallback(() => Promise.all([api('GET', '/api/banks'), api('GET', '/api/bank-txns')]).then(([b, x]) => { setData(b); setTxns(x); }), []);
  useEffect(() => { load(); }, [load]);
  const match = (r) => !q || Object.values(r).some((v) => v != null && String(v).toLowerCase().includes(q.toLowerCase()));
  async function remove(kind, r) {
    const reason = window.prompt(t('reason'));
    if (reason === null) return;
    try { await api('DELETE', `/api/${kind}/${r.id}`, { reason }); load(); } catch (e) { window.alert(errMsg(e, t)); }
  }
  const cards = [['bkBalance', data.totals.balance, 'bill', '#ffe8f1', '#db2777'], ['bkDeposit', data.totals.deposit, 'yarn_received', '#fff3d6', '#d97706'], ['bkWithdraw', data.totals.withdraw, 'yarn_delivery', '#e0f7ec', '#16a34a']];
  return (
    <section>
      <div className="kpis kpis3">
        {cards.map(([k, v, ic, bg, fg]) => (
          <div key={k} className="kpi"><span className="kpi-txt"><span className="kpi-label">{t(k)}</span><strong>৳ {money(v)}</strong></span><span className="kpi-ic" style={{ background: bg, color: fg }}><Icon name={ic} size={26} /></span></div>
        ))}
      </div>
      <div className="head-row">
        <Tabs tab={tab} setTab={setTab} items={[['accounts', t('bkAccounts')], ['txns', t('bkTxns')]]} />
        <div className="toolbar">
          <input type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
          {canCreate && <button type="button" onClick={() => setDialog({ type: 'bank' })}>+ {t('bkAddBank')}</button>}
          {canCreate && <button type="button" onClick={() => setDialog({ type: 'txn' })}>{t('bkDepWd')}</button>}
        </div>
      </div>
      {tab === 'accounts' ? (
        <DataTable rows={data.accounts.filter(match)} columns={[
          { key: 'holder_name', label: t('bkHolder') }, { key: 'bank_name', label: t('bkBank') }, { key: 'account_no', label: t('bkAccNo') }, { key: 'branch', label: t('bkBranch') }, { key: 'routing_no', label: t('bkRouting') },
          { key: 'deposit', label: t('bkDeposit'), num: true, render: (r) => money(r.deposit) }, { key: 'withdraw', label: t('bkWithdraw'), num: true, render: (r) => money(r.withdraw) },
          { key: 'balance', label: t('bkBalance'), num: true, render: (r) => <strong>{money(r.balance)}</strong> },
        ]} rowActions={user.is_admin ? (r) => (<><button className="link" onClick={() => setDialog({ type: 'bank', row: r })}>{t('edit')}</button><button className="link danger" onClick={() => remove('banks', r)}>{t('delete')}</button></>) : undefined} />
      ) : (
        <DataTable rows={txns.filter(match)} columns={[
          { key: 'txn_date', label: t('date') }, { key: 'holder_name', label: t('bkHolder') }, { key: 'bank_name', label: t('bkBank') }, { key: 'account_no', label: t('bkAccNo') },
          { key: 'kind', label: t('bkType'), render: (r) => <span className={`badge ${r.kind === 'deposit' ? 'ok' : 'warn'}`}>{r.kind === 'deposit' ? t('bkDeposit') : t('bkWithdraw')}</span> },
          { key: 'amount', label: t('amount'), num: true, render: (r) => money(r.amount) }, { key: 'note', label: t('note') },
        ]} rowActions={user.is_admin ? (r) => (<><button className="link" onClick={() => setDialog({ type: 'txn', row: r })}>{t('edit')}</button><button className="link danger" onClick={() => remove('bank-txns', r)}>{t('delete')}</button></>) : undefined} />
      )}
      {dialog?.type === 'bank' && <BankDialog row={dialog.row} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'txn' && <TxnDialog row={dialog.row} accounts={data.accounts} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
    </section>
  );
}

function BankDialog({ row, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ holder_name: row?.holder_name || '', bank_name: row?.bank_name || '', account_no: row?.account_no || '', branch: row?.branch || '', routing_no: row?.routing_no || '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault(); setErr('');
    try { await api(row ? 'PUT' : 'POST', row ? `/api/banks/${row.id}` : '/api/banks', f); onSaved(); } catch (x) { setErr(errMsg(x, t)); }
  }
  return (
    <Modal title={row ? t('edit') : t('bkAddBank')} onClose={onClose}>
      <form onSubmit={save}>
        <Field label={t('bkHolder')} value={f.holder_name} onChange={set('holder_name')} required />
        <Field label={t('bkBank')} value={f.bank_name} onChange={set('bank_name')} required />
        <Field label={t('bkAccNo')} value={f.account_no} onChange={set('account_no')} required />
        <Field label={t('bkBranch')} value={f.branch} onChange={set('branch')} />
        <Field label={t('bkRouting')} value={f.routing_no} onChange={set('routing_no')} />
        {err && <p className="error" role="alert">{err}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function TxnDialog({ row, accounts, onClose, onSaved }) {
  const { t, money } = useI18n();
  const [f, setF] = useState({ account_id: row?.account_id || accounts[0]?.id || '', kind: row?.kind || 'deposit', amount: row?.amount || '', txn_date: row?.txn_date || today(), note: row?.note || '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const acc = accounts.find((a) => String(a.id) === String(f.account_id));
  async function save(e) {
    e.preventDefault(); setErr('');
    try { await api(row ? 'PUT' : 'POST', row ? `/api/bank-txns/${row.id}` : '/api/bank-txns', { ...f, account_id: Number(f.account_id) }); onSaved(); } catch (x) { setErr(errMsg(x, t)); }
  }
  return (
    <Modal title={row ? t('edit') : t('bkDepWd')} onClose={onClose}>
      <form onSubmit={save}>
        <Field as="select" label={t('bkAccount')} value={f.account_id} onChange={set('account_id')} disabled={!!row} required>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.bank_name} — {a.holder_name} ({a.account_no})</option>)}
        </Field>
        {acc && <p className="muted">{t('bkBalance')}: ৳ {money(acc.balance)}</p>}
        <Field as="select" label={t('bkType')} value={f.kind} onChange={set('kind')}><option value="deposit">{t('bkDeposit')}</option><option value="withdraw">{t('bkWithdraw')}</option></Field>
        <Field label={t('amount')} type="number" min="0.01" step="0.01" value={f.amount} onChange={set('amount')} required />
        <Field label={t('date')} type="date" value={f.txn_date} onChange={set('txn_date')} required />
        <Field label={t('note')} value={f.note} onChange={set('note')} />
        {err && <p className="error" role="alert">{err}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

// ---------------- Credit Voucher ----------------
export function CreditPage({ user }) {
  const { t, money } = useI18n();
  const [tab, setTab] = useState('list');
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const load = useCallback(() => api('GET', '/api/credit-vouchers').then(setRows), []);
  useEffect(() => { load(); }, [load]);
  const canCreate = can(user, 'bill', 'can_create');
  const shown = rows.filter((r) => !q || [r.voucher_no, r.party_name_en, r.party_name_bn, r.method, r.note, r.paid_on].some((v) => v && String(v).toLowerCase().includes(q.toLowerCase())));
  async function remove(r) {
    const reason = window.prompt(t('reason'));
    if (reason === null) return;
    await api('DELETE', `/api/payments/${r.id}`, { reason }); load();
  }
  return (
    <section>
      <Tabs tab={tab} setTab={setTab} items={[['list', t('crList')], ...(canCreate ? [['create', t('crCreate')]] : [])]} />
      {tab === 'list' ? (
        <>
          <div className="toolbar"><input type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <DataTable rows={shown} columns={[
            { key: 'voucher_no', label: t('crNo') }, { key: 'paid_on', label: t('date') }, { key: 'party', label: t('party'), render: (r) => r.party_name_en },
            { key: 'method', label: t('crMethod'), render: (r) => <span className="badge ok">{t(`pm_${r.method}`)}</span> },
            { key: 'amount', label: t('amount'), num: true, render: (r) => <span className="plus">+৳{money(r.amount)}</span> }, { key: 'note', label: t('note') },
          ]} rowActions={user.is_admin ? (r) => <button className="link danger" onClick={() => remove(r)}>{t('delete')}</button> : undefined} />
        </>
      ) : <CreditForm onSaved={() => { setTab('list'); load(); }} />}
    </section>
  );
}

function CreditForm({ onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ party_id: null, paid_on: today(), method: 'cash', amount: '', money_received_no: '', note: '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault(); setErr('');
    if (!f.party_id) return setErr(t('crPickParty'));
    try { await api('POST', '/api/credit-vouchers', f); onSaved(); } catch (x) { setErr(errMsg(x, t)); }
  }
  return (
    <form onSubmit={save} className="credit-form">
      <div className="grid3">
        <PartyPicker label={t('party')} value={f.party_id} onChange={(id) => setF({ ...f, party_id: id })} />
        <Field label={t('date')} type="date" value={f.paid_on} onChange={set('paid_on')} required />
        <Field as="select" label={t('crMethod')} value={f.method} onChange={set('method')}>{['cash', 'account', 'cheque', 'lc'].map((m) => <option key={m} value={m}>{t(`pm_${m}`)}</option>)}</Field>
        <Field label={t('amount')} type="number" min="0.01" step="0.01" value={f.amount} onChange={set('amount')} required />
        <Field label={`${t('crNo')} (${t('crAuto')})`} value={f.money_received_no} onChange={set('money_received_no')} />
        <Field label={t('note')} value={f.note} onChange={set('note')} />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="form-actions"><button type="submit">{t('save')}</button></div>
    </form>
  );
}

// ---------------- Roles & Permissions ----------------
const ROLE_MODULES = ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'bill', 'stat', 'sub_contract', 'production', 'store', 'expense', 'debit_balance', 'salary', 'monthly_report', 'party', 'doc', 'bank'];
export function RolesPage() {
  const { t } = useI18n();
  const [roles, setRoles] = useState([]);
  const [edit, setEdit] = useState(null); // role object or {} for new
  const load = useCallback(() => api('GET', '/api/roles').then(setRoles), []);
  useEffect(() => { load(); }, [load]);
  async function remove(r) {
    const reason = window.prompt(t('reason'));
    if (reason === null) return;
    await api('DELETE', `/api/roles/${r.id}`, { reason }); load();
  }
  if (edit) return <RoleEditor role={edit} onDone={(saved) => { setEdit(null); if (saved) load(); }} />;
  return (
    <section>
      <div className="role-cards">
        <div className="role-card add"><p className="muted">{t('rlAddHint')}</p><button type="button" onClick={() => setEdit({ name: '', permissions: [] })}>+ {t('rlAdd')}</button></div>
        {roles.map((r) => (
          <div key={r.id} className="role-card">
            <small className="muted">{r.permissions.length} {t('rlModules')}</small>
            <h3>{r.name}</h3>
            <div><button type="button" className="link" onClick={() => setEdit(r)}>{t('rlEdit')}</button><button type="button" className="link danger" onClick={() => remove(r)}>{t('delete')}</button></div>
          </div>
        ))}
      </div>
    </section>
  );
}

function RoleEditor({ role, onDone }) {
  const { t } = useI18n();
  const [name, setName] = useState(role.name);
  const [perms, setPerms] = useState(Object.fromEntries(role.permissions.map((p) => [p.module, p])));
  const [err, setErr] = useState('');
  const KEYS = [['can_view', 'canView'], ['can_create', 'canCreate'], ['can_see_money', 'canMoney']];
  const tick = (m, k) => setPerms({ ...perms, [m]: { module: m, can_view: false, can_create: false, can_see_money: false, ...perms[m], [k]: !perms[m]?.[k] } });
  const selectAll = (on) => setPerms(on ? Object.fromEntries(ROLE_MODULES.map((m) => [m, { module: m, can_view: true, can_create: true, can_see_money: true }])) : {});
  async function save() {
    setErr('');
    try { await api(role.id ? 'PUT' : 'POST', role.id ? `/api/roles/${role.id}` : '/api/roles', { name, permissions: Object.values(perms) }); onDone(true); } catch (x) { setErr(errMsg(x, t)); }
  }
  return (
    <section>
      <Field label={t('rlName')} value={name} onChange={(e) => setName(e.target.value)} required />
      <h3>{t('rlPerms')}</h3>
      <table className="perm">
        <thead><tr><th><label className="chk"><input type="checkbox" onChange={(e) => selectAll(e.target.checked)} /> {t('rlSelectAll')}</label></th>{KEYS.map(([k, l]) => <th key={k}>{t(l)}</th>)}</tr></thead>
        <tbody>
          {ROLE_MODULES.map((m) => (
            <tr key={m}><td>{t(`nav.${m}`)}</td>{KEYS.map(([k]) => <td key={k}><input type="checkbox" checked={!!perms[m]?.[k]} onChange={() => tick(m, k)} aria-label={`${t(`nav.${m}`)} ${k}`} /></td>)}</tr>
          ))}
        </tbody>
      </table>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="form-actions"><button type="button" className="secondary" onClick={() => onDone(false)}>{t('cancel')}</button><button type="button" onClick={save} disabled={!name.trim()}>{t('save')}</button></div>
    </section>
  );
}
