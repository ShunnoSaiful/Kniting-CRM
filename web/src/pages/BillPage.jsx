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

export function BillView({ id, onClose, autoPrint }) {
  const { t, money } = useI18n();
  const co = useCompany();
  const [printing, setPrinting] = useState(false);
  const [b] = useGet(`/api/bills/${id}`);
  const [autoDone, setAutoDone] = useState(false);
  useEffect(() => { if (autoPrint && b && !autoDone) { setAutoDone(true); print(); } }, [b]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return null;
  const sheet = {
    billNo: b.bill_no, remarks: b.remarks || '', date: ddmmyy(b.bill_date || b.doc_date), party: b.party_name_en, address: b.party_address || '', contact: b.receiver_contact ? `${b.receiver_contact}${b.received_by ? ` (${b.received_by})` : ''}` : (b.party_phone || ''), vehicle: b.vehicle_no || '',
    lines: b.lines.map((l) => ({ job: l.job_code, buyer: l.buyer, order: l.order_no, challanNo: (b.challan_no || b.external_challan_no || '').replace(/^CN-/, ''), challanDate: slash(b.doc_date), ft: l.fabric_type, qty: l.qty, rate: l.rate })),
  };
  function print() { setPrinting(true); setTimeout(() => { window.addEventListener('afterprint', () => { setPrinting(false); if (autoPrint) onClose(); }, { once: true }); printNow(); }, 150); }
  if (autoPrint) return printing ? createPortal(<div className="printable print-only"><BillSheet co={co} d={sheet} /></div>, document.body) : null;
  return (
    <Modal title={`${b.bill_no} — ${b.party_name_en}`} onClose={onClose} xwide onPrint={print}>
      {b.status === 'void' && <p className="warning">{t('billVoid')} {b.void_reason}</p>}
      <div className="paper"><BillSheet co={co} d={sheet} /></div>
      {printing && createPortal(<div className="printable print-only"><BillSheet co={co} d={sheet} /></div>, document.body)}
    </Modal>
  );
}


export default function BillPage({ user }) {
  return <BillTable side="receivable" user={user} />;
}
