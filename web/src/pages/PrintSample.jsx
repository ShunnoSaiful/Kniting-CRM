import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { printNow } from '../components/PrintSheet.jsx';
import { BillSheet, ChallanSheet, VoucherSheet, useCompany } from '../components/Documents.jsx';
import { Inp } from '../components/Inputs.jsx';

// Samples built from the client's own Delivery Challan + Gate Pass, Bill and Debit Voucher, filled with the figures on
// those sheets. Used to check the layout before the real screens exist.
const party = { party: 'Best Index Ltd', address: 'Kashimpur, Gazipur', contact: '01826796957 (Imran)', vehicle: 'By Hand' };
const challan = {
  ...party, challanNo: 'CN-2601001', gatePassNo: 'GP-2601001', date: '05.10.23',
  lines: [
    { job: 'A001', description: ['34/S GM(10%) Enayetpur-2145+34/S PC 65/35 NRG-2654+10/S PC 65/35 saiham-483'], buyer: 'Best Index', order: 'SS', color: 'Grey Melange', ft: 'Se Terry', mDia: '36*10', fDia: "63' op", fGsm: ['250'], sl: ['51', '42', '24'], roll: '1 Roll', rollCount: 1, qty: 8 },
    { job: 'A003', description: ['150D Poly+75DPoly+ 28/S Cotton Hazrat-2844'], buyer: 'G.N.R-01', order: '41/DRL/DA/2023', color: 'Blue', ft: 'Interlock PK', mDia: '40*18', fDia: '70" op', fGsm: ['300'], sl: ['2.85', '2.70', '3.00'], roll: '13 Roll', rollCount: 13, qty: 307 },
  ],
};
const bill = {
  ...party, billNo: 'BN-2601001', date: '05.10.23',
  lines: [
    { job: 'A001', buyer: 'DBL-1', order: 'SS', challanNo: '2601001', challanDate: '05/10/23', ft: 'Se Terry', qty: 8, rate: 20 },
    { job: 'A003', buyer: 'DBL-1', order: '41/DRL/DA/2023', challanNo: '2601001', challanDate: '05/10/23', ft: 'Interlock PK', qty: 307, rate: 40 },
  ],
};
const blankVoucher = { voucherNo: '001', date: '', account: '', receivedFrom: '', lines: [] };

export default function PrintSample({ user }) {
  const { t } = useI18n();
  const co = useCompany();
  const [which, setWhich] = useState('challan');
  const [approved, setApproved] = useState(false);
  const isChallan = ['challan', 'yarn_return', 'yarn_delivery'].includes(which);
  // The sample can show an approval only for the signed-in user, if they are an authorizer with a signature.
  const canPretend = user.is_authorizer && user.has_signature;
  const approval = isChallan && approved && canPretend ? { userId: user.id, name: user.full_name } : null;
  const blocked = isChallan && !approval; // a challan prints only after an authorizer has approved it
  return (
    <section>
      <div className="toolbar no-print">
        {[['challan', 'Fabrics Delivery challan'], ['yarn_return', 'Yarn Return challan'], ['yarn_delivery', 'Yarn Delivery challan'], ['bill', 'Bill'], ['voucher', 'Debit Voucher']].map(([k, label]) => (
          <button key={k} className={which === k ? '' : 'secondary'} onClick={() => setWhich(k)}>{label}</button>
        ))}
        <button onClick={printNow} disabled={blocked}>{t('print')}</button>
        {isChallan && (
          <label className="inline"><Inp type="checkbox" checked={approved} disabled={!canPretend} onChange={(e) => setApproved(e.target.checked)} />
            {canPretend ? t('approvedBy') + ': ' + user.full_name : 'To preview an approval: tick "Authorizer" for yourself in Users and upload a signature'}</label>
        )}
        {blocked && <span className="muted">{t('awaitingApproval')}</span>}
      </div>
      <div className={blocked ? "no-print" : "printable"}>
        {isChallan && <ChallanSheet co={co} d={challan} kind={which === 'challan' ? 'fabrics_delivery' : which} approval={approval} />}
        {which === 'bill' && <BillSheet co={co} d={bill} />}
        {which === 'voucher' && <VoucherSheet co={co} d={blankVoucher} />}
      </div>
    </section>
  );
}
