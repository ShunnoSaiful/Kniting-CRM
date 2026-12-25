import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import SignatureImage from './SignatureImage.jsx';
import { amountInWords } from '../lib/words.js';
import { useGet } from '../hooks.js';

// Print layouts that follow the client's own Delivery Challan + Gate Pass, Bill and Debit Voucher.
// Each fills one A4 page. Numbers print as English digits; amounts use Bangladeshi grouping.

export function useCompany() {
  const [co] = useGet('/api/company');
  return co ?? {};
}

export function Head({ co, children, centreAddress = true, bank = false }) {
  const { lang } = useI18n();
  const bn = lang === 'bn';
  const name = (bn && co.company_name_bn) || co.company_name || 'Company Name';
  const address = (bn && co.company_address_bn) || co.company_address;
  const bankLine = [co.company_bank_name, co.company_bank_branch, co.company_bank_account && `A/C ${co.company_bank_account}`].filter(Boolean).join(', ');
  return (
    <header className="doc-head">
      {co.company_logo && <img className="doc-logo" src={co.company_logo} alt="" />}
      <h1>{name}</h1>
      {centreAddress && (
        <>
          {co.company_tagline && <p className="doc-tagline">{co.company_tagline}</p>}
          <p>{[address, co.company_phone, co.company_email].filter(Boolean).join(' · ')}</p>
          {bank && bankLine && <p>{bankLine}</p>}
        </>
      )}
      {children}
    </header>
  );
}

const Box = ({ children }) => <div className="doc-box"><span>{children}</span></div>;
// An entry in `labels` is a text, or { label, approval: { userId, name } } for the Authorised By box: the approver's
// signature picture and name then print on top of the line.
const Sign = ({ labels }) => (
  <footer className="doc-sign">{labels.map((l) => {
    const text = typeof l === 'string' ? l : l.label;
    const ap = typeof l === 'string' ? null : l.approval;
    return (
      <div key={text} className={/authori[sz]ed|অনুমোদনকারী/i.test(text) ? 'is-auth' : undefined}>
        {ap && <div className="doc-approval">{ap.mode !== 'offline' && <SignatureImage userId={ap.userId} className="doc-sig-img" />}{ap.mode !== 'offline' && <div>{ap.name}</div>}</div>}
        <span />{text}
      </div>
    );
  })}</footer>
);
// Blank rows up to a minimum, like the client's forms, so a short challan still looks like the paper one.
const pad = (rows, n) => [...rows, ...Array.from({ length: Math.max(0, n - rows.length) }, (_, i) => ({ blank: true, key: 'b' + i }))];

// The first line of the Description (and of the Gate Pass) depends on which challan it is.
export const CHALLAN_HEADLINE = {
  fabrics_delivery: 'Grey Fabrics Delivery',
  yarn_return: 'Yarn Return Delivery',
  yarn_delivery: 'Yarn Delivery For knitting & Returnable',
};

