const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const numbering = require('./numbering');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));

function clean(input) {
  const out = { name: text(input.name), received_by: text(input.received_by), receiver_contact: text(input.receiver_contact), remarks: text(input.remarks) };
  if (!isDate(input.doc_date)) throw httpError(400, 'date is required');
  out.doc_date = input.doc_date;
  if (!out.name) throw httpError(400, 'name is required');
  if (!Array.isArray(input.lines) || !input.lines.length) throw httpError(400, 'add at least one item');
  out.lines = input.lines.map((l, i) => {
    const description = text(l.description);
    const qty = Number(l.qty), rate = Number(l.rate === '' || l.rate == null ? 0 : l.rate);
    if (!description) throw httpError(400, `item ${i + 1}: description is required`);
    if (!(qty > 0)) throw httpError(400, `item ${i + 1}: quantity must be more than zero`);
    if (!(rate >= 0)) throw httpError(400, `item ${i + 1}: rate cannot be negative`);
    return { description, bag_roll: text(l.bag_roll), qty, rate };
  });
  return out;
}

// The bill goes to a party of the same name. A name seen for the first time becomes a new party (audited), so the bill and its payments work like any other.
async function partyForName(c, actor, name) {
  const { rows: [p] } = await c.query(`SELECT id FROM party WHERE deleted_at IS NULL AND (lower(name_en) = lower($1) OR lower(name_bn) = lower($1)) ORDER BY id LIMIT 1`, [name]);
  if (p) return Number(p.id);
  const { rows: [n] } = await c.query(`INSERT INTO party (name_en, created_by, updated_by) VALUES ($1, $2, $2) RETURNING id`, [name, actor.id]);
  await writeAudit(c, { userId: actor.id, table: 'party', rowId: n.id, action: 'create', newValues: { name_en: name, via: 'wastage delivery' } });
  return Number(n.id);
}

async function writeLines(c, id, lines) {
  await c.query('DELETE FROM wastage_line WHERE challan_id = $1', [id]);
  for (const [i, l] of lines.entries()) await c.query('INSERT INTO wastage_line (challan_id, position, description, bag_roll, qty, rate) VALUES ($1,$2,$3,$4,$5,$6)', [id, i + 1, l.description, l.bag_roll, l.qty, l.rate]);
}

async function createWastage(actor, input) {
  const p = clean(input);
  let id;
  await tx(async (c) => {
    const enteredAt = new Date();
    const partyId = await partyForName(c, actor, p.name);
    const challanNo = await numbering.nextChallanNo(c, enteredAt);
    const { rows: [row] } = await c.query(
      `INSERT INTO challan (kind, challan_no, doc_date, entered_at, party_id, remarks, received_by, receiver_contact, bill_type, created_by, updated_by)
       VALUES ('wastage_delivery',$1,$2,$3,$4,$5,$6,$7,'bill',$8,$8) RETURNING id`, [challanNo, p.doc_date, enteredAt, partyId, p.remarks, p.received_by, p.receiver_contact, actor.id]);
    id = row.id;
    await writeLines(c, id, p.lines);
    const billNo = await numbering.nextBillId(c, enteredAt);
    const { rows: [b] } = await c.query(`INSERT INTO bill (bill_no, challan_id, party_id, side, created_by) VALUES ($1,$2,$3,'receivable',$4) RETURNING id`, [billNo, id, partyId, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'create', newValues: { kind: 'wastage_delivery', challan_no: challanNo, name: p.name, lines: p.lines } });
    await writeAudit(c, { userId: actor.id, table: 'bill', rowId: b.id, action: 'create', newValues: { bill_no: billNo, challan_id: id } });
  });
  return id;
}

async function getWastage(id, { canSeeMoney }) {
  const { rows: [h] } = await pool.query(
    `SELECT c.id, c.challan_no, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date, c.party_id, p.name_en AS name, p.address AS party_address, c.received_by, c.receiver_contact, c.remarks,
            c.approved_at, u.full_name AS approved_by_name, c.approved_by, c.signature_mode
       FROM challan c JOIN party p ON p.id = c.party_id LEFT JOIN app_user u ON u.id = c.approved_by WHERE c.id = $1 AND c.kind = 'wastage_delivery' AND c.deleted_at IS NULL`, [id]);
  if (!h) throw httpError(404, 'challan not found');
  const { rows: lines } = await pool.query(`SELECT description, bag_roll, qty::float8 AS qty, rate::float8 AS rate FROM wastage_line WHERE challan_id = $1 ORDER BY position`, [id]);
  const { rows: [bill] } = await pool.query(`SELECT b.id, b.bill_no, t.total::float8 AS total FROM bill b JOIN bill_total t ON t.bill_id = b.id WHERE b.challan_id = $1 AND b.status = 'active'`, [id]);
  const out = { ...h, lines, total_qty: Math.round(lines.reduce((s, l) => s + l.qty, 0) * 1000) / 1000, bill: bill || null };
  if (!canSeeMoney) { for (const l of out.lines) delete l.rate; if (out.bill) delete out.bill.total; }
  return out;
}

