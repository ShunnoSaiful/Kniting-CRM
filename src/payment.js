const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const round2 = (n) => Math.round(n * 100) / 100;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const METHODS = ['cash', 'account', 'cheque', 'lc'];
const SIDE = { receivable: 'received', payable: 'paid' };   // ledger side -> payment direction

function clean(input, partial) {
  const out = {};
  if (input.paid_on !== undefined || !partial) { if (!isDate(input.paid_on)) throw httpError(400, 'paid_on is required (YYYY-MM-DD)'); out.paid_on = input.paid_on; }
  if (input.method !== undefined || !partial) { if (!METHODS.includes(input.method)) throw httpError(400, 'method must be cash, account, cheque or lc'); out.method = input.method; }
  if (input.amount !== undefined || !partial) { if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero'); out.amount = Number(input.amount); }
  if (input.tds !== undefined) { const n = Number(input.tds === '' || input.tds == null ? 0 : input.tds); if (!Number.isFinite(n) || n < 0) throw httpError(400, 'TDS must be zero or more'); out.tds = n; }
  for (const f of ['money_received_no', 'note']) if (input[f] !== undefined) out[f] = text(input[f]);
  return out;
}

async function addPayment(actor, input) {
  if (!['received', 'paid'].includes(input.direction)) throw httpError(400, 'direction must be received or paid');
  if (!Number(input.party_id)) throw httpError(400, 'party is required');
  const p = { ...clean(input, false), party_id: Number(input.party_id), direction: input.direction };
  return tx(async (c) => {
    const { rows: [party] } = await c.query('SELECT id FROM party WHERE id = $1 AND deleted_at IS NULL', [p.party_id]);
    if (!party) throw httpError(404, 'party not found');
    const cols = Object.keys(p);
    const { rows: [row] } = await c.query(`INSERT INTO payment (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING id`, [...cols.map((k) => p[k]), actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'payment', rowId: row.id, action: 'create', newValues: p });
    return row.id;
  });
}

async function updatePayment(actor, id, input) {
  const patch = clean(input, true);
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM payment WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'payment not found');
    const cmp = { ...before, amount: Number(before.amount), paid_on: new Intl.DateTimeFormat('en-CA').format(before.paid_on) };
    const { oldValues, newValues, changed } = diff(cmp, patch);
    if (!changed) return id;
    const cols = Object.keys(newValues);
    await c.query(`UPDATE payment SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newValues[k]), actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'payment', rowId: id, action: 'update', oldValues, newValues });
    return id;
  });
}

async function deletePayment(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [p] } = await c.query('SELECT id FROM payment WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!p) throw httpError(404, 'payment not found');
    await c.query('UPDATE payment SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'payment', rowId: id, action: 'delete', reason });
  });
}

async function getPayment(id) {
  const { rows: [r] } = await pool.query(`SELECT id, party_id, direction FROM payment WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return r;
}

// One party's ledger on one side: opening balance, then bills and payments in date order, running balance = billed - paid.
// Positive = owed; negative = an advance. Anything dated before the opening date is already inside the opening balance.
async function ledger(side, partyId) {
  const dir = SIDE[side];
  if (!dir) throw httpError(400, 'unknown side');
  const { rows: [party] } = await pool.query(
    `SELECT id, name_en, name_bn, opening_${side}::float8 AS opening, to_char(opening_as_of, 'YYYY-MM-DD') AS as_of FROM party WHERE id = $1 AND deleted_at IS NULL`, [partyId]);
  if (!party) throw httpError(404, 'party not found');
  const since = party.as_of || '0001-01-01';
  const { rows: bills } = await pool.query(
    `SELECT b.id, b.bill_no AS ref, to_char(c.doc_date, 'YYYY-MM-DD') AS date, t.total::float8 AS amount
       FROM bill b JOIN challan c ON c.id = b.challan_id JOIN bill_total t ON t.bill_id = b.id
      WHERE b.party_id = $1 AND b.side = $2 AND b.status = 'active' AND c.deleted_at IS NULL AND c.doc_date >= $3`, [partyId, side, since]);
  const { rows: pays } = await pool.query(
    `SELECT id, money_received_no AS ref, to_char(paid_on, 'YYYY-MM-DD') AS date, method, amount::float8 AS amount, tds::float8 AS tds, note
       FROM payment WHERE party_id = $1 AND direction = $2 AND deleted_at IS NULL AND paid_on >= $3`, [partyId, dir, since]);
  const items = [
    ...bills.map((b) => ({ type: 'bill', id: b.id, date: b.date, ref: b.ref, debit: b.amount, credit: 0 })),
    ...pays.map((p) => ({ type: 'payment', id: p.id, date: p.date, ref: p.ref, method: p.method, note: p.note, tds: p.tds, amount: p.amount, debit: 0, credit: round2(p.amount + p.tds) })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'bill' ? -1 : 1) || a.id - b.id);
  let bal = party.opening;
  const rows = items.map((i) => { bal = round2(bal + i.debit - i.credit); return { ...i, balance: bal }; });
  return { party: { id: party.id, name_en: party.name_en, name_bn: party.name_bn }, side, opening: party.opening, rows, totals: { billed: round2(rows.reduce((a, r) => a + r.debit, 0)), paid: round2(rows.reduce((a, r) => a + r.credit, 0)), balance: bal } };
}

// Every party that has a balance, billed or paid on this side.
async function balances(side) {
  const dir = SIDE[side];
  if (!dir) throw httpError(400, 'unknown side');
  const { rows } = await pool.query(
    `SELECT p.id, p.name_en, p.name_bn FROM party p WHERE p.deleted_at IS NULL AND (p.opening_${side} > 0
        OR EXISTS (SELECT 1 FROM bill b WHERE b.party_id = p.id AND b.side = $1 AND b.status = 'active')
        OR EXISTS (SELECT 1 FROM payment y WHERE y.party_id = p.id AND y.direction = $2 AND y.deleted_at IS NULL)) ORDER BY p.name_en`, [side, dir]);
  const out = [];
  for (const p of rows) { const l = await ledger(side, p.id); out.push({ id: p.id, name_en: p.name_en, name_bn: p.name_bn, opening: l.opening, billed: l.totals.billed, paid: l.totals.paid, balance: l.totals.balance }); }
  const sum = (k) => round2(out.reduce((a, r) => a + r[k], 0));
  return { rows: out, totals: { opening: sum('opening'), billed: sum('billed'), paid: sum('paid'), balance: sum('balance') } };
}

// Sub-Contract Yarn Report: yarn delivered to sub-contractors, from the Yarn Delivery challans.
async function yarnReport(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) throw httpError(400, 'month must look like 2026-12');
  const { rows } = await pool.query(
    `SELECT to_char(c.doc_date, 'YYYY-MM-DD') AS date, c.challan_no, p.name_en AS party_name_en, j.job_id AS job_code, m.bag_ctn, m.delivery_qty::float8 AS qty
       FROM yarn_movement m JOIN challan c ON c.id = m.challan_id JOIN party p ON p.id = c.party_id JOIN job j ON j.id = m.job_id
      WHERE c.kind = 'yarn_delivery' AND c.deleted_at IS NULL AND to_char(c.doc_date, 'YYYY-MM') = $1 ORDER BY c.doc_date, c.id, m.position`, [month]);
  return { month, rows, total: Math.round(rows.reduce((a, r) => a + r.qty, 0) * 1000) / 1000 };
}

