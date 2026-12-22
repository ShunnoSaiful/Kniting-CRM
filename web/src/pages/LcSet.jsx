import { useEffect, useState } from 'react';
import { api, ApiError, getToken } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import Field from '../components/Field.jsx';
import { Inp, Txt, Sel, DateField } from '../components/Inputs.jsx';

const dmy = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('.') : '');
const ONES = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const b100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ''));
const b1000 = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} HUNDRED` : '', n % 100 ? `${n >= 100 ? 'AND ' : ''}${b100(n % 100)}` : ''].filter(Boolean).join(' ');
// International system, as on the sample pages: 1705 -> "ONE THOUSAND SEVEN HUNDRED AND FIVE ONLY".
export function usdWords(amount) {
  const cents = Math.round(Number(String(amount).replace(/,/g, '')) * 100);
  if (!Number.isFinite(cents) || cents <= 0) return '';
  let n = Math.floor(cents / 100); const c = cents % 100;
  const parts = [];
  for (const [size, name] of [[1e9, 'BILLION'], [1e6, 'MILLION'], [1e3, 'THOUSAND']]) { if (n >= size) { parts.push(`${b1000(Math.floor(n / size))} ${name}`); n %= size; } }
  if (n) parts.push(b1000(n));
  return `${parts.join(' ').replace(/ AND (?=[A-Z]+ (?:THOUSAND|MILLION|BILLION))/g, ' ')}${c ? ` AND ${b100(c)} CENTS` : ''} ONLY`;
}
const money = (v) => (v === '' || v == null || Number.isNaN(Number(String(v).replace(/,/g, ''))) ? v : Number(String(v).replace(/,/g, '')).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const lines = (s) => String(s || '').split('\n').filter(Boolean).map((l, i) => <div key={i}>{l}</div>);

// ---------- the printed set: drawn from lc.pages (built on the server from the client's workbook and Word files) ----------
const px = (n) => Math.round(n * 1.333);
function GridPage({ page }) {
  const cells = page.rows.map((r) => Object.fromEntries(r.cells.map((c) => [c.c, c])));
  const taken = new Set();
  const total = page.cols.reduce((a, b) => a + b, 0);
  return (
    <article className="lc-page lc-grid-page">
      <table className="lc-grid" style={{ width: total }}>
        <colgroup>{page.cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <tbody>
          {page.rows.map((r, ri) => (
            <tr key={ri} style={{ height: r.h }}>
              {page.cols.map((_, ci) => {
                if (taken.has(`${ri}:${ci}`)) return null;
                const c = cells[ri][ci];
                if (!c) return <td key={ci} />;
                for (let y = 0; y < c.rs; y++) for (let x = 0; x < c.cs; x++) if (x || y) taken.add(`${ri + y}:${ci + x}`);
                const bd = c.bd || '';
                const style = {
                  borderLeft: bd.includes('l') ? '1px solid #000' : 0, borderRight: bd.includes('r') ? '1px solid #000' : 0,
                  borderTop: bd.includes('t') ? '1px solid #000' : 0, borderBottom: bd.includes('b') ? '1px solid #000' : 0,
                  fontWeight: c.b ? 700 : 400, fontStyle: c.i ? 'italic' : 'normal', textDecoration: c.u ? 'underline' : 'none',
                  fontSize: c.sz ? px(c.sz) : 13, textAlign: c.al === 'c' ? 'center' : c.al === 'r' ? 'right' : 'left',
                  verticalAlign: c.va === 'm' ? 'middle' : c.va === 'b' ? 'bottom' : 'top',
                };
                return <td key={ci} rowSpan={c.rs} colSpan={c.cs} style={style}>{c.t}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
const runs = (p) => p.map((r, i) => (typeof r === 'string' ? r : <b key={i}>{r.t}</b>));
function DocPage({ page }) {
  return (
    <article className={`lc-page ${page.cert ? 'lc-cert' : 'lc-letter'}`}>
      {page.blocks.map((b, i) => {
        const style = { marginTop: b.gap ? `${b.gap}px` : undefined, textAlign: b.al === 'c' ? 'center' : b.al === 'r' ? 'right' : undefined, fontSize: b.small ? 12 : undefined };
        if (b.title) return <h3 key={i} className="lc-cert-title">{b.title}</h3>;
        if (b.list) return <ol key={i}>{b.list.map((x) => <li key={x}>{x}</li>)}</ol>;
        if (b.kv) return <table key={i} className="lc-plain"><tbody>{b.kv.map(([k, v]) => <tr key={k}><td>{k}</td><td>: {v}</td></tr>)}</tbody></table>;
        if (b.two) return <div key={i} className="lc-two" style={style}><div>{b.two[0]}</div><div style={{ textAlign: 'right' }}>{b.two[1]}</div></div>;
        return <p key={i} style={style}>{runs(b.p)}</p>;
      })}
    </article>
  );
}
export function LcSet({ lc }) {
  return <>{(lc.pages || []).map((p, i) => (p.kind === 'grid' ? <GridPage key={i} page={p} /> : <DocPage key={i} page={p} />))}</>;
}

// ---------- the form ----------
const TEXT = [
  ['lc_no', 'LC No'], ['lc_date', 'LC Date', 'date'], ['lc_open_date', 'LC Open Date', 'date'], ['lc_acceptance_date', 'LC Acceptance Date', 'date'], ['maturity_date', 'Maturity Date', 'date'], ['tenor_days', 'Tenor (days)'], ['bill_date', 'Bill of Exchange date', 'date'], ['hs_code', 'HS Code'], ['irc_no', 'IRC No'],
  ['beneficiary_bin', 'Beneficiary BIN'], ['applicant_bin', 'Applicant BIN'], ['applicant_tin', 'Applicant TIN'],
  ['issuing_bank_name', 'Issuing Bank'], ['issuing_bank_swift', 'Issuing Bank Swift Code'], ['issuing_bank_bin', 'Issuing Bank BIN'],
  ['our_bank_name', 'Our Bank'], ['our_bank_swift', 'Our Bank Swift Code'], ['our_bank_account', 'Our Bank A/C No'], ['gross_weight', 'Gross Weight (kg)'],
  ['place_loading', 'Place of Loading'], ['place_delivery', 'Place of Delivery'], ['carrier', 'Carrier'], ['vehicle_no', 'Truck / Vehicle No'], ['total_carton', 'Total Carton'],
];
const AREAS = [['contract_nos', 'Export LC / Sales Contract No'], ['issuing_bank_address', 'Issuing Bank Address'], ['our_bank_address', 'Our Bank Address'], ['applicant_name', 'Applicant Name'], ['applicant_address', 'Applicant Address'], ['notify_2', 'Notify Party 2']];

const readFile = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

export function LcForm({ party, id, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ doc_date: new Date().toISOString().slice(0, 10), tenor_days: '120' });
  const [file, setFile] = useState(null);
  const [pis, setPis] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  useEffect(() => {
    api('GET', `/api/doc/pi?party_id=${party.id}`).then((p) => { setPis(p); if (!id && p[0]) setF((x) => ({ ...x, pi_id: x.pi_id || String(p[0].id) })); });
    if (id) api('GET', `/api/doc/lc/${id}`).then((l) => setF({ ...l.data, m_dia: l.m_dia, f_dia: l.f_dia, fabric_type: l.fabric_type, buyer: l.buyer, order_no: l.order_no, doc_date: l.doc_date, pi_id: l.pi_id ? String(l.pi_id) : '', challan_no: l.challan_no, description: l.description }));
    else api('GET', `/api/doc/lc-defaults?party_id=${party.id}`).then((d) => setF((x) => ({ ...d, ...x })));
  }, [party.id, id]);
  async function save(e) {
    e.preventDefault(); setError('');
    if (!id && !file) return setError(t('dcPickFile'));
    if (file && file.size > 10 * 1024 * 1024) return setError(t('dcTooBig'));
    setBusy(true);
    try {
      if (id) await api('PUT', `/api/doc/lc/${id}`, f);
      else await api('POST', '/api/doc/lc', { ...f, party_id: party.id, file_name: file.name, file: await readFile(file) });
      onSaved();
    } catch (err) { setBusy(false); setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }
  return (
    <Modal title={id ? t('edit') : t('dcCreateLc')} onClose={onClose} wide>
      <form onSubmit={save} noValidate>
        <p className="muted">{t('lcSetNote')}</p>
        <div className="grid4">
          {!id && <label style={{ gridColumn: 'span 2' }}>{t('dcFile')}<Inp type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files[0] || null)} /></label>}
          <label style={{ gridColumn: 'span 2' }}>PI<Sel value={f.pi_id || ''} onChange={set('pi_id')}>{pis.map((p) => <option key={p.id} value={p.id}>{p.pi_no} — {p.description || ''}</option>)}</Sel></label>
          <Field label={t('date')} type="date" value={f.doc_date || ''} onChange={set('doc_date')} />
          <Field label="Delivery Challan No" value={f.challan_no || ''} onChange={set('challan_no')} placeholder="Auto" />
          <Field label="M/DIA" value={f.m_dia || ''} onChange={set('m_dia')} />
          <Field label="F/DIA" value={f.f_dia || ''} onChange={set('f_dia')} />
          <Field label="F/T" value={f.fabric_type || ''} onChange={set('fabric_type')} />
          <Field label={t('buyer')} value={f.buyer || ''} onChange={set('buyer')} />
          <Field label={t('order')} value={f.order_no || ''} onChange={set('order_no')} />
          {TEXT.map(([k, l, type]) => <Field key={k} label={l} type={type} value={f[k] || ''} onChange={set(k)} />)}
        </div>
        <div className="grid2">{AREAS.map(([k, l]) => <label key={k}>{l}<Txt rows={3} value={f[k] || ''} onChange={set(k)} /></label>)}</div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit" disabled={busy}>{t('save')}</button></div>
      </form>
    </Modal>
  );
}

// One PDF file: every page of the set (A4), then the uploaded LC PDF itself. Built in the browser from the pages on screen.
export async function downloadLcPdf(container, lcId, name) {
  const [{ default: html2canvas }, { jsPDF }, { PDFDocument }] = await Promise.all([import('html2canvas-pro'), import('jspdf'), import('pdf-lib')]);
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
  const pages = [...container.querySelectorAll('.lc-page')];
  for (const [i, el] of pages.entries()) {
    const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
    let w = W, h = (canvas.height / canvas.width) * W;
    if (h > H) { h = H; w = (canvas.width / canvas.height) * H; }
    if (i) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', (W - w) / 2, 0, w, h);
  }
  const out = await PDFDocument.create();
  const mine = await PDFDocument.load(pdf.output('arraybuffer'));
  for (const p of await out.copyPages(mine, mine.getPageIndices())) out.addPage(p);
  const res = await fetch(`/api/doc/lc/${lcId}/content`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (res.ok) {
    try {
      const theirs = await PDFDocument.load(await res.arrayBuffer(), { ignoreEncryption: true });
      for (const p of await out.copyPages(theirs, theirs.getPageIndices())) out.addPage(p);
    } catch { /* an unreadable upload is left out; the set still downloads */ }
  }
  const url = URL.createObjectURL(new Blob([await out.save()], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name}.pdf`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
