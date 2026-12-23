import { PrintGate } from '../lib/perm.jsx';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { Inp } from '../components/Inputs.jsx';
import ReportHead from '../components/ReportHead.jsx';

const kg = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }));
const ddmmyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}`; };

// Yarn & Fabrics Stat: every Yarn Received line, Yarn Return and Fabrics Delivery by Job, in the client's column order.
// Filters: Job ID, Party, Buyer, Order, Program. Actions: Print Report and Data Export (CSV that opens in Excel).
const COLS = [
  ['Date', (r) => ddmmyy(r.date)], ['Job Id', (r) => r.job_code], ['Party', (r) => String(r.party_name_en || '').trim().split(/\s+/)[0]], ['CH/NO.', (r) => r.ch_no], ['BUYER', (r) => r.buyer], ['ORDER/NO', (r) => r.order_no],
  ['COUNT/BRAND', (r) => r.count_brand], ['LOT', (r) => r.lot], ['F/TYPE', (r) => r.fabric_type], ['MC/DIA', (r) => r.m_dia], ['F/DIA', (r) => r.f_dia], ['GSM', (r) => r.gsm],
  ['SL', (r) => r.sl], ['Color', (r) => r.color], ['BAG/ROLL', (r) => r.bag_roll],
  ['Y/RECVD', (r) => kg(r.recvd), true], ['TOTAL R', (r) => kg(r.total_r), true], ['RETURN', (r) => kg(r.ret), true], ['DELIVERY', (r) => kg(r.delivery), true],
  ['Total DELIVERY', (r) => kg(r.total_delivery), true], ['BALANCE', (r) => kg(r.balance), true], ['Extra', (r) => kg(r.extra), true], ['Stock', (r) => kg(r.stock), true],
];

function exportCsv(rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [COLS.map((c) => esc(c[0])).join(','), ...rows.map((r) => COLS.map((c) => esc(c[1](r))).join(','))];
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'yarn-fabrics-stat.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function Stat() {
  const { t } = useI18n();
  const [f, setF] = useState({ job: '', party: '', buyer: '', order: '', program: '' });
  const [rows, setRows] = useState(null);
  useEffect(() => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const id = setTimeout(() => api('GET', `/api/stat?${qs}`).then((r) => setRows(r.rows)), 250);
    return () => clearTimeout(id);
  }, [f]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // One party in the list (or typed in the Party filter) names the report.
  const names = [...new Set((rows || []).map((r) => String(r.party_name_en || '').trim()).filter(Boolean))];
  const partyName = names.length === 1 ? names[0] : '';
  return (
    <section>
      <ReportHead title={t('rpYarn')} party={partyName} />
      <div className="toolbar">
        {[['job', 'stJobF'], ['party', 'stPartyF'], ['buyer', 'stBuyerF'], ['order', 'stOrderF'], ['program', 'stProgramF']].map(([k, l]) => (
          <Inp key={k} value={f[k]} onChange={set(k)} placeholder={t(l)} aria-label={t(l)} style={{ maxWidth: 150 }} />
        ))}
        <span style={{ flex: 1 }} />
        <button className="secondary" onClick={() => rows && exportCsv(rows)} disabled={!rows?.length}>{t('stExport')}</button>
        <PrintGate><button onClick={() => window.print()}>{t('stPrintReport')}</button></PrintGate>
      </div>
      <div className="wide-scroll">
        <table className="stat-table">
          <thead><tr>{COLS.map(([h, , num]) => <th key={h} className={[num && 'num', h === 'Party' && 'col-party'].filter(Boolean).join(' ') || undefined}>{h}</th>)}</tr></thead>
          <tbody>
            {rows && rows.map((r, i) => (
              <tr key={i} className={r.extra !== undefined ? 'job-end' : ''}>{COLS.map(([h, get, num]) => <td key={h} className={[num && 'num', h === 'Party' && 'col-party'].filter(Boolean).join(' ') || undefined}>{h === 'BALANCE' ? <strong>{get(r)}</strong> : get(r)}</td>)}</tr>
            ))}
            {rows && !rows.length && <tr><td colSpan={COLS.length} className="muted">{t('noRows')}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
