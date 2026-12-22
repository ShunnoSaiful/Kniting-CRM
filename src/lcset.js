// The LC Doc set as plain data: table pages drawn from the client's workbook layout (lc-grids.json) with the LC's values filled in,
// and the certificate / letter pages from the client's Word files. The screen and the Word download both draw from this.
const GRIDS = require('./lc-grids.json');

const ONES = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const b100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ''));
const b1000 = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} HUNDRED` : '', n % 100 ? `${n >= 100 ? 'AND ' : ''}${b100(n % 100)}` : ''].filter(Boolean).join(' ');
// International system, as on the sample: 1705 -> "ONE THOUSAND SEVEN HUNDRED AND FIVE ONLY".
function usdWords(amount) {
  const cents = Math.round(Number(String(amount).replace(/,/g, '')) * 100);
  if (!Number.isFinite(cents) || cents <= 0) return '';
  let n = Math.floor(cents / 100); const c = cents % 100;
  const parts = [];
  for (const [size, name] of [[1e9, 'BILLION'], [1e6, 'MILLION'], [1e3, 'THOUSAND']]) { if (n >= size) { parts.push(`${b1000(Math.floor(n / size))} ${name}`); n %= size; } }
  if (n) parts.push(b1000(n));
  return `${parts.join(' ').replace(/ AND (?=[A-Z]+ (?:THOUSAND|MILLION|BILLION))/g, ' ')}${c ? ` AND ${b100(c)} CENTS` : ''} ONLY`;
}
const dmy = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('.') : '');
const num = (v) => Number(String(v ?? '').replace(/,/g, ''));
const fmt = (v) => (Number.isFinite(num(v)) && String(v ?? '') !== '' ? num(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const one = (s) => lines(s).join(', ');

function values(lc, co) {
  const d = lc.data || {}, pi = lc.pi, pd = pi?.data || {};
  const U = (x) => String(x || '').toUpperCase();
  const bank = lines(d.issuing_bank_address), app = lines(d.applicant_address), ob = lines(d.our_bank_address);
  const addr = String(co.company_address || '');
  const parts = addr.includes('\n') ? lines(addr) : addr.split(',').map((x) => x.trim()).filter(Boolean);
  const half = Math.ceil(parts.length / 2);
  const amount = num(pd.amount);
  return {
    co_name: U(co.company_name), co_phone: co.company_phone || '', co_email: co.company_email || '',
    co_address: one(addr) || parts.join(', '), co_addr_1: parts.slice(0, half).join(', ') + (parts.length > half ? ',' : ''), co_addr_2: parts.slice(half).join(', '),
    challan_no: lc.challan_no || '', doc_date: dmy(lc.doc_date), lc_no: d.lc_no || '', lc_date: dmy(d.lc_date),
    pi_no: pi?.pi_no || '', pi_ref: pi ? `${pi.pi_no} DT: ${dmy(pi.doc_date)}` : '',
    contract_nos: d.contract_nos || '', hs_code: d.hs_code || '', irc_no: d.irc_no || '',
    applicant_name: U(d.applicant_name), applicant_bin: d.applicant_bin || '', applicant_tin: d.applicant_tin || '', beneficiary_bin: d.beneficiary_bin || '',
    issuing_bank_name: U(d.issuing_bank_name), issuing_bank_swift: d.issuing_bank_swift || '', issuing_bank_bin: d.issuing_bank_bin || '',
    bank_l1: bank[0] || '', bank_l2: bank[1] || '', bank_l3: bank[2] || '', app_l1: app[0] || '', app_l2: app.slice(1).join(', '),
    our_bank_name: U(d.our_bank_name), our_bank_swift: d.our_bank_swift || '', ob_l1: ob[0] || '', ob_l2: ob[1] || '', ob_l3: ob[2] || '',
    m_dia: lc.m_dia || '', f_dia: lc.f_dia || '', fabric_type: lc.fabric_type || '', goods: U(pd.description),
    qty: fmt(pd.quantity), gross: fmt(d.gross_weight || pd.quantity), price: pd.price ? String(pd.price) : '', amount: fmt(pd.amount), amount_fmt: fmt(pd.amount),
    words: usdWords(amount), tenor: d.tenor_days || '120',
    place_loading: U(d.place_loading), place_delivery: U(d.place_delivery), carrier: U(d.carrier),
  };
}
const fill = (t, v) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));

function gridPage(key, title, v, extra = {}) {
  const vals = { ...v, ...extra };
  const g = GRIDS[key];
  return {
    kind: 'grid', title, cols: g.cols,
    rows: spill(g.rows.map((r) => ({ h: r.h, cells: r.cells.map((c) => (c.t === undefined ? c : { ...c, t: fill(c.t, vals) })) })), g.cols),
  };
}
// Excel lets text run on into empty neighbouring cells; tables wrap it instead. Widen such text cells over the empty gap.
function spill(rows, cols) {
  const cover = new Set();
  rows.forEach((r, ri) => r.cells.forEach((c) => { for (let k = 1; k < (c.rs || 1); k++) for (let x = 0; x < (c.cs || 1); x++) cover.add(`${ri + k}:${c.c + x}`); }));
  return rows.map((r, ri) => {
    const cells = [];
    for (let i = 0; i < r.cells.length; i++) {
      const c = { ...r.cells[i] };
      if (c.t) {
        const width = () => cols.slice(c.c, c.c + (c.cs || 1)).reduce((a, b) => a + b, 0);
        const need = Math.max(...String(c.t).split('\n').map((l) => l.length)) * (c.sz || 10) * 0.6;
        while (width() < need) {
          const next = c.c + (c.cs || 1);
          if (next >= cols.length || cover.has(`${ri}:${next}`)) break;
          const n = r.cells[i + 1];
          if (n && n.c === next) { // an empty bordered cell right next to it: absorb it
            if (n.t || (n.rs || 1) !== (c.rs || 1)) break;
            c.cs = (c.cs || 1) + (n.cs || 1);
            c.bd = (c.bd || '').replace('r', '') + ((n.bd || '').includes('r') ? 'r' : '');
            i++;
          } else c.cs = (c.cs || 1) + 1; // empty gap column
        }
      }
      cells.push(c);
    }
    return { h: r.h, cells };
  });
}

// Word-file pages: a list of blocks. {p:[runs]} is a justified paragraph; runs are strings or {t, b}.
function refRuns(lc, v) {
  const d = lc.data || {};
  const U = (x) => String(x || '').toUpperCase();
  return [
    `${v.pi_ref}. ${U(d.applicant_name)}. ${U(one(d.applicant_address))}. `, { t: `IRREVOCABLE CREDIT NO: ${d.lc_no} DATE: ${v.lc_date}. `, b: 1 },
    d.contract_nos ? `EXPORT LC/SALES CONTRACT NO: ${d.contract_nos}. ` : '',
    `${[d.irc_no && `IMPORTER'S IRC NO: ${d.irc_no}`, d.applicant_tin && `APPLICANT TIN: ${d.applicant_tin}`, d.applicant_bin && `APPLICANT BIN: ${d.applicant_bin}`, d.beneficiary_bin && `BENEFICIARY BIN: ${d.beneficiary_bin}`, d.issuing_bank_bin && `ISSUING BANK BIN: ${d.issuing_bank_bin}`, d.hs_code && `H.S CODE NO: ${d.hs_code}`].filter(Boolean).join(', ')}. `,
    `${U(d.issuing_bank_name)}. ${U(one(d.issuing_bank_address))}.`,
  ].filter(Boolean);
}
const sign = (v) => [{ p: [{ t: `FOR ${v.co_name}.`, b: 1 }], al: 'c', gap: 20 }, { p: ['AUTHORIZED SIGNATURE'], al: 'c', gap: 18 }];

function buildSet(lc, co) {
  const v = values(lc, co);
  const d = lc.data || {};
  const U = (x) => String(x || '').toUpperCase();
  const pages = [];
  const copies = [['Bill of exchange', '02+02=04'], ['Delivery Challan', '01+02=03'], ['TRUCK RECEIPT', '01=01'], ['Commercial Invoice', '01+01=02'], ['Packing List', '01+01=02'], ['Certificate of origin', '01+01=02'], ["BENEFICIARY'S CERTIFICATE", '01=01'], ['MUSHAK 6.3', '01+01=02']];
  pages.push({ kind: 'doc', title: 'Bank Application', blocks: [
    { p: ['To,'] }, { p: ['The MANAGER'] }, { p: [d.our_bank_name || ''] }, { p: [one(d.our_bank_address)] },
    { p: ['Up:-Prayer for submission of L/C no: - ', { t: `${d.lc_no}, Date: ${v.lc_date} for USD ${v.amount}`, b: 1 }], gap: 6 },
    { p: [{ t: `Tenor: ${v.tenor} Days Sight.`, b: 1 }] }, { p: ['Dear Sir,'], gap: 6 },
    { p: ['We beg most respectfully to state that, we have submitted the following documents for this L/C.'] },
    { list: copies.map(([n, c]) => `${n} ........................ ${c} Copies`) },
    { p: [`So, We therefore pray and hope that you would be kind enough to transfer this L/C payment to our A/C# ${d.our_bank_account || ''}, Swift code: ${d.our_bank_swift || ''}`], gap: 6 },
    { p: ['Your Faithfully'], gap: 14 }, { p: ['Authorized Signature'], gap: 18 },
  ] });
  pages.push(gridPage('boe1', 'Bill of Exchange (Second)', v, { nth: 'Second', other: 'First' }));
  pages.push(gridPage('boe1', 'Bill of Exchange (First)', v, { nth: 'First', other: 'Second' }));
  pages.push(gridPage('dc', 'Delivery Challan', v));
  pages.push(gridPage('tc', 'Truck Challan', v));
  pages.push(gridPage('ci', 'Commercial Invoice', v));
  pages.push(gridPage('pl', 'Packing List', v));
  pages.push({ kind: 'doc', title: 'Certificate of Origin', cert: 1, blocks: [
    { title: 'CERTIFICATE OF ORIGIN' },
    { p: [`THIS IS CERTIFYING WE HAVE SUPPLIED ${v.goods} AS PER OUR PROFORMA INVOICE `, ...refRuns(lc, v)] },
    { p: [`WE HEREBY CONFIRM THAT THE SUPPLIED GOODS ARE BANGLADESH ORIGIN WHICH ARE MANUFACTURED IN OUR FACTORY ${v.co_name}. ${U(v.co_address)}. AND ALL SUPPLIED GOODS QUALITY AND QUANTITY AS PER BUYER REQUIREMENT AND ABOVE MENTIONED ${v.pi_ref}.`] },
    ...sign(v),
  ] });
  pages.push({ kind: 'doc', title: "Beneficiary's Certificate", cert: 1, blocks: [
    { title: 'BENEFICIARIES CERTIFICATE' },
    { p: ['WE DO HEREBY CERTIFY THAT WE SHIPPED GOODS WHICH QUANTITY QUALITY RATE PACKING MARKING AND ALL OTHER DETAILS GOODS ARE IN ACCORDANCE AS PER PROFORMA INVOICE ', ...refRuns(lc, v)] },
    { p: ['WE HAVE COMPLIED ALL THE TERMS OF THE L/C'] },
    ...sign(v),
  ] });
  pages.push({ kind: 'doc', title: "Applicant's Certificate", cert: 1, blocks: [
    { title: "Applicant's Certificate" },
    { kv: [['BUYER', `${v.applicant_name}.`], ['BENEFICIARY', `${v.co_name}.`], ['L/C', `${v.lc_no} DATE: ${v.lc_date}`], ['Export L.C/S. C', v.contract_nos], ['INVOICE NO', v.pi_ref],
      ['Invoice value', `USD $ ${v.amount}`], ['Community', v.goods], ['Quantity', `${v.qty} KGS`], ['ISSUING BANK', `${v.issuing_bank_name}.`]] },
    { p: ['We do hereby Certify That the above-mentioned quality of goods has been received in good Condition.'], gap: 10 },
    { p: ['Thanking you'], al: 'r', gap: 8 }, { p: ['Yours faithfully'], al: 'r' },
    { two: ['Beneficiary Signature', 'Applicant Signature'], gap: 30 },
  ] });
  pages.push({ kind: 'doc', title: 'Pre-Shipment Inspection Certificate', cert: 1, blocks: [
    { title: 'PRE SHIPMENT INSPECTION CERTIFICATE' },
    { p: [`DATE : ${v.doc_date}`], al: 'r' },
    { p: ['Manufacturer: ', { t: v.co_name, b: 1 }, ` Shipped To: ${v.applicant_name}. ${U(one(d.applicant_address))}.`] },
    { p: [`BUYER: ${U(lc.buyer)} Order Quantity: ${v.qty} Kgs Delivery Quantity: ${v.qty} Kgs. AS PER PROFORMA INVOICE: `, ...refRuns(lc, v)] },
    { p: [{ t: `US$ ${v.amount}`, b: 1 }] },
    { p: ['Goods accepted for delivery after final inspection. It is however understood that should the case arise that any goods are found to be unacceptable at destination owing to quality defects, shortage in quantity or wrong packing not discovered at time of our inspection, the buyer reserve the right of final Decision regarding claims for compensation and the manufacture or seller assumes full responsibility for the losses and/ or damages suffered by the buyer.'], small: 1 },
    { p: ['REMARKS: Goods have been inspected and found merchandise goods in good condition. KNITTING FABRICS FOR 100 PERCENT EXPORT ORIENTED READYMADE GARMENTS.'], small: 1 },
    ...sign(v),
  ] });
  return pages;
}

module.exports = { buildSet, values, usdWords };
