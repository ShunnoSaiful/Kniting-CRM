import { PrintGate } from '../lib/perm.jsx';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import { BillSheet, useCompany } from '../components/Documents.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import BillTable from '../components/BillTable.jsx';
import { useGet } from '../hooks.js';

const kg = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const ddmmyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}`; };
const slash = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };

export function BillView({ id, onClose }) {
  const { t, money } = useI18n();
  const co = useCompany();
  const [printing, setPrinting] = useState(false);
  const [b] = useGet(`/api/bills/${id}`);
  if (!b) return null;
  const sheet = {
    billNo: b.bill_no, date: ddmmyy(b.doc_date), party: b.party_name_en, address: b.party_address || '', contact: b.receiver_contact ? `${b.receiver_contact}${b.received_by ? ` (${b.received_by})` : ''}` : (b.party_phone || ''), vehicle: b.vehicle_no || '',
    lines: b.lines.map((l) => ({ job: l.job_code, buyer: l.buyer, order: l.order_no, challanNo: (b.challan_no || b.external_challan_no || '').replace(/^CN-/, ''), challanDate: slash(b.doc_date), ft: l.fabric_type, qty: l.qty, rate: l.rate })),
  };
  function print() { setPrinting(true); setTimeout(() => { window.addEventListener('afterprint', () => setPrinting(false), { once: true }); printNow(); }, 150); }
  return (
    <Modal title={`${b.bill_no} — ${b.party_name_en}`} onClose={onClose} xwide>
      {b.status === 'void' && <p className="warning">{t('billVoid')} {b.void_reason}</p>}
      <table>
        <thead><tr><th>Job ID</th><th>{t('buyer')}</th><th>{t('order')}</th><th>F/T</th><th className="num">{t('qtyKg')}</th><th className="num">{t('rate')}</th><th className="num">{t('amount')}</th></tr></thead>
        <tbody>{b.lines.map((l) => <tr key={l.job_code}><td>{l.job_code}</td><td>{l.buyer}</td><td>{l.order_no}</td><td>{l.fabric_type}</td><td className="num">{kg(l.qty)}</td><td className="num">{money(l.rate)}</td><td className="num">{money(l.amount)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={6}>{t('total')}</td><td className="num"><strong>{money(b.total)}</strong></td></tr></tfoot>
      </table>
      <div className="form-actions"><PrintGate><button type="button" onClick={print}>{t('print')}</button></PrintGate></div>
      {printing && createPortal(<div className="printable print-only"><BillSheet co={co} d={sheet} /></div>, document.body)}
    </Modal>
  );
}


export default function BillPage({ user }) {
  return <BillTable side="receivable" user={user} />;
}