async function listWastage({ q, limit = 5000, offset = 0 } = {}, { canSeeMoney }) {
  const params = [];
  let where = `c.kind = 'wastage_delivery' AND c.deleted_at IS NULL`;
  if (q) { params.push(q); where += ` AND (c.challan_no ILIKE '%' || $1 || '%' OR p.name_en ILIKE '%' || $1 || '%' OR EXISTS (SELECT 1 FROM wastage_line w WHERE w.challan_id = c.id AND w.description ILIKE '%' || $1 || '%'))`; }
  params.push(Math.min(Number(limit) || 5000, 5000), Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT c.id, c.challan_no, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date, p.name_en AS name, c.received_by, c.receiver_contact, (c.approved_at IS NOT NULL) AS approved, u.full_name AS approved_by_name,
            (SELECT string_agg(w.description, ', ' ORDER BY w.position) FROM wastage_line w WHERE w.challan_id = c.id) AS items,
            coalesce((SELECT sum(qty) FROM wastage_line w WHERE w.challan_id = c.id), 0)::float8 AS total_qty,
            t.total::float8 AS amount, b.bill_no
       FROM challan c JOIN party p ON p.id = c.party_id LEFT JOIN app_user u ON u.id = c.approved_by
       LEFT JOIN bill b ON b.challan_id = c.id AND b.status = 'active' LEFT JOIN bill_total t ON t.bill_id = b.id
      WHERE ${where} ORDER BY c.entered_at DESC, c.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return canSeeMoney ? rows : rows.map(({ amount, ...r }) => r);
}

async function paymentsOn(c, partyId) {
  const { rows: [r] } = await c.query(`SELECT COALESCE(sum(amount), 0)::float8 AS total, count(*)::int AS n FROM payment WHERE party_id = $1 AND direction = 'received' AND deleted_at IS NULL`, [partyId]);
  return r;
}

// Admin only. The bill follows the lines. When payments already exist for this party, the Admin confirms first.
async function updateWastage(actor, id, input, { confirm = false } = {}) {
  const p = clean(input);
  await tx(async (c) => {
    const { rows: [locked] } = await c.query(`SELECT * FROM challan WHERE id = $1 AND kind = 'wastage_delivery' AND deleted_at IS NULL FOR UPDATE`, [id]);
    if (!locked) throw httpError(404, 'challan not found');
    const { rows: old } = await c.query(`SELECT description, bag_roll, qty::float8 AS qty, rate::float8 AS rate FROM wastage_line WHERE challan_id = $1 ORDER BY position`, [id]);
    const before = { doc_date: (await c.query(`SELECT to_char(doc_date, 'YYYY-MM-DD') AS d FROM challan WHERE id = $1`, [id])).rows[0].d, received_by: locked.received_by, receiver_contact: locked.receiver_contact, remarks: locked.remarks, lines: old };
    const partyId = await partyForName(c, actor, p.name);
    const after = { doc_date: p.doc_date, received_by: p.received_by, receiver_contact: p.receiver_contact, remarks: p.remarks, lines: p.lines };
    const { oldValues, newValues, changed } = diff({ ...before, party_id: Number(locked.party_id) }, { ...after, party_id: partyId });
    if (!changed) return;
    const sum = (ls) => Math.round(ls.reduce((s, l) => s + l.qty * l.rate, 0) * 100) / 100;
    if (sum(old) !== sum(p.lines) || partyId !== Number(locked.party_id)) {
      const paid = await paymentsOn(c, Number(locked.party_id));
      if (paid.n && !confirm) throw httpError(409, 'payments are already recorded for this party', { paid: { amount: paid.total, count: paid.n, was: sum(old), now: sum(p.lines) } });
    }
    await c.query(`UPDATE challan SET doc_date = $2, party_id = $3, remarks = $4, received_by = $5, receiver_contact = $6, updated_at = now(), updated_by = $7, approved_by = NULL, approved_at = NULL WHERE id = $1`,
      [id, p.doc_date, partyId, p.remarks, p.received_by, p.receiver_contact, actor.id]);
    await c.query(`UPDATE bill SET party_id = $2 WHERE challan_id = $1 AND status = 'active'`, [id, partyId]);
    await writeLines(c, id, p.lines);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'update', oldValues, newValues });
    if (locked.approved_at) await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'unapprove', reason: 'edited after approval' });
  });
  return id;
}

async function deleteWastage(actor, id, reason, { confirm = false } = {}) {
  await tx(async (c) => {
    const { rows: [h] } = await c.query(`SELECT id, party_id, challan_no FROM challan WHERE id = $1 AND kind = 'wastage_delivery' AND deleted_at IS NULL FOR UPDATE`, [id]);
    if (!h) throw httpError(404, 'challan not found');
    const paid = await paymentsOn(c, Number(h.party_id));
    if (paid.n && !confirm) throw httpError(409, 'payments are already recorded for this party', { paid: { amount: paid.total, count: paid.n } });
    await c.query(`UPDATE challan SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, actor.id]);
    const { rows } = await c.query(`UPDATE bill SET status = 'void', voided_at = now(), void_reason = 'challan deleted' WHERE challan_id = $1 AND status = 'active' RETURNING id`, [id]);
    for (const b of rows) await writeAudit(c, { userId: actor.id, table: 'bill', rowId: b.id, action: 'update', oldValues: { status: 'active' }, newValues: { status: 'void' }, reason: 'challan deleted' });
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'delete', oldValues: { challan_no: h.challan_no }, reason: reason || null });
  });
}

module.exports = { createWastage, getWastage, listWastage, updateWastage, deleteWastage };