// kind: 'fabrics_delivery' | 'yarn_return' | 'yarn_delivery'
// d: { challanNo, gatePassNo, date, party, address, contact, vehicle, lines: [{job, description[], buyer, order, color, ft,
//      mDia, fDia, fGsm: [], sl: [], roll, qty, remark}] }
export function ChallanSheet({ co, d, kind = 'fabrics_delivery', approval = null }) {
  const headline = CHALLAN_HEADLINE[kind];
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const bn = lang === 'bn';
  const name = (bn && co.company_name_bn) || co.company_name || 'Company Name';
  const address = (bn && co.company_address_bn) || co.company_address;
  const totalRoll = d.lines.reduce((s, l) => s + (Number(l.rollCount) || 0), 0);
  const rollText = totalRoll ? `${totalRoll} ${L('Roll', 'রোল')}` : ''; // yarn challans have bags, not rolls
  const totalQty = d.lines.reduce((s, l) => s + Number(l.qty), 0);
  const signs = [L('Received By', 'গ্রহণকারী'), L('Store Manager (Knitting & Dyeing)', 'স্টোর ম্যানেজার (নিটিং ও ডাইং)'), L('Security In-charge', 'নিরাপত্তা ইনচার্জ'), { label: L('Authorized By', 'অনুমোদনকারী'), approval }];
  // One printed form: logo and company on the left, a blue ribbon with the title on the right, dotted fill-in lines, a blue table.
  const top = (title, noLabel, no, fields) => (
    <>
      <header className="ch-head">
        <div className="ch-brand">
          {co.company_logo && <img className="ch-logo" src={co.company_logo} alt="" />}
          <div className="ch-name">
            <h1>{name}</h1>
            {co.company_tagline && <div className="ch-tag">{co.company_tagline}</div>}
            <div className="ch-contact">{[co.company_phone, co.company_email].filter(Boolean).join('   ')}</div>
            <div className="ch-contact">{address}</div>
          </div>
        </div>
        <div className="ch-ribbon"><span>{title}</span></div>
      </header>
      <div className="ch-no-date">
        <div className="ch-no"><span>{noLabel}</span><b>{no}</b></div>
        <div className="ch-date">{L('Date', 'তারিখ')} : <i>{d.date}</i></div>
      </div>
      <div className="ch-fields">
        {fields.map(([label, value], i) => <div className="ch-f" key={i}><span>{label}</span><i>{value}</i></div>)}
      </div>
    </>
  );
  return (
    <article className="doc doc-challan">
      <section className="doc-half">
        {top(L('DELIVERY CHALLAN', 'ডেলিভারি চালান'), L('Challan No', 'চালান নং'), d.challanNo, [
          [L('Name of the Party', 'পার্টির নাম'), d.party], [L('Bill No', 'বিল নং'), d.billNo || ''],
          [L('Address', 'ঠিকানা'), d.address], [L('Truck No.', 'ট্রাক নং'), d.vehicle],
          [L('Receiver Name', 'গ্রহণকারীর নাম'), d.receivedBy || ''], [L('Contact No.', 'যোগাযোগ নং'), d.contact],
        ])}
        <table className="ch-table">
          <thead><tr>
            <th className="w-desc">{L('DESCRIPTION OF GOODS', 'পণ্যের বিবরণ')}</th><th className="w-buy">{L('BUYER/ORDER NO', 'বায়ার/অর্ডার নং')}</th>
            <th>{L('M/C DIA', 'এম/সি ডিয়া')}</th><th>{L('FINISH DIA', 'ফিনিশ ডিয়া')}</th><th>{L('SL G.S.M', 'এসএল জিএসএম')}</th><th className="w-col">{L('COLOUR', 'রং')}</th>
            <th>{L('FABRICS TYPE', 'কাপড়ের ধরন')}</th><th>{L('ROLL BAG', 'রোল/ব্যাগ')}</th><th>{L("WEIGHT KG'S", 'ওজন কেজি')}</th>
          </tr></thead>
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={l.job} className="ch-line">
                <td>{i === 0 && <div className="ch-head-line">{headline}</div>}{l.description.map((x, k) => <div key={k}>{x}</div>)}{l.remark && <div className="ch-remark">{l.remark}</div>}</td>
                <td><div>{l.buyer}</div><div>{l.order}</div><div className="ch-job">{l.job}</div></td>
                <td>{l.mDia}</td><td>{l.fDia}</td>
                <td>{(l.sl || []).map((x, k) => <div key={k}>{x}</div>)}{(l.fGsm || []).map((x, k) => <div key={'g' + k}>{x}</div>)}</td>
                <td>{l.color}</td><td>{l.ft}</td><td>{l.roll}</td><td>{l.qty} Kg</td>
              </tr>
            ))}
            <tr className="ch-fill"><td /><td /><td /><td /><td /><td /><td /><td /><td /></tr>
          </tbody>
          <tfoot><tr><td colSpan={6} className="ch-nob" /><td className="ch-total">{L('TOTAL', 'মোট')}</td><td>{rollText}</td><td>{totalQty} KG</td></tr></tfoot>
        </table>
        <Sign labels={signs} />
      </section>
      <div className="doc-cut" />
      <section className="doc-half">
        {top(L('GATE PASS', 'গেট পাস'), L('Gate Pass No', 'গেট পাস নং'), d.gatePassNo, [
          [L('Name of the Party', 'পার্টির নাম'), d.party], [L('Truck No.', 'ট্রাক নং'), d.vehicle], [L('Address', 'ঠিকানা'), d.address], [L('Challan No', 'চালান নং'), d.challanNo],
        ])}
        <table className="ch-table ch-gp">
          <thead><tr><th className="w-sl">{L('SL NO', 'ক্র.')}</th><th className="w-desc">{L('DESCRIPTION OF GOODS', 'পণ্যের বিবরণ')}</th><th>{L('QTY./ROLLS', 'পরিমাণ/রোল')}</th><th>{L('TOTAL QTY.', 'মোট পরিমাণ')}</th><th>{L('REMARKS', 'মন্তব্য')}</th></tr></thead>
          <tbody>
            <tr className="ch-line"><td>1</td><td>{headline}</td><td>{rollText}</td><td>{totalQty} KG</td><td /></tr>
            <tr className="ch-fill"><td /><td /><td /><td /><td /></tr>
          </tbody>
        </table>
        <Sign labels={signs} />
      </section>
    </article>
  );
}

