import { Fragment, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, ApiError, getToken } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import DataTable from '../components/DataTable.jsx';
import Field from '../components/Field.jsx';
import { Head, useCompany } from '../components/Documents.jsx';
import { Inp, Txt } from '../components/Inputs.jsx';
import PartyPicker from '../components/PartyPicker.jsx';
import { LcForm, LcSet, downloadLcPdf } from './LcSet.jsx';
import { canDo, PrintGate } from '../lib/perm.jsx';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const dmy = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('.') : '');
const day = (s) => String(s || '').slice(0, 10);
const errMsg = (err, t) => (err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
const canCreate = (u) => u.is_admin || u.permissions.doc?.can_create;

// Prints a sheet shown in the page: mounts it in the print layer, then opens the print dialog.
function usePrintLayer() {
  const [node, setNode] = useState(null);
  const print = (el) => { setNode(el); setTimeout(() => { window.addEventListener('afterprint', () => setNode(null), { once: true }); window.print(); }, 200); };
  return [node && createPortal(<div className="printable print-only">{node}</div>, document.body), print];
}

// Fetches a protected file and shows it in a new tab, or prints it from a hidden frame.
async function openFile(path, andPrint) {
  const res = await fetch(path, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const url = URL.createObjectURL(await res.blob());
  if (!andPrint) { window.open(url, '_blank', 'noopener'); return; }
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.src = url;
  f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { window.open(url, '_blank', 'noopener'); } setTimeout(() => f.remove(), 60000); };
  document.body.appendChild(f);
}

// ---- Profile, Price Quotation, Notice: same page, different fields.
const SECTIONS = {
  profile: { create: 'dcCreateProfile', fields: [['serial_no', 'dcSerial'], ['machine_type', 'dcMachine'], ['fabric_type', 'dcFabricType'], ['qty', 'dcQty'], ['lycra', 'dcLycra'], ['dia', 'dcDia'], ['gauge', 'dcGauge'], ['feeder', 'dcFeeder'], ['capacity', 'dcCapacity'], ['brand', 'dcBrand'], ['name', 'dcName'], ['position', 'dcPosition'], ['contact', 'dcContact']] },
  quotation: { create: 'dcCreateNew', fields: [['serial_no', 'dcSerial'], ['category', 'dcCategory'], ['description', 'dcDescription'], ['gauge', 'dcGauge'], ['yarn_category', 'dcYarnCat'], ['yarn_sub_category', 'dcYarnSub'], ['remarks', 'remarks'], ['price', 'dcPrice']] },
  notice: { create: 'dcCreateNotice', fields: [['description', 'dcDescription']], date: true },
};

export function RecordPage({ section, user }) {
  const { t } = useI18n();
  const spec = SECTIONS[section];
  const [rows, setRows] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [layer, print] = usePrintLayer();
  const co = useCompany();
  const load = () => api('GET', `/api/doc/records/${section}`).then(setRows);
  useEffect(() => { load(); }, [section]); // eslint-disable-line react-hooks/exhaustive-deps
  const printList = async () => { const q = await api('GET', '/api/doc/quotation-rows'); print(<QuotationSheet co={co} rows={q} />); };
  return (
    <section>
      <div className="toolbar">
        <span style={{ flex: 1 }} />
        {section === 'quotation' && <PrintGate><button className="secondary" onClick={printList}>{t('dcPrintList')}</button></PrintGate>}
        {canCreate(user) && <button onClick={() => setDialog({ type: 'form' })}>{t(spec.create)}</button>}
      </div>
      <DataTable
        columns={[
          { key: 'description', label: t('dcDescription') },
          { key: 'created_at', label: t('dcCreated'), render: (r) => day(r.created_at) },
          { key: 'created_by_name', label: t('dcBy') },
        ]}
        rows={rows}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => setDialog({ type: 'view', id: r.id })}>{t('view')}</button>
            {canDo(user, 'doc', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'form', id: r.id })}>{t('edit')}</button>}
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'form' && <RecordForm section={section} id={dialog.id} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'view' && <RecordView section={section} id={dialog.id} co={co} print={print} onClose={() => setDialog(null)} />}
      {dialog?.type === 'delete' && <RemoveDialog url={`/api/doc/records/${section}/${dialog.row.id}`} name={dialog.row.description} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {layer}
    </section>
  );
}