// The Bill / Bill Report data table: one row per bill line (challan line), payments as their own rows, with Total Received and a
// running Balance per party, starting from the opening balance. Rows carry the Job's buyer, order and fabric type.
async function billTable(side, { partyId, q } = {}) {
  const dir = SIDE[side];
  if (!dir) throw httpError(400, 'unknown side');
  let ids;
  if (partyId) ids = [Number(partyId)];
  else ids = (await balances(side)).rows.map((r) => r.id);
  const out = [];
  for (const pid of ids) {
    const { rows: [party] } = await pool.query(`SELECT id, name_en, name_bn, opening_${side}::float8 AS opening, to_char(opening_as_of, 'YYYY-MM-DD') AS as_of FROM party WHERE id = $1 AND deleted_at IS NULL`, [pid]);
    if (!party) continue;
    const since = party.as_of || '0001-01-01';
    const { rows: lines } = await pool.query(
      `SELECT b.id AS bill_id, b.bill_no, c.id AS challan_id, to_char(c.doc_date, 'YYYY-MM-DD') AS date, coalesce(c.challan_no, c.external_challan_no) AS c_no, c.external_challan_no,
              j.job_id AS job_code, j.buyer, j.order_no, j.fabric_type, m.qty::float8 AS qty, m.rate::float8 AS rate, round(m.rate * m.qty, 2)::float8 AS amount, m.position
         FROM bill b JOIN challan c ON c.id = b.challan_id JOIN fabrics_movement m ON m.challan_id = c.id JOIN job j ON j.id = m.job_id
        WHERE b.party_id = $1 AND b.side = $2 AND b.status = 'active' AND c.deleted_at IS NULL AND c.doc_date >= $3
       UNION ALL
       SELECT b.id, b.bill_no, c.id, to_char(c.doc_date, 'YYYY-MM-DD'), c.challan_no, c.external_challan_no,
              'Wastage', NULL, NULL, w.description, w.qty::float8, w.rate::float8, round(w.rate * w.qty, 2)::float8, 1000 + w.position
         FROM bill b JOIN challan c ON c.id = b.challan_id JOIN wastage_line w ON w.challan_id = c.id
        WHERE b.party_id = $1 AND b.side = $2 AND b.status = 'active' AND c.deleted_at IS NULL AND c.doc_date >= $3`, [pid, side, since]);
    const { rows: pays } = await pool.query(
      `SELECT id, to_char(paid_on, 'YYYY-MM-DD') AS date, money_received_no, method, amount::float8 AS amount, tds::float8 AS tds FROM payment WHERE party_id = $1 AND direction = $2 AND deleted_at IS NULL AND paid_on >= $3`, [pid, dir, since]);
    const ev = [
      ...lines.map((l) => ({ ...l, type: 'bill', ord: 0 })),
      ...pays.map((y) => ({ ...y, type: 'payment', ord: 1 })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.ord - b.ord || (a.bill_id || a.id) - (b.bill_id || b.id) || (a.position || 0) - (b.position || 0));
    let bal = party.opening, totalReceived = 0, sl = 0;
    if (party.opening) out.push({ key: `o${pid}`, type: 'opening', party_id: pid, party_name_en: party.name_en, party_name_bn: party.name_bn, sl: null, balance: round2(bal) });
    for (const e of ev) {
      sl += 1;
      if (e.type === 'bill') { bal = round2(bal + e.amount); out.push({ key: `b${e.bill_id}-${e.position}`, type: 'bill', sl, party_id: pid, party_name_en: party.name_en, party_name_bn: party.name_bn, date: e.date, bill_id: e.bill_id, bill_no: e.bill_no, challan_id: e.challan_id, c_no: e.c_no, job_code: e.job_code, buyer: e.buyer, order_no: e.order_no, fabric_type: e.fabric_type, qty: e.qty, rate: e.rate, amount: e.amount, balance: bal }); }
      else { bal = round2(bal - e.amount - e.tds); totalReceived = round2(totalReceived + e.amount); out.push({ key: `p${e.id}`, type: 'payment', sl, party_id: pid, party_name_en: party.name_en, party_name_bn: party.name_bn, date: e.date, payment_id: e.id, money_received_no: e.money_received_no, method: e.method, received: e.amount, tds: e.tds, total_received: totalReceived, balance: bal }); }
    }
  }
  const needle = q ? String(q).trim().toLowerCase() : '';
  const rows = needle ? out.filter((r) => r.type === 'opening' || [r.bill_no, r.c_no, r.job_code, r.buyer, r.order_no, r.fabric_type, r.party_name_en, r.party_name_bn, r.money_received_no].some((v) => v && String(v).toLowerCase().includes(needle))) : out;
  return { rows };
}

module.exports = { billTable, addPayment, updatePayment, deletePayment, getPayment, ledger, balances, yarnReport };