// d: { billNo, date, party, address, contact, vehicle, lines: [{job, buyer, order, challanNo, challanDate, ft, qty, rate}] }
export function BillSheet({ co, d }) {
  const { lang, money } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const bn = lang === 'bn';
  const name = (bn && co.company_name_bn) || co.company_name || 'Company Name';
  const address = (bn && co.company_address_bn) || co.company_address;
  const amount = (l) => Math.round(Number(l.qty) * Number(l.rate) * 100) / 100;
  const total = d.lines.reduce((s, l) => s + amount(l), 0);
  const qty = d.lines.reduce((s, l) => s + Number(l.qty), 0);
  // Styled like the delivery challan: ribbon title, blue table header, vertical lines only. Only the lines that have values are printed.
  return (
    <article className="doc doc-challan doc-bill">
      <section className="ch-one">
        <header className="ch-head">
          <div className="ch-brand">
            {co.company_logo && <img className="ch-logo" src={co.company_logo} alt="" />}
            <div className="ch-name">
              <h1>{name}</h1>
              {co.company_tagline && <div className="ch-tag">{co.company_tagline}</div>}
              <div className="ch-contact">{[co.company_phone, co.company_email].filter(Boolean).join('   ')}</div>
              <div className="ch-contact">{address}</div>
            </div>
          </div>
          <div className="ch-ribbon"><span>{L('BILL', 'বিল')}</span></div>
        </header>
        <div className="ch-no-date">
          <div className="ch-no"><span>{L('Bill No', 'বিল নং')}</span><b>{d.billNo}</b></div>
          <div className="ch-date">{L('Date', 'তারিখ')} : <i>{d.date}</i></div>
        </div>
        <div className="ch-fields">
          {[[L('Name of the Party', 'পার্টির নাম'), d.party], [L('Truck No.', 'ট্রাক নং'), d.vehicle], [L('Address', 'ঠিকানা'), d.address], [L('Contact No.', 'যোগাযোগ নং'), d.contact]].map(([label, value], i) => (
            <div className="ch-f" key={i}><span>{label}</span><i>{value}</i></div>
          ))}
          <div className="ch-f ch-wide"><span>{L('Remarks', 'মন্তব্য')}</span><i>{d.remarks || ''}</i></div>
        </div>
        <table className="ch-table bill-t">
          <thead><tr>
            <th className="w-sl">{L('SL NO', 'ক্র.')}</th><th>{L('ORDER NO', 'অর্ডার নং')}</th><th className="w-name">{L('BUYER NAME', 'বায়ারের নাম')}</th><th>{L('CHALLAN NO', 'চালান নং')}</th>
            <th>{L('DATE', 'তারিখ')}</th><th>{L('FABRICS TYPE', 'কাপড়ের ধরন')}</th><th>{L('QUALITY IN KG', 'পরিমাণ কেজি')}</th><th>{L('RATE BDT/KG', 'রেট টাকা/কেজি')}</th><th>{L('AMOUNT BDT', 'টাকা')}</th>
          </tr></thead>
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={l.job} className="ch-line">
                <td>{String(i + 1).padStart(2, '0')}</td><td>{l.order}<div className="ch-job">{l.job}</div></td><td>{l.buyer}</td><td>{l.challanNo}</td><td>{l.challanDate}</td><td>{l.ft}</td>
                <td>{l.qty} KG</td><td>{l.rate}</td><td>{money(amount(l))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={6} className="ch-total">{L('TOTAL', 'মোট')}</td><td>{qty} KG</td><td /><td>{money(total)}</td></tr></tfoot>
        </table>
        <div className="ch-words"><span>{L('In Word:', 'কথায়:')}</span> <b>{amountInWords(total, lang)}</b></div>
        <Sign labels={[L('Received By', 'গ্রহণকারী'), L('Prepared By', 'প্রস্তুতকারী'), { label: L('Authorised Signatury', 'অনুমোদনকারী') }]} />
      </section>
    </article>
  );
}

// d: { voucherNo, date, account, receivedFrom, lines: [{particulars, amount}] }
// Fabrics received from a party: the same kind of A4 form as the challans, with the sender's challan number.
export function ReceiptSheet({ co, d }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const rows = pad(d.lines, 6);
  const totalQty = d.lines.reduce((x, l) => x + Number(l.qty || 0), 0);
  return (
    <article className="doc doc-challan">
      <section className="doc-half">
        <Head co={co}><Box>{L('FABRICS RECEIVED', 'কাপড় গ্রহণ')}</Box></Head>
        <div className="doc-topline">
          <div><b>{L("Sender's Challan No", 'প্রেরকের চালান নং')}:</b><br /><b>{d.challanNo}</b></div>
          <div className="doc-centre" />
          <div><b>{L('Date', 'তারিখ')}: {d.date}</b></div>
        </div>
        <div className="doc-party">
          <div><b>{L('Party', 'পার্টি')}: {d.party}</b><br /><b>{L('Reference Bill', 'রেফারেন্স বিল')}: {d.referenceBill}</b></div>
          <div><b>{L('Vehicle No', 'গাড়ি নং')}: {d.vehicle}</b><br /><b>{L('Received By', 'গ্রহণকারী')}: {d.receivedBy}</b></div>
        </div>
        <table>
          <thead><tr><th>{L('SL', 'ক্র.')}</th><th>Job ID</th><th>{L('Buyer', 'বায়ার')}</th><th>{L('Order', 'অর্ডার')}</th><th>F/T</th><th>{L('Roll', 'রোল')}</th><th>{L('Quantity', 'পরিমাণ')}</th></tr></thead>
          <tbody>{rows.map((l, i) => l.blank ? <tr key={l.key} className="blank-row"><td>{i + 1}</td>{Array.from({ length: 6 }, (_, k) => <td key={k} />)}</tr> : (
            <tr key={l.job}><td>{i + 1}</td><td>{l.job}</td><td>{l.buyer}</td><td>{l.order}</td><td>{l.ft}</td><td>{l.roll}</td><td>{l.qty} Kg</td></tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={6} className="num-c">{L('Total', 'মোট')}</td><td>{totalQty} KG</td></tr></tfoot>
        </table>
        <Sign labels={[L('Received By', 'গ্রহণকারী'), L('Store Incharge', 'স্টোর ইনচার্জ'), L('Authorised By', 'অনুমোদনকারী')]} />
      </section>
    </article>
  );
}

export function VoucherSheet({ co, d }) {
  const { lang, money } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const total = d.lines.reduce((s, l) => s + Number(l.amount), 0);
  return (
    <article className="doc doc-voucher">
      <Head co={co}><h2>{L('DEBIT VOUCHER', 'ডেবিট ভাউচার')}</h2></Head>
      <div className="doc-voucher-meta">
        <div><b>{L('Debit Account', 'ডেবিট অ্যাকাউন্ট')} :</b> <span className="fill">{d.account}</span> <b>{L('Voucher No.', 'ভাউচার নং')} :</b> <span className="fill short">{d.voucherNo}</span></div>
        <div><b>{L('Received From', 'প্রাপ্তি')} :</b> <span className="fill">{d.receivedFrom}</span> <b>{L('Date', 'তারিখ')} :</b> <span className="fill short">{d.date}</span></div>
      </div>
      <table>
        <thead><tr><th>{L('Particulars', 'বিবরণ')}</th><th className="amt">{L('Amount', 'টাকা')}</th></tr></thead>
        <tbody>{pad(d.lines, 5).map((l, i) => <tr key={l.key || i} className="tall"><td>{l.particulars}</td><td className="num">{l.blank ? '' : money(Number(l.amount))}</td></tr>)}</tbody>
        <tfoot><tr><td><b>{L('Total Tk.', 'মোট টাকা')}</b></td><td className="num"><b>{d.lines.length ? money(total) : ''}</b></td></tr></tfoot>
      </table>
      <p className="doc-words">({L('Taka in Words', 'টাকা কথায়')}) : {d.lines.length ? amountInWords(total, lang) : '.'.repeat(90)}</p>
      <Sign labels={[L('Received by', 'গ্রহণকারী'), L('Cashier/Accountant', 'ক্যাশিয়ার/হিসাবরক্ষক'), L('Checked by', 'পরীক্ষক'), L('Authorized', 'অনুমোদনকারী')]} />
    </article>
  );
}

const fm = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const BN_MONTH = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const EN_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const whole = (n) => Math.round(Number(n)).toLocaleString('en-US');

// Monthly salary sheet in the client's layout: A4 landscape, whole taka, English digits, a signature box per employee.
export function SalarySheet({ co, d }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const name = (r) => (lang === 'bn' && r.name_bn) || r.name_en;
  const [y, m] = d.month.split('-').map(Number);
  const rows = d.rows;
  const showDeduct = rows.some((r) => r.deduction > 0);
  const H = (en, bn) => <th>{L(en, bn)}</th>;
  return (
    <article className="doc doc-salary">
      <style>{'@page { size: A4 landscape; margin: 10mm 12mm }'}</style>
      <Head co={co}><h2>{L('Salary Sheet', 'বেতন তালিকা')} {L(EN_MONTH[m - 1], BN_MONTH[m - 1])} {y}</h2></Head>
      <table>
        <thead><tr>
          {H('SL No', 'ক্র.')}{H('Name Of Employee', 'কর্মচারীর নাম')}{H('Designation', 'পদবী')}{H('Gross Salary', 'মোট বেতন')}{H('DOM', 'মাসের দিন')}{H('Work Days', 'কর্মদিবস')}{H('Absent', 'অনুপস্থিত')}
          {H('Total Present', 'মোট উপস্থিত')}{H('P Day Salary', 'দৈনিক বেতন')}{H('Total Salary', 'প্রাপ্য বেতন')}{H('OT/ DAY', 'ওটি দিন')}{H('OT/Allowance', 'ওটি/ভাতা')}{H('Double Mc', 'ডাবল মেশিন')}
          {H('Night Bill', 'নাইট বিল')}{H('Attdnc Bonus', 'উপস্থিতি বোনাস')}{H('Mobile bill', 'মোবাইল বিল')}{showDeduct && H('Advance / Fine', 'অগ্রিম/জরিমানা')}{H('Total Amount', 'মোট টাকা')}<th className="sig-col">{L('Signature', 'স্বাক্ষর')}</th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td>{i + 1}</td><td className="nm">{name(r)}</td><td>{r.designation}</td><td>{whole(r.gross)}</td><td>{r.dom}</td><td>{r.work_days}</td><td>{r.absent}</td>
              <td>{r.present}</td><td>{whole(r.per_day)}</td><td>{whole(r.total_salary)}</td><td>{r.ot_days}</td><td>{whole(r.ot_allowance)}</td>
              <td>{whole(r.double_mc)}</td><td>{whole(r.night_bill)}</td><td>{whole(r.attendance_bonus)}</td><td>{whole(r.mobile_bill)}</td>{showDeduct && <td>{whole(r.deduction)}</td>}<td className="tot">{whole(r.total_amount)}</td><td className="sig-col">( )</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={showDeduct ? 17 : 16} className="num-c">{L('Total', 'মোট')}</td><td className="tot">{whole(d.totals.total_amount)}</td><td className="sig-col" /></tr></tfoot>
      </table>
      <footer className="doc-sign">{[L('Prepared By', 'প্রস্তুতকারী'), L('Manager', 'ম্যানেজার'), L('Director', 'ডিরেক্টর'), L('Managing Director', 'ব্যবস্থাপনা পরিচালক')].map((x) => <div key={x}><span />{x}</div>)}</footer>
    </article>
  );
}

// One employee's pay slip, half an A4 page.
export function PaySlip({ co, r, month }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const name = (lang === 'bn' && r.name_bn) || r.name_en;
  const lines = [[L('Gross salary', 'মোট বেতন'), r.gross], [`${L('Total salary', 'প্রাপ্য বেতন')} (${r.present}/${r.dom} ${L('days', 'দিন')})`, r.total_salary], [L('OT/Allowance', 'ওটি/ভাতা'), r.ot_allowance], [L('Double Mc', 'ডাবল মেশিন'), r.double_mc], [L('Night Bill', 'নাইট বিল'), r.night_bill], [L('Attendance Bonus', 'উপস্থিতি বোনাস'), r.attendance_bonus], [L('Mobile bill', 'মোবাইল বিল'), r.mobile_bill]]
    .filter(([, v], i) => i < 2 || Number(v) > 0);
  return (
    <article className="doc doc-slip">
      <Head co={co}><h2>{L('Pay Slip', 'বেতন স্লিপ')} — {month}</h2></Head>
      <p><b>{L('Employee', 'কর্মচারী')}:</b> {name} &nbsp; <b>{L('Designation', 'পদবী')}:</b> {r.designation} &nbsp; <b>{L('Absent', 'অনুপস্থিত')}:</b> {r.absent} &nbsp; <b>{L('OT days', 'ওটি দিন')}:</b> {r.ot_days}</p>
      <table><tbody>
        {lines.map(([k, v], i) => <tr key={k}><td>{k}</td><td className="num">{i === 0 ? `(${whole(v)})` : whole(v)}</td></tr>)}
        {r.deduction > 0 && <tr><td>{L('Advance / Fine', 'অগ্রিম/জরিমানা')} <i>({L('deducted', 'কর্তন')})</i></td><td className="num">− {whole(r.deduction)}</td></tr>}
      </tbody><tfoot><tr><td>{L('Total Amount', 'মোট টাকা')}</td><td className="num">{whole(r.total_amount)}</td></tr></tfoot></table>
      <footer className="doc-sign">{[L('Received By', 'গ্রহণকারী'), L('Authorised By', 'অনুমোদনকারী')].map((x) => <div key={x} className={/authori|অনুমোদন/i.test(x) ? 'is-auth' : undefined}><span />{x}</div>)}</footer>
    </article>
  );
}

// Wastage Delivery challan: no money on it, only what left the factory.
export function WastageSheet({ co, c, approval }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const [y, m, d] = c.doc_date.split('-');
  const rows = pad(c.lines, 8);
  return (
    <article className="doc doc-wastage">
      <Head co={co} bank>
        <div className="doc-topline"><div><b>{L('Challan No:', 'চালান নং:')}</b><br /><b>{c.challan_no}</b></div><div /><div><b>{L('Date', 'তারিখ')}: {d}.{m}.{y}</b></div></div>
        <Box>{L('WASTAGE DELIVERY CHALLAN', 'ওয়েস্টেজ ডেলিভারি চালান')}</Box>
      </Head>
      <div className="doc-party">
        <div><b>{L('Name', 'নাম')}: {c.name}</b><br /><b>{L('Received by', 'গ্রহণকারী')}: {c.received_by || ''}</b></div>
        <div><b>{L('Contact No', 'যোগাযোগ')}: {c.receiver_contact || ''}</b></div>
      </div>
      <table>
        <thead><tr><th>{L('SL No', 'ক্র.')}</th><th>{L('Description', 'বিবরণ')}</th><th>{L('Bag/Roll', 'ব্যাগ/রোল')}</th><th>{L('Quantity (kg)', 'পরিমাণ (কেজি)')}</th></tr></thead>
        <tbody>
          {rows.map((l, i) => (l.blank ? <tr key={l.key}><td>{i + 1}</td><td /><td /><td /></tr>
            : <tr key={i}><td>{i + 1}</td><td>{l.description}</td><td>{l.bag_roll}</td><td className="num">{Number(l.qty).toLocaleString('en-US', { maximumFractionDigits: 3 })}</td></tr>))}
        </tbody>
        <tfoot><tr><td colSpan={3}>{L('Total', 'মোট')}</td><td className="num">{Number(c.total_qty).toLocaleString('en-US', { maximumFractionDigits: 3 })}</td></tr></tfoot>
      </table>
      <Sign labels={[L('Received By', 'গ্রহণকারী'), { label: L('Authorised By', 'অনুমোদনকারী'), approval }]} />
    </article>
  );
}