const MACH = [['serial_no', 'dcSerial'], ['machine_type', 'dcMachine'], ['fabric_type', 'dcFabricType'], ['qty', 'dcQty'], ['lycra', 'dcLycra'], ['dia', 'dcDia'], ['gauge', 'dcGauge'], ['feeder', 'dcFeeder'], ['capacity', 'dcCapacity'], ['brand', 'dcBrand']];
function RecordForm({ section, id, onClose, onSaved }) {
  const { t } = useI18n();
  const spec = SECTIONS[section];
  const [f, setF] = useState({ doc_date: today() });
  const [error, setError] = useState('');
  useEffect(() => { if (id) api('GET', `/api/doc/records/${section}/${id}`).then((r) => setF({ ...r.data, doc_date: r.doc_date ? day(r.doc_date) : today() })); }, [id, section]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const machines = f.machines && f.machines.length ? f.machines : [Object.fromEntries(MACH.map(([k]) => [k, f[k]]))];
  const setMachine = (i, k) => (e) => setF({ ...f, machines: machines.map((m, x) => (x === i ? { ...m, [k]: e.target.value } : m)) });
  async function save(e) {
    e.preventDefault(); setError('');
    try { if (id) await api('PUT', `/api/doc/records/${section}/${id}`, f); else await api('POST', `/api/doc/records/${section}`, f); onSaved(); }
    catch (err) { setError(errMsg(err, t)); }
  }
  return (
    <Modal title={t(spec.create)} onClose={onClose} wide>
      <form onSubmit={save} className="job-form">
        <div className="grid3">
          {spec.date && <Field label={t('date')} type="date" value={f.doc_date || ''} onChange={set('doc_date')} required />}
          {spec.fields.filter(([k]) => section !== 'profile' || ['name', 'position', 'contact'].includes(k)).map(([k, l]) => (k === 'description' && section === 'notice'
            ? <label key={k} style={{ gridColumn: '1 / -1' }}>{t(l)}<Txt rows="6" value={f[k] || ''} onChange={set(k)} required /></label>
            : <Field key={k} label={t(l)} value={f[k] || ''} onChange={set(k)} />))}
        </div>
        {section === 'profile' && (
          <div className="people-box">
            {machines.map((m, i) => (
              <div className="grid4" key={i}>
                {MACH.map(([k, l]) => <Field key={k} label={t(l)} value={m[k] || ''} onChange={setMachine(i, k)} />)}
                {machines.length > 1 && <button type="button" className="link danger" onClick={() => setF({ ...f, machines: machines.filter((_, x) => x !== i) })} aria-label={`remove ${i + 1}`}>×</button>}
              </div>
            ))}
            <button type="button" className="secondary" onClick={() => setF({ ...f, machines: [...machines, {}] })}>+ {t('dcSerial')}</button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function RecordView({ section, id, co, print, onClose }) {
  const { t } = useI18n();
  const [r, setR] = useState(null);
  useEffect(() => { api('GET', `/api/doc/records/${section}/${id}`).then(setR); }, [section, id]);
  if (!r) return null;
  const doPrint = async () => {
    if (section === 'quotation') print(<QuotationSheet co={co} rows={await api('GET', '/api/doc/quotation-rows')} />);
    else if (section === 'profile') print(<ProfileSheet co={co} d={r.data} />);
    else print(<NoticeSheet co={co} r={r} />);
  };
  return (
    <Modal title={r.description} onClose={onClose} wide>
      <div className="toolbar"><PrintGate><button onClick={doPrint}>{section === 'quotation' ? t('dcPrintList') : t('print')}</button></PrintGate></div>
      <dl className="view-list">
        {section === 'notice' && <><dt>{t('date')}</dt><dd>{day(r.doc_date)}</dd></>}
        {SECTIONS[section].fields.filter(([k]) => section !== 'profile' || ['name', 'position', 'contact'].includes(k)).map(([k, l]) => <Fragment key={k}><dt>{t(l)}</dt><dd>{r.data[k]}</dd></Fragment>)}
        {section === 'profile' && (r.data.machines || []).map((m, i) => <Fragment key={`m${i}`}><dt>{i + 1}. {t('dcSerial')} {m.serial_no}</dt><dd>{[m.machine_type, m.fabric_type, m.lycra, m.dia && `${t('dcDia')} ${m.dia}`, m.gauge, m.feeder, m.capacity, m.brand, m.qty].filter(Boolean).join(' · ')}</dd></Fragment>)}
        <dt>{t('dcBy')}</dt><dd>{r.created_by_name}</dd><dt>{t('dcCreated')}</dt><dd>{day(r.created_at)}</dd>
      </dl>
    </Modal>
  );
}

function RemoveDialog({ url, name, onClose, onDone }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  async function go() { try { await api('DELETE', url, { reason }); onDone(); } catch (e) { setError(errMsg(e, t)); } }
  return (
    <Modal title={`${t('delete')} — ${name}`} onClose={onClose}>
      <Field label={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button className="danger" onClick={go}>{t('delete')}</button></div>
    </Modal>
  );
}

// ---- Print sheets
function NoticeSheet({ co, r }) {
  const { lang } = useI18n();
  return (
    <article className="doc">
      <Head co={co} bank={false}><div className="doc-topline"><div /><div /><div><b>{lang === 'bn' ? 'তারিখ' : 'Date'}: {dmy(r.doc_date)}</b></div></div></Head>
      <h2 style={{ textAlign: 'center', textDecoration: 'underline', margin: '10mm 0 6mm' }}>{lang === 'bn' ? 'নোটিস' : 'NOTICE'}</h2>
      <p style={{ whiteSpace: 'pre-wrap', fontSize: '11pt', lineHeight: 1.7 }}>{r.data.description}</p>
      <p style={{ marginTop: '30mm' }}>{lang === 'bn' ? 'কর্তৃপক্ষ' : 'Authority'}</p>
    </article>
  );
}

function ProfileSheet({ co, d }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const list = d.machines && d.machines.length ? d.machines : [d];
  // Rows that follow each other with the same value are drawn as one tall cell, like the client's printed profile.
  const run = (key) => list.map((m, i) => (i > 0 && key(list[i - 1]) === key(m) ? 0 : list.slice(i).findIndex((x) => key(x) !== key(m)) === -1 ? list.length - i : list.slice(i).findIndex((x) => key(x) !== key(m))));
  const grp = (m) => `${m.machine_type || ''}|${m.fabric_type || ''}|${m.lycra || ''}`;
  const gaugeKey = (m) => `${grp(m)}|${m.gauge || ''}`;
  const rg = run(grp), rgauge = run(gaugeKey), rb = run((m) => m.brand || '');
  const total = list.reduce((s, m) => s + (parseFloat(m.qty) || 0), 0);
  const inch = (v) => (/^\d+(\.\d+)?$/.test(String(v || '').trim()) ? `${String(v).trim()}"` : v);
  return (
    <article className="doc q-sheet">
      <Head co={co} bank={false} />
      <table className="mp">
        <thead>
          <tr><th colSpan={10} className="mp-title">{L('Circular Knitting', 'সার্কুলার নিটিং')}<br />{L('Machine Profile', 'মেশিন প্রোফাইল')}</th></tr>
          <tr><th>{L('Sl', 'ক্র.')}</th><th>{L('Machine Type', 'মেশিনের ধরন')}</th><th>{L('TYPE of Fabric', 'কাপড়ের ধরন')}</th><th>{L('LYCRA', 'লাইক্রা')}</th><th>{L('Dia', 'ডায়া')}</th><th>{L('Gauge', 'গেজ')}</th><th>{L('Feeder', 'ফিডার')}</th><th>{L('Approximate Production Capacity', 'আনুমানিক উৎপাদন ক্ষমতা')}</th><th>{L('Brand', 'ব্র্যান্ড')}</th><th>{L('QTY', 'পরিমাণ')}</th></tr>
        </thead>
        <tbody>
          {list.map((m, i) => (
            <tr key={i}>
              <td className="c">{i + 1}</td>
              {rg[i] > 0 && <><td className="c big" rowSpan={rg[i]}>{m.machine_type}</td><td className="c" rowSpan={rg[i]}>{m.fabric_type}</td><td className="c" rowSpan={rg[i]}>{m.lycra}</td></>}
              <td className="c">{inch(m.dia)}</td>
              {rgauge[i] > 0 && <td className="c" rowSpan={rgauge[i]}>{m.gauge}</td>}
              <td className="c">{m.feeder}</td><td className="c">{m.capacity}</td>
              {rb[i] > 0 && <td className="c big" rowSpan={rb[i]}>{m.brand}</td>}
              <td className="c">{m.qty}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mp-foot">
        <div className="mp-person">{[d.name, d.position, d.contact && `${L('Cell', 'ফোন')}: ${d.contact}`].filter(Boolean).map((x, i) => <div key={i}>{x}</div>)}</div>
        <table className="mp-total"><tbody><tr><td>{L('TOTAL', 'মোট')}</td><td>{total ? `${total} ${L('Sets', 'সেট')}` : ''}</td></tr></tbody></table>
      </div>
    </article>
  );
}

// The sub-contract knitting price list: rows grouped by category, one price column per yarn category / count.
function QuotationSheet({ co, rows }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const cols = [];
  for (const r of rows) { const k = `${r.yarn_category || ''}|${r.yarn_sub_category || ''}`; if (!cols.find((c) => c.k === k)) cols.push({ k, cat: r.yarn_category || '', sub: r.yarn_sub_category || '' }); }
  if (!cols.length) cols.push({ k: '|', cat: '', sub: '' });
  const groups = [];
  for (const c of cols) { const g = groups[groups.length - 1]; if (g && g.cat === c.cat) g.span += 1; else groups.push({ cat: c.cat, span: 1 }); }
  const cats = [];
  for (const r of rows) {
    let cat = cats.find((c) => c.name === (r.category || ''));
    if (!cat) { cat = { name: r.category || '', items: [] }; cats.push(cat); }
    const key = `${r.serial_no}|${r.description}|${r.gauge}`;
    let it = cat.items.find((i) => i.key === key);
    if (!it) { it = { key, serial_no: r.serial_no, description: r.description, gauge: r.gauge, prices: {}, remarks: '' }; cat.items.push(it); }
    it.prices[`${r.yarn_category || ''}|${r.yarn_sub_category || ''}`] = r.price;
    if (r.remarks) it.remarks = r.remarks;
  }
  return (
    <article className="doc">
      <Head co={co} bank={false} />
      <table className="mp qt">
        <thead>
          <tr><th colSpan={cols.length + 4} className="mp-title">{L('Knitting Charge of Knit Fabrics for Sub-Contract', 'সাব-কন্ট্রাক্ট নিটিং চার্জ')}</th></tr>
          <tr><th rowSpan="2">{L('S/No', 'ক্র.')}</th><th rowSpan="2" style={{ textAlign: 'left' }}>{L('Description', 'বিবরণ')}</th><th rowSpan="2" />
            <th colSpan={cols.length} style={{ textAlign: 'left' }}>{L('Rate Per KG ( Bangladeshi Taka)', 'প্রতি কেজি রেট (টাকা)')}</th><th rowSpan="2">{L('Remarks', 'মন্তব্য')}</th></tr>
          <tr>{cols.map((c) => <th key={c.k}>{[c.cat, c.sub].filter(Boolean).join(' ')}</th>)}</tr>
        </thead>
        <tbody>
          {cats.map((cat) => (
            <Fragment key={cat.name}>
              <tr className="qt-cat"><td /><td colSpan={2} style={{ textAlign: 'left' }}><b>{L('Knitting Charge of', 'নিটিং চার্জ:')} {cat.name}</b></td><td colSpan={cols.length + 1}>{L('Gauge', 'গেজ')}</td></tr>
              {cat.items.map((it) => (
                <tr key={it.key}><td>{it.serial_no}</td><td>{it.description}</td><td>{it.gauge}</td>
                  {cols.map((c) => <td key={c.k} className="num">{it.prices[c.k] || ''}</td>)}<td>{it.remarks}</td></tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </article>
  );
}

// ---- Company Doc: uploaded files with View and Print
const readFile = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

export function DocFiles({ user }) {
  const { t } = useI18n();
  const [rows, setRows] = useState([]);
  const [dialog, setDialog] = useState(null);
  const load = () => api('GET', '/api/doc/files').then(setRows);
  useEffect(() => { load(); }, []);
  return (
    <section>
      <div className="toolbar"><span style={{ flex: 1 }} />{canCreate(user) && <button onClick={() => setDialog({ type: 'upload' })}>{t('dcUpload')}</button>}</div>
      <DataTable
        columns={[{ key: 'description', label: t('dcDescription') }, { key: 'created_at', label: t('dcCreated'), render: (r) => day(r.created_at) }, { key: 'created_by_name', label: t('dcBy') }]}
        rows={rows}
        rowActions={(r) => (
          <>
            <button className="link" onClick={() => openFile(`/api/doc/files/${r.id}/content`, false)}>{t('view')}</button>
            <PrintGate><button className="link" onClick={() => openFile(`/api/doc/files/${r.id}/content`, true)}>{t('print')}</button></PrintGate>
            {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', row: r })}>{t('delete')}</button>}
          </>
        )}
      />
      {dialog?.type === 'upload' && <UploadForm url="/api/doc/files" accept="application/pdf,image/png,image/jpeg" onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'delete' && <RemoveDialog url={`/api/doc/files/${dialog.row.id}`} name={dialog.row.description} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
    </section>
  );
}

function UploadForm({ url, accept, extra = [], base = {}, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({});
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault(); setError('');
    if (!file) return setError(t('dcPickFile'));
    if (file.size > 10 * 1024 * 1024) return setError(t('dcTooBig'));
    setBusy(true);
    try { await api('POST', url, { ...base, ...f, file_name: file.name, file: await readFile(file) }); onSaved(); }
    catch (err) { setBusy(false); setError(errMsg(err, t)); }
  }
  return (
    <Modal title={t('dcUpload')} onClose={onClose}>
      <form onSubmit={save} className="job-form">
        <label>{t('dcFile')}<Inp type="file" accept={accept} onChange={(e) => setFile(e.target.files[0] || null)} required /></label>
        <Field label={t('dcDescription')} value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} />
        {extra.map(([k, l]) => <Field key={k} label={t(l)} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />)}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit" disabled={busy}>{t('save')}</button></div>
      </form>
    </Modal>
  );
}

// ---- LC Document & PI: a folder per party
const MAT = (t, r) => (r.maturity_status === 'pending' ? <span className="badge wait">{t('lcPending')}</span> : r.maturity_status === 'matured' ? <span className="badge ok">{t('lcMatured')}</span> : '');
const LC_DATES = (t) => [{ key: 'lc_open_date', label: t('lcOpen') }, { key: 'lc_acceptance_date', label: t('lcAccept') }, { key: 'maturity_date', label: t('lcMaturity') }, { key: 'maturity_status', label: t('status'), render: (r) => MAT(t, r) }];

export function LcPage({ user }) {
  const { t, lang } = useI18n();
  const [folders, setFolders] = useState([]);
  const [party, setParty] = useState(null); // { id, name_en, name_bn, start }
  const [tab, setTab] = useState('folders');
  const [ask, setAsk] = useState(null); // 'pi' | 'lc' | 'folder'
  const [q, setQ] = useState('');
  const [allLc, setAllLc] = useState([]);
  const [allPi, setAllPi] = useState([]);
  useEffect(() => {
    api('GET', '/api/doc/folders').then(setFolders);
    api('GET', '/api/doc/lc').then(setAllLc).catch(() => {});
    api('GET', '/api/doc/pi').then(setAllPi).catch(() => {});
  }, [party]);
  if (party) return <PartyFolder party={party} start={party.start} user={user} onBack={() => setParty(null)} />;
  const shown = folders.filter((p) => `${p.name_en} ${p.name_bn || ''}`.toLowerCase().includes(q.toLowerCase()));
  const open = (id, name, start) => setParty({ id, name_en: name, name_bn: '', start });
  const tabs = [['folders', t('dcFolders'), folders.length], ['pi', 'PI', allPi.length], ['lc', t('dcLc'), allLc.length]];
  return (
    <section>
      <div className="toolbar">
        {tab === 'folders' && <Inp type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />}
        <span style={{ flex: 1 }} />
        {canDo(user, 'party', 'can_create') && <button className="secondary" onClick={() => setAsk('folder')}>{t('dcCreateFolder')}</button>}
        {canCreate(user) && <button onClick={() => setAsk('pi')}>{t('dcCreatePi')}</button>}
        {canCreate(user) && <button onClick={() => setAsk('lc')}>{t('dcCreateLc')}</button>}
      </div>
      <div className="page-tabs">
        {tabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? '' : 'secondary'} onClick={() => setTab(k)}>{label} ({n})</button>)}
      </div>
      {tab === 'folders' && (
        <div className="folders">
          {shown.slice(0, 60).map((p) => (
            <button key={p.id} className="folder" onClick={() => setParty(p)}>
              <span className="folder-ic" aria-hidden>📁</span>
              <strong>{lang === 'bn' && p.name_bn ? p.name_bn : p.name_en}</strong>
              <small>PI {p.pi_count} · LC {p.lc_count}</small>
            </button>
          ))}
          {!shown.length && <p className="muted">{t('noRows')}</p>}
          {shown.length > 60 && <p className="muted" style={{ gridColumn: '1 / -1' }}>{`60 / ${shown.length} — ${t('search')}`}</p>}
        </div>
      )}
      {tab === 'pi' && (
        <DataTable
          columns={[{ key: 'pi_no', label: 'PI No' }, { key: 'party_name', label: t('party') }, { key: 'doc_date', label: t('date') }, { key: 'description', label: t('dcDescription') }, { key: 'amount', label: t('amount'), num: true }, { key: 'created_at', label: t('dcCreated') }]}
          rows={allPi}
          rowActions={(r) => <button className="link" onClick={() => open(r.party_id, r.party_name)}>{t('view')}</button>}
        />
      )}
      {tab === 'lc' && (
        <DataTable
          columns={[{ key: 'party_name', label: t('party') }, { key: 'lc_no', label: 'LC No' }, { key: 'challan_no', label: t('dcChallan') }, { key: 'pi_no', label: 'PI' }, { key: 'buyer', label: t('buyer') }, { key: 'order_no', label: t('order') }, { key: 'fabric_type', label: 'F/T' }, ...LC_DATES(t)]}
          rows={allLc}
          rowActions={(r) => (
            <>
              <button className="link" onClick={() => open(r.party_id, r.party_name)}>{t('view')}</button>
              <button className="link" onClick={() => openFile(`/api/doc/lc/${r.id}/content`, false)}>{t('dcLcPdf')}</button>
            </>
          )}
        />
      )}
      {ask === 'folder' && <NewFolder onClose={() => setAsk(null)} onMade={(p) => { setAsk(null); setParty({ ...p, start: null }); }} />}
      {(ask === 'pi' || ask === 'lc') && <PickParty onClose={() => setAsk(null)} onPick={(id, name) => { setAsk(null); open(id, name, ask); }} />}
    </section>
  );
}

function PickParty({ onClose, onPick }) {
  const { t } = useI18n();
  return (
    <Modal title={t('party')} onClose={onClose}>
      <PartyPicker label={t('party')} value={null} onChange={(id, name) => id && onPick(id, name)} />
    </Modal>
  );
}

// A folder is made on purpose: pick an existing party, or type a new one (which also adds the party).
function NewFolder({ onClose, onMade }) {
  const { t } = useI18n();
  const [pick, setPick] = useState(null);
  const [f, setF] = useState({ name_en: '', name_bn: '' });
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault(); setError('');
    try {
      let p = pick;
      if (!p) {
        if (!f.name_en.trim()) return setError(t('pickParty'));
        const r = await api('POST', '/api/parties', { ...f, confirm: true });
        p = { id: r.party.id, name_en: r.party.name_en, name_bn: r.party.name_bn };
      }
      await api('POST', '/api/doc/folders', { party_id: p.id });
      onMade({ id: p.id, name_en: p.name_en, name_bn: p.name_bn || '' });
    } catch (err) { setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }
  return (
    <Modal title={t('dcCreateFolder')} onClose={onClose}>
      <form onSubmit={save}>
        <PartyPicker label={t('party')} value={pick?.id || null} valueLabel={pick?.name_en || ''} onChange={(id, name) => setPick(id ? { id, name_en: name } : null)} />
        {!pick && <>
          <p className="muted">{t('dcNewPartyHint')}</p>
          <Inp label={`${t('party')} (English)`} value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} />
          <Inp label={`${t('party')} (বাংলা)`} value={f.name_bn} onChange={(e) => setF({ ...f, name_bn: e.target.value })} />
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function LcView({ id, co, print, onClose }) {
  const { t } = useI18n();
  const [lc, setLc] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('GET', `/api/doc/lc/${id}`).then(setLc); }, [id]);
  const downloadWord = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/doc/lc/${id}/docx`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!r.ok) throw new Error('docx');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = `LC-${lc.data.lc_no || id}.docx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally { setBusy(false); }
  };
  const download = async () => {
    setBusy(true);
    try { await downloadLcPdf(document.querySelector('.lc-preview'), id, `LC-${lc.data.lc_no || id}`); } finally { setBusy(false); }
  };
  return (
    <Modal title={t('dcViewDoc')} onClose={onClose} wide>
      {lc && <div className="lc-preview"><LcSet co={co} lc={lc} /></div>}
      <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button>{lc && <PrintGate><button type="button" className="secondary" disabled={busy} onClick={downloadWord}>{busy ? '…' : t('dcDownloadWord')}</button><button type="button" className="secondary" disabled={busy} onClick={download}>{busy ? '…' : t('dcDownloadPdf')}</button><button type="button" onClick={() => print(<LcSet co={co} lc={lc} />)}>{t('print')}</button></PrintGate>}</div>
    </Modal>
  );
}

function PartyFolder({ party, user, onBack, start }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState('pi');
  const [pis, setPis] = useState([]);
  const [lcs, setLcs] = useState([]);
  const [dialog, setDialog] = useState(start ? { type: start } : null);
  const [layer, print] = usePrintLayer();
  const co = useCompany();
  const load = () => { api('GET', `/api/doc/pi?party_id=${party.id}`).then(setPis); api('GET', `/api/doc/lc?party_id=${party.id}`).then(setLcs); };
  useEffect(() => { load(); }, [party.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const printLc = async (id) => print(<LcSet co={co} lc={await api('GET', `/api/doc/lc/${id}`)} />);
  const lcActions = (r) => (
    <>
      <button className="link" onClick={() => setDialog({ type: 'lcview', id: r.id })}>{t('dcViewDoc')}</button>
      <PrintGate><button className="link" onClick={() => printLc(r.id)}>{t('print')}</button></PrintGate>
      <button className="link" onClick={() => openFile(`/api/doc/lc/${r.id}/content`, false)}>{t('dcLcPdf')}</button>
      {canDo(user, 'doc', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'lc', id: r.id })}>{t('edit')}</button>}
      {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', url: `/api/doc/lc/${r.id}`, name: r.description })}>{t('delete')}</button>}
    </>
  );
  const printPi = async (id) => print(<PiSheet co={co} pi={await api('GET', `/api/doc/pi/${id}`)} />);
  return (
    <section>
      <div className="toolbar">
        <button className="secondary" onClick={onBack}>← {t('dcBack')}</button>
        <h3 style={{ margin: 0 }}>{lang === 'bn' && party.name_bn ? party.name_bn : party.name_en}</h3>
        <span style={{ flex: 1 }} />
        {canCreate(user) && <button onClick={() => setDialog({ type: 'pi' })}>{t('dcCreatePi')}</button>}
        {canCreate(user) && <button onClick={() => setDialog({ type: 'lc' })}>{t('dcCreateLc')}</button>}
      </div>
      <div className="toolbar" role="tablist">
        <button role="tab" aria-selected={tab === 'pi'} className={tab === 'pi' ? '' : 'secondary'} onClick={() => setTab('pi')}>PI ({pis.length})</button>
        <button role="tab" aria-selected={tab === 'lc'} className={tab === 'lc' ? '' : 'secondary'} onClick={() => setTab('lc')}>{t('dcLc')} ({lcs.length})</button>
      </div>
      {tab === 'pi' ? (
        <DataTable
          columns={[{ key: 'pi_no', label: t('dcPiNo') }, { key: 'doc_date', label: t('date'), render: (r) => day(r.doc_date) }, { key: 'description', label: t('dcDescription') }, { key: 'amount', label: t('dcAmount'), num: true }, { key: 'created_by_name', label: t('dcBy') }]}
          rows={pis}
          rowActions={(r) => (
            <>
              <button className="link" onClick={() => setDialog({ type: 'piview', id: r.id })}>{t('dcViewDoc')}</button>
              <PrintGate><button className="link" onClick={() => printPi(r.id)}>{t('print')}</button></PrintGate>
              {canDo(user, 'doc', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'pi', id: r.id })}>{t('edit')}</button>}
              {user.is_admin && <button className="link danger" onClick={() => setDialog({ type: 'delete', url: `/api/doc/pi/${r.id}`, name: r.pi_no })}>{t('delete')}</button>}
            </>
          )}
        />
      ) : (
        <>
          <p className="muted">{t('dcLcNote')}</p>
          <DataTable
            columns={[{ key: 'lc_no', label: 'LC No' }, { key: 'challan_no', label: t('dcChallan') }, { key: 'pi_no', label: 'PI' }, { key: 'buyer', label: t('buyer') }, { key: 'order_no', label: t('order') }, { key: 'fabric_type', label: 'F/T' }, ...LC_DATES(t), { key: 'created_by_name', label: t('dcBy') }]}
            rows={lcs}
            rowActions={(r) => lcActions(r)}
          />
        </>
      )}
      {dialog?.type === 'pi' && <PiForm party={party} id={dialog.id} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setTab('pi'); load(); }} />}
      {dialog?.type === 'piview' && <PiView id={dialog.id} co={co} print={print} onClose={() => setDialog(null)} />}
      {dialog?.type === 'lc' && <LcForm party={party} id={dialog.id} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.type === 'lcview' && <LcView id={dialog.id} co={co} print={print} onClose={() => setDialog(null)} />}
      {dialog?.type === 'delete' && <RemoveDialog url={dialog.url} name={dialog.name} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {layer}
    </section>
  );
}

const PI_TERMS = [['validity', 'dcValidity'], ['payment_terms', 'dcPayTerms'], ['interest', 'dcInterest'], ['advising_bank', 'dcAdvBank'], ['bank_address', 'dcBankAddr'], ['swift_code', 'dcSwift'], ['delivery', 'dcDelivery'], ['shipment', 'dcShipment'], ['bin_no', 'dcBin'], ['hs_code', 'dcHs']];

function PiForm({ party, id, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ doc_date: today(), description: '', quantity: '', price: '', remarks: '' });
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (id) { api('GET', `/api/doc/pi/${id}`).then((p) => { setInfo({ pi_no: p.pi_no, party: { name_en: p.party_name, address: p.party_address } }); setF({ ...p.data, doc_date: day(p.doc_date) }); }); return; }
    api('GET', `/api/doc/pi/preview?party_id=${party.id}`).then((p) => { setInfo(p); setF((x) => ({ ...x, ...p.defaults, pi_no: p.pi_no })); });
  }, [id, party.id]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const num = (v) => Number(String(v || '').replace(/,/g, ''));
  const amount = num(f.quantity) > 0 && f.price !== '' ? (Math.round(num(f.quantity) * num(f.price) * 100) / 100).toFixed(2) : '';
  async function save(e) {
    e.preventDefault(); setError('');
    try { if (id) await api('PUT', `/api/doc/pi/${id}`, f); else await api('POST', '/api/doc/pi', { ...f, party_id: party.id }); onSaved(); }
    catch (err) { setError(errMsg(err, t)); }
  }
  if (!info) return null;
  return (
    <Modal title={t('dcCreatePi')} onClose={onClose} xwide>
      <form onSubmit={save} className="job-form">
        <div className="grid4">
          <Field label={t('dcPiNo')} value={f.pi_no ?? info.pi_no} onChange={set('pi_no')} readOnly={!!id} className={id ? 'readonly' : ''} title={t('dcPiNoHint')} />
          <Field label={t('date')} type="date" value={f.doc_date} onChange={set('doc_date')} required />
          <label>{t('dcPartyName')}<Inp value={info.party.name_en} readOnly className="readonly" tabIndex={-1} /></label>
          <label>{t('dcAddress')}<Inp value={info.party.address || ''} readOnly className="readonly" tabIndex={-1} /></label>
        </div>
        <div className="grid4">
          <label style={{ gridColumn: 'span 2' }}>{t('dcDescription')}<Txt rows="2" value={f.description || ''} onChange={set('description')} required /></label>
          <Field label={t('dcQuantity')} value={f.quantity || ''} onChange={set('quantity')} />
          <Field label={t('dcUnitPrice')} value={f.price || ''} onChange={set('price')} />
          <label>{t('dcAmount')}<Inp value={amount || f.amount || ''} readOnly className="readonly" tabIndex={-1} /></label>
          <div style={{ gridColumn: 'span 3' }}><Field label={t('remarks')} value={f.remarks || ''} onChange={set('remarks')} /></div>
        </div>
        {!id && info.has_previous && <p className="muted">{t('dcCarried')}</p>}
        <div className="grid4">
          {PI_TERMS.map(([k, l]) => <Field key={k} label={t(l)} value={f[k] || ''} onChange={set(k)} />)}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function PiView({ id, co, print, onClose }) {
  const { t } = useI18n();
  const [pi, setPi] = useState(null);
  useEffect(() => { api('GET', `/api/doc/pi/${id}`).then(setPi); }, [id]);
  if (!pi) return null;
  return (
    <Modal title={`PI — ${pi.pi_no}`} onClose={onClose} wide>
      <div className="toolbar"><PrintGate><button onClick={() => print(<PiSheet co={co} pi={pi} />)}>{t('print')}</button></PrintGate></div>
      <dl className="view-list">
        <dt>{t('dcPiNo')}</dt><dd>{pi.pi_no}</dd><dt>{t('date')}</dt><dd>{day(pi.doc_date)}</dd>
        <dt>{t('dcPartyName')}</dt><dd>{pi.party_name}</dd><dt>{t('dcAddress')}</dt><dd>{pi.party_address}</dd>
        <dt>{t('dcDescription')}</dt><dd>{pi.data.description}</dd><dt>{t('dcQuantity')}</dt><dd>{pi.data.quantity}</dd><dt>{t('dcUnitPrice')}</dt><dd>{pi.data.price}</dd><dt>{t('dcAmount')}</dt><dd>{pi.data.amount}</dd>
        {PI_TERMS.map(([k, l]) => [<dt key={k + 't'}>{t(l)}</dt>, <dd key={k}>{pi.data[k]}</dd>])}
      </dl>
    </Modal>
  );
}

// A plain proforma invoice layout. The client's own printable design replaces it when supplied.
function PiSheet({ co, pi }) {
  const { lang } = useI18n();
  const L = (en, bn) => (lang === 'bn' ? bn : en);
  const d = pi.data;
  return (
    <article className="doc">
      <Head co={co} bank={false}><div className="doc-topline"><div><b>{L('PI No', 'পিআই নং')}: {pi.pi_no}</b></div><div /><div><b>{L('Date', 'তারিখ')}: {dmy(pi.doc_date)}</b></div></div></Head>
      <h2 style={{ textAlign: 'center', margin: '4mm 0' }}>{L('PROFORMA INVOICE', 'প্রফর্মা ইনভয়েস')}</h2>
      <p><b>{L('To', 'প্রতি')}:</b> {pi.party_name}<br />{pi.party_address}</p>
      <table>
        <thead><tr><th>{L('Description', 'বিবরণ')}</th><th>{L('Quantity', 'পরিমাণ')}</th><th>{L('Unit price (USD)', 'একক দাম (USD)')}</th><th>{L('Amount (USD)', 'মোট (USD)')}</th><th>{L('Remarks', 'মন্তব্য')}</th></tr></thead>
        <tbody><tr><td style={{ whiteSpace: 'pre-wrap' }}>{d.description}</td><td className="num">{d.quantity}</td><td className="num">{d.price}</td><td className="num">{d.amount}</td><td>{d.remarks}</td></tr></tbody>
      </table>
      <table style={{ marginTop: '4mm' }}>
        <tbody>
          {PI_TERMS.map(([k, l]) => d[k] ? <tr key={k}><th style={{ width: '32%' }}>{L(PI_EN[k], PI_BN[k])}</th><td>{d[k]}</td></tr> : null)}
        </tbody>
      </table>
      <p style={{ marginTop: '25mm' }}>{L('Authorized Signature', 'অনুমোদিত স্বাক্ষর')}</p>
    </article>
  );
}
const PI_EN = { validity: 'Validity', payment_terms: 'Payment Terms', interest: 'Interest', advising_bank: 'Advising Bank', bank_address: 'Bank Address', swift_code: 'Swift Code', delivery: 'Delivery', shipment: 'Shipment', bin_no: 'BIN No', hs_code: 'HS Code' };
const PI_BN = { validity: 'মেয়াদ', payment_terms: 'পেমেন্টের শর্ত', interest: 'সুদ', advising_bank: 'অ্যাডভাইজিং ব্যাংক', bank_address: 'ব্যাংকের ঠিকানা', swift_code: 'সুইফট কোড', delivery: 'ডেলিভারি', shipment: 'শিপমেন্ট', bin_no: 'বিআইএন নং', hs_code: 'এইচএস কোড' };
