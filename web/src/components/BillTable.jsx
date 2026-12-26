import { RowActions } from './DataTable.jsx';
import { PrintGate } from '../lib/perm.jsx';
import HeadTabs from './HeadTabs.jsx';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from './Modal.jsx';
import Field from './Field.jsx';
import { BillView } from '../pages/BillPage.jsx';
import { Inp, Sel } from './Inputs.jsx';
import ReportHead from './ReportHead.jsx';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const dmy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const errMsg = (err, t) => (err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
const METHOD = { cash: 'ldCash', account: 'ldAccount', cheque: 'ldCheque', lc: 'ldLc' };

// The Bill page (side = 'receivable') and the Sub-Contract Bill Report (side = 'payable') are the same data table:
// one row per bill line, payments shown in the same table, running Balance per party. A "Payment" button sits top right.
export default function BillTable({ side, user }) {
  const { t, money } = useI18n();
  const [q, setQ] = useState('');
  const [partyId, setPartyId] = useState('');
  const [parties, setParties] = useState([]);
  const [rows, setRows] = useState(null);
  const [dialog, setDialog] = useState(null);
  const module = side === 'receivable' ? 'bill' : 'sub_contract';
  const canPay = user.is_admin || (user.permissions[module]?.can_create && user.permissions[module]?.can_see_money);
  const load = useCallback(() => {
    const qs = new URLSearchParams({ ...(q && { q }), ...(partyId && { party_id: partyId }) }).toString();
    return api('GET', `/api/bill-table/${side}?${qs}`).then((r) => setRows(r.rows));
  }, [side, q, partyId]);
  useEffect(() => { const id = setTimeout(load, 200); return () => clearTimeout(id); }, [load]);
  useEffect(() => { api('GET', '/api/parties/options').then(setParties).catch(() => {}); }, []);
  const received = side === 'receivable';
  async function removePayment(r) {
    const reason = window.prompt(t('reason')); if (reason === null) return;
    await api('DELETE', `/api/payments/${r.payment_id}`, { reason }); load();
  }
  async function removeBill(r) {
    if (!window.confirm(t('billDeleteWarn'))) return;
    const reason = window.prompt(t('reason')); if (reason === null) return;
    const url = `/api/${received ? 'fabrics-delivery' : 'fabrics-received'}/${r.challan_id}`;
    try { await api('DELETE', url, { reason }); }
    catch (err) {
      if (!(err.status === 409 && err.body?.paid) || !window.confirm(`${t('paidTitle')}. ${t('paidBody')}`)) throw err;
      await api('DELETE', url, { reason, confirm: true });
    }
    load();
  }
  let lastParty = null;
  const partyName = parties.find((p) => String(p.id) === String(partyId))?.name_en || '';
  return (
    <section className="bill-print">
      <ReportHead title={t(received ? 'rpBill' : 'rpSubBill')} party={partyName} />
      <div className="toolbar">
        <Inp type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Sel value={partyId} onChange={(e) => setPartyId(e.target.value)} style={{ maxWidth: 240 }} aria-label={t('party')}>
          <option value="">{t('party')}: —</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name_en}</option>)}
        </Sel>
        <span style={{ flex: 1 }} />
        <PrintGate><button className="secondary" onClick={() => window.print()}>{t('print')}</button></PrintGate>
        <HeadTabs show={canPay} actions={[[t('ldPaymentBtn'), () => setDialog({ type: 'pay' })]]} />
      </div>
      <p className="muted">{t('ldAdvance')}</p>
      <div className="wide-scroll">
        <table className="stat-table">
          <thead><tr>
            <th>SL NO</th><th>{t('date')}</th><th>BILL NO</th><th>C. NO</th><th>Job ID</th><th>{t('buyer')}</th><th>{t('order')}</th><th>F/TYPE</th>
            <th className="num">{t('qtyKg')}</th><th className="num">{t('rate')}</th><th className="num">{t('amount')}</th>
            <th>MONEY R. NO</th><th>{t('ldMethod')}</th><th className="num">{received ? 'RECEIVED' : 'PAID'}</th><th className="num">TDS</th><th className="num">{received ? 'Total RECEIVED' : 'Total PAID'}</th><th className="num">BALANCE</th><th className="actions-h">{t('actions')}</th>
          </tr></thead>
          <tbody>
            {rows && rows.map((r) => {
              const header = r.party_id !== lastParty ? <tr key={`h${r.party_id}`} className="party-head"><td colSpan={18}>{firstName(r.party_name_en)}</td></tr> : null;
              lastParty = r.party_id;
              if (r.type === 'opening') return <>{header}<tr key={r.key} className="muted-row"><td colSpan={16}><em>{t('ldOpenRow')}</em></td><td className="num">{money(r.balance)}</td><td /></tr></>;
              return (
                <>{header}
                  <tr key={r.key}>
                    <td>{r.sl}</td><td>{dmy(r.date)}</td><td>{r.bill_no}</td><td>{r.c_no ? String(r.c_no).replace(/^CN-/, '') : ''}</td><td>{r.job_code}</td><td>{r.buyer}</td><td>{r.order_no}</td><td>{r.fabric_type}</td>
                    <td className="num">{r.type === 'bill' ? kg(r.qty) : ''}</td><td className="num">{r.type === 'bill' ? money(r.rate) : ''}</td><td className="num">{r.type === 'bill' ? money(r.amount) : ''}</td>
                    <td>{r.money_received_no}</td><td>{r.type === 'payment' ? t(METHOD[r.method]) : ''}</td><td className="num">{r.type === 'payment' ? money(r.received) : ''}</td><td className="num">{r.type === 'payment' && r.tds ? money(r.tds) : ''}</td><td className="num">{r.type === 'payment' ? money(r.total_received) : ''}</td>
                    <td className="num"><strong>{money(r.balance)}</strong></td>
                    <td className="actions">
                      <RowActions>
                        {r.type === 'bill' && <button className="link" onClick={() => setDialog({ type: 'view', id: r.bill_id })}>{t('view')}</button>}
                        {r.type === 'bill' && <PrintGate><button className="link" onClick={() => setDialog({ type: 'view', id: r.bill_id, print: true })}>{t('print')}</button></PrintGate>}
                        {r.type === 'bill' && user.is_admin && <button className="link danger" onClick={() => removeBill(r)}>{t('delete')}</button>}
                        {r.type === 'payment' && user.is_admin && <button className="link danger" onClick={() => removePayment(r)}>{t('delete')}</button>}
                      </RowActions>
                    </td>
                  </tr>
                </>
              );
            })}
            {rows && !rows.length && <tr><td colSpan={18} className="muted">{t('noRows')}</td></tr>}
          </tbody>
        </table>
      </div>
      {dialog?.type === 'pay' && <PaymentForm side={side} parties={parties} defaultParty={partyId} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'view' && <BillView id={dialog.id} autoPrint={dialog.print} onClose={() => setDialog(null)} />}
    </section>
  );
}

const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
function PaymentForm({ side, parties, defaultParty, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ paid_on: today(), party_id: defaultParty || '', money_received_no: '', method: 'cash', amount: '', tds: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    try { await api('POST', '/api/payments', { ...f, direction: side === 'receivable' ? 'received' : 'paid' }); onSaved(); }
    catch (err) { setError(errMsg(err, t)); }
  }
  return (
    <Modal title={t('ldPaymentBtn')} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="grid4">
          <Field label={t('date')} type="date" value={f.paid_on} onChange={set('paid_on')} required />
          <label style={{ gridColumn: 'span 2' }}>{t('party')}
            <Sel value={f.party_id} onChange={set('party_id')} required><option value="" />{parties.map((p) => <option key={p.id} value={p.id}>{p.name_en}</option>)}</Sel>
          </label>
          <Field label="Money Received No" value={f.money_received_no} onChange={set('money_received_no')} />
          <Field label={t('ldMethod')} as="select" value={f.method} onChange={set('method')}>{Object.entries(METHOD).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Field>
          <Field label={t('exAmount')} type="number" min="0.01" step="0.01" value={f.amount} onChange={set('amount')} required />
          <Field label="TDS" type="number" min="0" step="0.01" value={f.tds} onChange={set('tds')} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}
