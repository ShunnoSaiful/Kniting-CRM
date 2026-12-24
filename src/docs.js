const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const { nextSerial } = require('./numbering');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));

// Which form fields each section keeps, and which one is the list's Description.
const SECTIONS = {
  profile: { fields: ['serial_no', 'machine_type', 'fabric_type', 'qty', 'lycra', 'dia', 'gauge', 'feeder', 'capacity', 'brand', 'name', 'position', 'contact'], describe: (d) => [d.name, d.machine_type, d.brand].filter(Boolean).join(' - ') || d.serial_no },
  quotation: { fields: ['serial_no', 'category', 'description', 'gauge', 'yarn_category', 'yarn_sub_category', 'remarks', 'price'], describe: (d) => [d.category, d.description].filter(Boolean).join(' - ') },
  notice: { fields: ['name', 'description'], describe: (d) => d.name || d.description },
};
const PI_FIELDS = ['description', 'quantity', 'price', 'amount', 'remarks', 'validity', 'payment_terms', 'interest', 'advising_bank', 'bank_address', 'swift_code', 'delivery', 'shipment', 'bin_no', 'hs_code'];
const PI_KEEP = ['validity', 'payment_terms', 'interest', 'advising_bank', 'bank_address', 'swift_code', 'delivery', 'shipment', 'bin_no', 'hs_code'];

function pickData(section, input) {
  const spec = SECTIONS[section];
  const data = {};
  for (const f of spec.fields) data[f] = text(input[f]);
  if (section === 'profile') {
    // Name, Position and Contact number are entered once; the machine fields can be entered many times.
    const MF = ['serial_no', 'machine_type', 'fabric_type', 'qty', 'lycra', 'dia', 'gauge', 'feeder', 'capacity', 'brand'];
    const machines = (Array.isArray(input.machines) ? input.machines : []).map((m) => Object.fromEntries(MF.map((k) => [k, text(m && m[k])]))).filter((m) => MF.some((k) => m[k]));
    if (machines.length) { data.machines = machines; for (const k of MF) data[k] = machines[0][k]; }
    else if (MF.some((k) => data[k])) data.machines = [Object.fromEntries(MF.map((k) => [k, data[k]]))];
    delete data.people;
  }
  if (section === 'notice' && !data.name) throw httpError(400, 'name is required');
  if (section === 'notice' && !data.description) throw httpError(400, 'description is required');
  if (section === 'quotation' && !data.description) throw httpError(400, 'description is required');
  if (section === 'profile' && !(data.name || data.machine_type)) throw httpError(400, 'name or machine type is required');
  return data;
}

