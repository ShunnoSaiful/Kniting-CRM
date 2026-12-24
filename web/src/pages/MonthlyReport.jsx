import FitWidth from '../components/FitWidth.jsx';
import { PrintGate } from '../lib/perm.jsx';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Head, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { Inp } from '../components/Inputs.jsx';
import { useGet } from '../hooks.js';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const METHOD = { cash: 'ldCash', account: 'ldAccount', cheque: 'ldCheque', lc: 'ldLc' };

export default function MonthlyReport() {
  const { t } = useI18n();
  const co = useCompany();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [printing, setPrinting] = useState(false);
  const [d] = useGet(`/api/monthly-report?month=${month}`);
  function print() { setPrinting(true); setTimeout(() => { window.addEventListener('afterprint', () => setPrinting(false), { once: true }); printNow(); }, 150); }
  return (
    <section>
      <div className="toolbar">
        <Inp type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ maxWidth: 170 }} aria-label={t('exMonth')} />
        <span style={{ flex: 1 }} />
        <PrintGate><button onClick={print} disabled={!d}>{t('mrPrint')}</button></PrintGate>
      </div>
      {d && <MonthlySheet co={co} d={d} />}
      {printing && d && createPortal(<div className="printable print-only"><MonthlySheet co={co} d={d} /></div>, document.body)}
    </section>
  );
}

function MonthlySheet({ co, d }) {
  const { t, lang, money } = useI18n();
  const [y, m] = d.month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const name = (r) => (lang === 'bn' && r.name_bn) || r.name_en;
  const S = d.summary;
  return (
    <FitWidth><article className="doc doc-monthly">
      <Head co={co}><h2>{t('mrTitle')} ({String(1).padStart(2, '0')}-{last}) {d.month}</h2></Head>
      <div className="mr-cols">
        <div>
          <h3>{t('mrExpenses')}</h3>
          <table><thead><tr><th>SL</th><th>SECTOR</th><th className="num">{t('exAmount')}</th></tr></thead><tbody>
            {d.expenses.map((e, i) => <tr key={e.id}><td>{i + 1}</td><td>{name(e).toUpperCase()}</td><td className="num">{e.amount ? money(e.amount) : ''}</td></tr>)}
            <tr className="mr-total"><td /><td>{t('mrTotalExp')}</td><td className="num">{money(d.total_expenditure)}</td></tr>
          </tbody></table>
        </div>
        <div>
          <h3>{t('mrDebit')}</h3>
          <table><thead><tr><th>SL</th><th>{t('party')}</th><th className="num">{t('exAmount')}</th></tr></thead><tbody>
            {d.debit.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.name}</td><td className="num">{money(r.amount)}</td></tr>)}
            <tr className="mr-total"><td /><td>{t('exTotal')}</td><td className="num">{money(d.debit_total)}</td></tr>
          </tbody></table>
        </div>
      </div>
      <h3>{t('mrDelivery')}</h3>
      <table>
        <thead><tr><th>SL.NO</th><th>{t('party')}</th><th className="num">{t('mrKg')}</th><th className="num">{t('mrAvg')}</th><th className="num">{t('mrDelAmt')}</th><th className="num">{t('mrPayRecv')}</th><th className="num">{t('mrPrevDue')}</th><th className="num">{t('mrTotalDue')}</th></tr></thead>
        <tbody>
          {d.delivery.map((r, i) => <tr key={r.party_id}><td>{i + 1}</td><td>{name(r)}</td><td className="num">{kg(r.kg)}</td><td className="num">{money(r.avg_rate)}</td><td className="num">{money(r.amount)}</td><td className="num">{money(r.payment)}</td><td className="num">{money(r.previous_due)}</td><td className="num">{money(r.total_due)}</td></tr>)}
          <tr className="mr-total"><td /><td>{t('exTotal')}</td><td className="num">{kg(d.delivery_totals.kg)}</td><td className="num">{money(d.delivery_totals.avg_rate)}</td><td className="num">{money(d.delivery_totals.amount)}</td><td className="num">{money(d.delivery_totals.payment)}</td><td className="num">{money(d.delivery_totals.previous_due)}</td><td className="num">{money(d.delivery_totals.total_due)}</td></tr>
        </tbody>
      </table>
      <div className="mr-cols">
        <div>
          <h3>{t('mrPayments')}</h3>
          <table>
            <thead><tr><th>SL</th><th>{t('date')}</th><th>{t('ldMethod')}</th><th>{t('party')}</th><th className="num">{t('exAmount')}</th></tr></thead>
            <tbody>{d.payments.map((p, i) => <tr key={i}><td>{i + 1}</td><td>{p.date}</td><td>{t(METHOD[p.method])}</td><td>{p.party_name_en}</td><td className="num">{money(p.amount)}</td></tr>)}</tbody>
          </table>
        </div>
        <div>
          <h3>{t('mrYarn')}</h3>
          <table>
            <thead><tr><th>SL</th><th>{t('date')}</th><th>{t('party')}</th><th>{t('mrChNo')}</th><th className="num">{t('mrInput')}</th><th className="num">{t('mrTransport')}</th><th className="num">{t('mrConveyance')}</th></tr></thead>
            <tbody>
              {d.yarn.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.date}</td><td>{r.party_name_en}</td><td>{r.challan_no}</td><td className="num">{kg(r.kg)}</td><td className="num">{money(r.transport)}</td><td className="num">{money(r.conveyance)}</td></tr>)}
              <tr className="mr-total"><td colSpan={4}>{t('exTotal')}</td><td className="num">{kg(d.yarn_totals.kg)}</td><td className="num">{money(d.yarn_totals.transport)}</td><td className="num">{money(d.yarn_totals.conveyance)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <h3>{t('mrSummary')}</h3>
      <table className="mr-summary"><tbody>
        <tr><td>{t('mrTotalExp')}</td><td className="num">{money(S.total_expenditure)}</td><td>{t('mrTotalDelivery')}</td><td className="num">{money(S.total_delivery)}</td></tr>
        <tr><td>{t('mrProfit')}</td><td className="num"><strong>{money(S.profit_loss)}</strong></td><td>{t('mrCollection')}</td><td className="num">{money(S.total_collection)}</td></tr>
        <tr><td>{t('mrLoan')}</td><td className="num">{money(S.loan_from_md)}</td><td>{t('mrPrevAccount')}</td><td className="num">{money(S.previous_account)}</td></tr>
      </tbody></table>
    </article></FitWidth>
  );
}