async function listRecords(section) {
  if (!SECTIONS[section]) throw httpError(404, 'unknown section');
  const { rows } = await pool.query(
    `SELECT r.id, r.description, to_char(r.doc_date, 'YYYY-MM-DD') AS doc_date, to_char(r.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_at, u.full_name AS created_by_name
       FROM doc_record r LEFT JOIN app_user u ON u.id = r.created_by
      WHERE r.section = $1 AND r.deleted_at IS NULL ORDER BY r.created_at DESC, r.id DESC`, [section]);
  return rows;
}
async function getRecord(section, id) {
  const { rows: [r] } = await pool.query(
    `SELECT r.id, r.section, r.description, r.data, to_char(r.doc_date, 'YYYY-MM-DD') AS doc_date, to_char(r.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_at, u.full_name AS created_by_name FROM doc_record r LEFT JOIN app_user u ON u.id = r.created_by
      WHERE r.id = $1 AND r.section = $2 AND r.deleted_at IS NULL`, [id, section]);
  if (!r) throw httpError(404, 'not found');
  return r;
}
// The whole price list, for the quotation print: every row, in serial order.
async function quotationRows() {
  const { rows } = await pool.query(`SELECT id, data FROM doc_record WHERE section = 'quotation' AND deleted_at IS NULL ORDER BY id`);
  return rows.map((r) => ({ id: Number(r.id), ...r.data }));
}
async function createRecord(actor, section, input) {
  if (!SECTIONS[section]) throw httpError(404, 'unknown section');
  const data = pickData(section, input);
  const docDate = section === 'notice' ? input.doc_date : null;
  if (section === 'notice' && !isDate(docDate)) throw httpError(400, 'date is required');
  return tx(async (c) => {
    const { rows: [r] } = await c.query(
      `INSERT INTO doc_record (section, description, doc_date, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$5) RETURNING id`,
      [section, SECTIONS[section].describe(data), docDate, data, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'doc_record', rowId: r.id, action: 'create', newValues: { section, ...data } });
    return Number(r.id);
  });
}
async function updateRecord(actor, section, id, input) {
  const before = await getRecord(section, id);
  const data = pickData(section, input);
  const docDate = section === 'notice' ? input.doc_date : null;
  if (section === 'notice' && !isDate(docDate)) throw httpError(400, 'date is required');
  return tx(async (c) => {
    await c.query(`UPDATE doc_record SET description = $2, doc_date = $3, data = $4, updated_at = now(), updated_by = $5 WHERE id = $1`,
      [id, SECTIONS[section].describe(data), docDate, data, actor.id]);
    const d = diff(before.data, data);
    if (d.changed) await writeAudit(c, { userId: actor.id, table: 'doc_record', rowId: id, action: 'update', oldValues: d.oldValues, newValues: d.newValues });
  });
}
async function deleteRecord(actor, section, id, reason) {
  const before = await getRecord(section, id);
  await tx(async (c) => {
    await c.query(`UPDATE doc_record SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'doc_record', rowId: id, action: 'delete', oldValues: before.data, reason: text(reason) });
  });
}

// ---- Uploaded files (Company Doc, LC Doc source PDF). Pictures and PDFs only, sniffed by their first bytes.
const MAX_BYTES = 10 * 1024 * 1024;
function decodeUpload(dataUrl, allowed) {
  const m = /^data:([a-z\/+.-]+);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpError(400, 'file is not valid');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw httpError(400, 'file is empty');
  if (buf.length > MAX_BYTES) throw httpError(400, 'file is larger than 10 MB');
  let mime = null;
  if (buf.slice(0, 5).toString('latin1') === '%PDF-') mime = 'application/pdf';
  else if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) mime = 'image/png';
  else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) mime = 'image/jpeg';
  if (!mime || !allowed.includes(mime)) throw httpError(400, 'only ' + allowed.map((x) => x.split('/')[1].toUpperCase()).join(', ') + ' files are accepted');
  return { buf, mime };
}
const cleanName = (n) => (String(n || 'file').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 120) || 'file');

async function listFiles() {
  const { rows } = await pool.query(
    `SELECT f.id, f.description, f.file_name, f.mime, to_char(f.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_at, u.full_name AS created_by_name FROM doc_file f LEFT JOIN app_user u ON u.id = f.created_by
      WHERE f.deleted_at IS NULL ORDER BY f.created_at DESC, f.id DESC`);
  return rows;
}
async function addFile(actor, input) {
  const { buf, mime } = decodeUpload(input.file, ['application/pdf', 'image/png', 'image/jpeg']);
  const name = cleanName(input.file_name);
  const description = text(input.description) || name;
  return tx(async (c) => {
    const { rows: [r] } = await c.query(`INSERT INTO doc_file (description, file_name, mime, content, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [description, name, mime, buf, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'doc_file', rowId: r.id, action: 'create', newValues: { description, file_name: name, bytes: buf.length } });
    return Number(r.id);
  });
}
async function getFile(id) {
  const { rows: [f] } = await pool.query(`SELECT mime, content, file_name FROM doc_file WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!f) throw httpError(404, 'not found');
  return f;
}
async function deleteFile(actor, id, reason) {
  const { rows: [f] } = await pool.query(`SELECT description FROM doc_file WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!f) throw httpError(404, 'not found');
  await tx(async (c) => {
    await c.query(`UPDATE doc_file SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'doc_file', rowId: id, action: 'delete', oldValues: { description: f.description }, reason: text(reason) });
  });
}

// ---- LC documents (the user's PDF and the five facts the generated pages need).
const LC_FIELDS = ['lc_no', 'lc_date', 'contract_nos', 'tenor_days', 'bill_date', 'issuing_bank_name', 'issuing_bank_address', 'issuing_bank_swift', 'issuing_bank_bin',
  'applicant_name', 'applicant_address', 'applicant_bin', 'applicant_tin', 'beneficiary_bin', 'irc_no', 'hs_code', 'our_bank_name', 'our_bank_address', 'our_bank_swift', 'our_bank_account', 'gross_weight',
  'lc_open_date', 'lc_acceptance_date', 'maturity_date', 'notify_1', 'notify_2', 'place_loading', 'place_delivery', 'carrier', 'vehicle_no', 'total_carton'];
const lcData = (input) => Object.fromEntries(LC_FIELDS.map((k) => [k, text(input[k])]));

async function listLc(partyId) {
  const { rows } = await pool.query(
    `SELECT l.id, l.party_id, p.name_en AS party_name, l.description, l.file_name, l.m_dia, l.f_dia, l.fabric_type, l.buyer, l.order_no, l.challan_no, l.data->>'lc_no' AS lc_no, l.data->>'lc_open_date' AS lc_open_date, l.data->>'lc_acceptance_date' AS lc_acceptance_date, l.data->>'maturity_date' AS maturity_date,
            CASE WHEN nullif(l.data->>'maturity_date', '') IS NULL THEN '' WHEN (l.data->>'maturity_date')::date >= (now() AT TIME ZONE 'Asia/Dhaka')::date THEN 'pending' ELSE 'matured' END AS maturity_status,
            pi.pi_no, to_char(l.doc_date, 'YYYY-MM-DD') AS doc_date, to_char(l.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_at, u.full_name AS created_by_name
       FROM lc_doc l JOIN party p ON p.id = l.party_id LEFT JOIN proforma_invoice pi ON pi.id = l.pi_id LEFT JOIN app_user u ON u.id = l.created_by
      WHERE ($1::bigint IS NULL OR l.party_id = $1) AND l.deleted_at IS NULL
      ORDER BY CASE WHEN nullif(l.data->>'maturity_date', '') IS NULL THEN 1 WHEN (l.data->>'maturity_date')::date >= (now() AT TIME ZONE 'Asia/Dhaka')::date THEN 0 ELSE 2 END,
               nullif(l.data->>'maturity_date', '')::date, l.created_at DESC, l.id DESC`, [partyId || null]);
  return rows;
}
// The whole set's data: the record, its PI and the party, ready for the pages to be drawn.
async function getLc(id, co = null) {
  const { rows: [l] } = await pool.query(
    `SELECT l.id, l.party_id, l.description, l.file_name, l.m_dia, l.f_dia, l.fabric_type, l.buyer, l.order_no, l.pi_id, l.challan_no, l.data, to_char(l.doc_date, 'YYYY-MM-DD') AS doc_date,
            p.name_en AS party_name, p.address AS party_address
       FROM lc_doc l JOIN party p ON p.id = l.party_id WHERE l.id = $1 AND l.deleted_at IS NULL`, [id]);
  if (!l) throw httpError(404, 'not found');
  const out = { ...l, pi: l.pi_id ? await getPi(l.pi_id) : null };
  if (co) out.pages = require('./lcset').buildSet(out, co);
  return out;
}
// What the form starts with: the party's latest LC set (banks, BIN numbers and so on carry over), or nothing.
async function lcDefaults(partyId) {
  const { rows: [l] } = await pool.query(`SELECT data FROM lc_doc WHERE party_id = $1 AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, [partyId]);
  const p = await partyOrThrow(partyId);
  const d = l ? { ...l.data } : {};
  delete d.lc_no; delete d.lc_open_date; delete d.lc_acceptance_date; delete d.maturity_date; delete d.lc_date; delete d.vehicle_no; delete d.bill_date; delete d.total_carton;
  return { applicant_name: p.name_en, applicant_address: p.address || '', notify_2: [p.name_en, p.address].filter(Boolean).join('\n'), ...Object.fromEntries(Object.entries(d).filter(([, v]) => v)) };
}
async function addLc(actor, partyId, input) {
  const { buf } = decodeUpload(input.file, ['application/pdf']);
  await partyOrThrow(partyId);
  const name = cleanName(input.file_name);
  const v = { m_dia: text(input.m_dia), f_dia: text(input.f_dia), fabric_type: text(input.fabric_type), buyer: text(input.buyer), order_no: text(input.order_no) };
  const data = lcData(input);
  if (!data.lc_no) throw httpError(400, 'LC number is required');
  const docDate = isDate(input.doc_date) ? input.doc_date : null;
  if (!docDate) throw httpError(400, 'date is required');
  const piId = input.pi_id ? Number(input.pi_id) : null;
  if (piId) {
    const { rows: [pi] } = await pool.query(`SELECT 1 FROM proforma_invoice WHERE id = $1 AND party_id = $2 AND deleted_at IS NULL`, [piId, partyId]);
    if (!pi) throw httpError(400, 'that PI does not belong to this party');
  }
  const description = text(input.description) || `LC ${data.lc_no}`;
  const short = await shortName();
  return tx(async (c) => {
    // The Delivery Challan number runs on its own serial each year: GWFL/DC/7/2026.
    const year = Number(docDate.slice(0, 4));
    const serial = await nextSerial(c, 'lc_challan', String(year));
    const challanNo = text(input.challan_no) || `${short}/DC/${serial}/${year}`;
    const { rows: [r] } = await c.query(
      `INSERT INTO lc_doc (party_id, description, file_name, content, m_dia, f_dia, fabric_type, buyer, order_no, pi_id, doc_date, challan_no, challan_serial, data, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [partyId, description, name, buf, v.m_dia, v.f_dia, v.fabric_type, v.buyer, v.order_no, piId, docDate, challanNo, serial, data, actor.id]);
    await ensureFolder(c, actor, partyId);
    await writeAudit(c, { userId: actor.id, table: 'lc_doc', rowId: r.id, action: 'create', newValues: { party_id: partyId, description, file_name: name, pi_id: piId, doc_date: docDate, challan_no: challanNo, ...v, ...data } });
    return Number(r.id);
  });
}
async function updateLc(actor, id, input) {
  const before = await getLc(id);
  const v = { m_dia: text(input.m_dia), f_dia: text(input.f_dia), fabric_type: text(input.fabric_type), buyer: text(input.buyer), order_no: text(input.order_no) };
  const data = lcData(input);
  if (!data.lc_no) throw httpError(400, 'LC number is required');
  if (!isDate(input.doc_date)) throw httpError(400, 'date is required');
  const piId = input.pi_id ? Number(input.pi_id) : null;
  if (piId) {
    const { rows: [pi] } = await pool.query(`SELECT 1 FROM proforma_invoice WHERE id = $1 AND party_id = $2 AND deleted_at IS NULL`, [piId, before.party_id]);
    if (!pi) throw httpError(400, 'that PI does not belong to this party');
  }
  const challanNo = text(input.challan_no) || before.challan_no;
  await tx(async (c) => {
    await c.query(`UPDATE lc_doc SET m_dia=$2, f_dia=$3, fabric_type=$4, buyer=$5, order_no=$6, pi_id=$7, doc_date=$8, challan_no=$9, data=$10, updated_at=now(), updated_by=$11 WHERE id=$1`,
      [id, v.m_dia, v.f_dia, v.fabric_type, v.buyer, v.order_no, piId, input.doc_date, challanNo, data, actor.id]);
    const d = diff({ ...before.data, ...Object.fromEntries(['m_dia', 'f_dia', 'fabric_type', 'buyer', 'order_no', 'doc_date', 'challan_no'].map((k) => [k, before[k]])) },
      { ...data, ...v, doc_date: input.doc_date, challan_no: challanNo });
    if (d.changed) await writeAudit(c, { userId: actor.id, table: 'lc_doc', rowId: id, action: 'update', oldValues: d.oldValues, newValues: d.newValues });
  });
}
async function getLcFile(id) {
  const { rows: [f] } = await pool.query(`SELECT content, file_name FROM lc_doc WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!f) throw httpError(404, 'not found');
  return { ...f, mime: 'application/pdf' };
}
async function deleteLc(actor, id, reason) {
  const { rows: [f] } = await pool.query(`SELECT description, party_id FROM lc_doc WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!f) throw httpError(404, 'not found');
  await tx(async (c) => {
    await c.query(`UPDATE lc_doc SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'lc_doc', rowId: id, action: 'delete', oldValues: { description: f.description, party_id: f.party_id }, reason: text(reason) });
  });
}

// ---- Proforma invoices
async function partyOrThrow(id) {
  const { rows: [p] } = await pool.query(`SELECT id, name_en, name_bn, address, phone FROM party WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!p) throw httpError(404, 'party not found');
  return p;
}
async function shortName() {
  const { rows } = await pool.query(`SELECT key, value FROM app_setting WHERE key IN ('company_short_name','company_name')`);
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  if (text(m.company_short_name)) return text(m.company_short_name).toUpperCase();
  const initials = String(m.company_name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase();
  return initials || 'PI';
}
// Short company name + first letter of the party name + serial + year, e.g. GWFL-S/01/2026.
function formatPi(short, partyName, serial, year) {
  const letter = (String(partyName).trim().match(/\p{L}/u) || ['X'])[0].toUpperCase();
  return `${short}-${letter}/${String(serial).padStart(2, '0')}/${year}`;
}
const yearNow = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric' }).format(new Date()));

// What the form shows before saving: the number it expects, the party's details, and the last PI's terms.
async function piPreview(partyId) {
  const p = await partyOrThrow(partyId);
  const year = yearNow();
  const { rows: [c] } = await pool.query(`SELECT last_value FROM counter WHERE series = 'pi' AND period = $1`, [String(year)]);
  const { rows: [last] } = await pool.query(`SELECT data FROM proforma_invoice WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1`);
  const defaults = {};
  if (last) for (const k of PI_KEEP) defaults[k] = last.data[k] || '';
  return { pi_no: formatPi(await shortName(), p.name_en, (c ? c.last_value : 0) + 1, year), party: p, defaults, has_previous: !!last };
}
function piData(input) {
  const d = {};
  for (const f of PI_FIELDS) d[f] = text(input[f]);
  if (!d.description) throw httpError(400, 'description is required');
  for (const f of ['quantity', 'price']) if (d[f] != null && !(Number(String(d[f]).replace(/,/g, '')) >= 0)) throw httpError(400, `${f} must be a number`);
  const q = Number(String(d.quantity || '').replace(/,/g, '')), pr = Number(String(d.price || '').replace(/,/g, ''));
  if (q > 0 && pr >= 0 && d.quantity && d.price) d.amount = (Math.round(q * pr * 100) / 100).toFixed(2);
  return d;
}
async function listPi(partyId) {
  const { rows } = await pool.query(
    `SELECT p.id, p.party_id, pa.name_en AS party_name, p.pi_no, to_char(p.doc_date, 'YYYY-MM-DD') AS doc_date, p.data->>'description' AS description, p.data->>'amount' AS amount, to_char(p.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_at, u.full_name AS created_by_name
       FROM proforma_invoice p JOIN party pa ON pa.id = p.party_id LEFT JOIN app_user u ON u.id = p.created_by WHERE ($1::bigint IS NULL OR p.party_id = $1) AND p.deleted_at IS NULL ORDER BY p.id DESC`, [partyId || null]);
  return rows;
}
async function getPi(id) {
  const { rows: [r] } = await pool.query(
    `SELECT p.id, p.party_id, p.pi_no, p.data, to_char(p.doc_date, 'YYYY-MM-DD') AS doc_date, pa.name_en AS party_name, pa.name_bn AS party_name_bn, pa.address AS party_address, u.full_name AS created_by_name
       FROM proforma_invoice p JOIN party pa ON pa.id = p.party_id LEFT JOIN app_user u ON u.id = p.created_by WHERE p.id = $1 AND p.deleted_at IS NULL`, [id]);
  if (!r) throw httpError(404, 'not found');
  return r;
}
async function createPi(actor, partyId, input) {
  if (!isDate(input.doc_date)) throw httpError(400, 'date is required');
  const p = await partyOrThrow(partyId);
  const data = piData(input);
  const short = await shortName();
  return tx(async (c) => {
    const year = Number(input.doc_date.slice(0, 4));
    const serial = await nextSerial(c, 'pi', String(year));
    // The number is made here. The form shows it as an editable box because the letter rule may need a hand-fix.
    const piNo = text(input.pi_no) || formatPi(short, p.name_en, serial, year);
    const dup = await c.query(`SELECT 1 FROM proforma_invoice WHERE pi_no = $1`, [piNo]);
    if (dup.rowCount) throw httpError(409, `PI number ${piNo} already exists`);
    const { rows: [r] } = await c.query(
      `INSERT INTO proforma_invoice (party_id, pi_no, pi_year, pi_serial, doc_date, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
      [partyId, piNo, year, serial, input.doc_date, data, actor.id]);
    await ensureFolder(c, actor, p.id);
    await writeAudit(c, { userId: actor.id, table: 'proforma_invoice', rowId: r.id, action: 'create', newValues: { pi_no: piNo, party_id: partyId, doc_date: input.doc_date, ...data } });
    return Number(r.id);
  });
}
async function updatePi(actor, id, input) {
  const before = await getPi(id);
  if (!isDate(input.doc_date)) throw httpError(400, 'date is required');
  const data = piData(input);
  await tx(async (c) => {
    await c.query(`UPDATE proforma_invoice SET doc_date = $2, data = $3, updated_at = now(), updated_by = $4 WHERE id = $1`, [id, input.doc_date, data, actor.id]);
    const d = diff({ ...before.data, doc_date: String(before.doc_date) }, { ...data, doc_date: input.doc_date });
    if (d.changed) await writeAudit(c, { userId: actor.id, table: 'proforma_invoice', rowId: id, action: 'update', oldValues: d.oldValues, newValues: d.newValues });
  });
}
async function deletePi(actor, id, reason) {
  const before = await getPi(id);
  await tx(async (c) => {
    await c.query(`UPDATE proforma_invoice SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'proforma_invoice', rowId: id, action: 'delete', oldValues: { pi_no: before.pi_no, ...before.data }, reason: text(reason) });
  });
}
// Party folders: every party, with how many PIs and LC docs each holds.
async function folders() {
  const { rows } = await pool.query(
    `SELECT p.id, p.name_en, p.name_bn,
            (SELECT count(*) FROM proforma_invoice x WHERE x.party_id = p.id AND x.deleted_at IS NULL)::int AS pi_count,
            (SELECT count(*) FROM lc_doc l WHERE l.party_id = p.id AND l.deleted_at IS NULL)::int AS lc_count
       FROM lc_folder f JOIN party p ON p.id = f.party_id WHERE p.deleted_at IS NULL AND p.active ORDER BY lower(p.name_en)`);
  return rows;
}
// Folders are made on purpose: by Create Folder, or by making a PI / LC inside the party.
async function ensureFolder(c, actor, partyId) {
  await c.query('INSERT INTO lc_folder (party_id, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING', [partyId, actor.id]);
}
async function createFolder(actor, partyId) {
  await partyOrThrow(partyId);
  await tx(async (c) => ensureFolder(c, actor, partyId));
}

module.exports = { createFolder, listRecords, getRecord, createRecord, updateRecord, deleteRecord, quotationRows, listFiles, addFile, getFile, deleteFile, listLc, getLc, lcDefaults, updateLc, addLc, getLcFile, deleteLc, piPreview, listPi, getPi, createPi, updatePi, deletePi, folders, partyOrThrow };
