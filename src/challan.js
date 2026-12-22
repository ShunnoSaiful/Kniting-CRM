const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const numbering = require('./numbering');

const YARN_KINDS = ['yarn_delivery', 'yarn_return'];
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };

function clean(input, { partial = false } = {}) {
  const out = {};
  if (input.doc_date !== undefined || !partial) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.doc_date || ''))) throw httpError(400, 'doc_date is required (YYYY-MM-DD)');
    out.doc_date = input.doc_date;
  }
  if (input.party_id !== undefined || !partial) {
    if (!Number(input.party_id)) throw httpError(400, 'party_id is required');
    out.party_id = Number(input.party_id);
  }
  for (const f of ['vehicle_no', 'remarks', 'received_by', 'receiver_contact']) if (input[f] !== undefined) out[f] = text(input[f]);
  if (input.lines !== undefined || !partial) {
    const lines = (input.lines || []).filter((l) => l && (l.job_id || l.delivery_qty)).map((l) => ({
      job_id: Number(l.job_id), bag_ctn: text(l.bag_ctn), yarn_count: text(l.yarn_count), yarn_brand: text(l.yarn_brand), yarn_lot: text(l.yarn_lot), program_qty: text(l.program_qty) === null ? null : Number(l.program_qty), delivery_qty: Number(l.delivery_qty),
    }));
    if (!lines.length) throw httpError(400, 'add at least one line');
    for (const l of lines) {
      if (!l.job_id) throw httpError(400, 'every line needs a Job');
      if (!(l.delivery_qty > 0)) throw httpError(400, 'every line needs a quantity above zero');
      if (l.program_qty !== null && !(l.program_qty >= 0)) throw httpError(400, 'program quantity must be zero or more');
    }
    if (new Set(lines.map((l) => l.job_id)).size !== lines.length) throw httpError(400, 'a Job can appear only once on a challan');
    out.lines = lines;
  }
  return out;
}

// Kg of a Job still in the store: received, less everything delivered or returned on active challans.
// `exceptChallan` leaves one challan out, so an edit is not compared against itself.
async function stockOf(client, jobIds, exceptChallan = 0) {
  const { rows } = await client.query(
    `SELECT j.id,
            coalesce((SELECT sum(qty) FROM job_yarn_line l WHERE l.job_id = j.id), 0)::float8 AS received,
            coalesce((SELECT sum(m.delivery_qty) FROM yarn_movement m JOIN challan c ON c.id = m.challan_id
                       WHERE m.job_id = j.id AND c.deleted_at IS NULL AND c.id <> $2), 0)::float8 AS gone
       FROM job j WHERE j.id = ANY($1)`, [jobIds, exceptChallan]);
  return Object.fromEntries(rows.map((r) => [r.id, Math.round((r.received - r.gone) * 1000) / 1000]));
}

// Yarn Delivery goes to a sub-contractor, so its Jobs may belong to other parties; the other kinds must match the challan's party.
async function checkLines(c, partyId, lines, exceptChallan, kind) {
  const { rows } = await c.query('SELECT id, job_id, party_id FROM job WHERE id = ANY($1) AND deleted_at IS NULL', [lines.map((l) => l.job_id)]);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  for (const l of lines) {
    if (!byId[l.job_id]) throw httpError(400, 'a Job on this challan does not exist');
    if (kind !== 'yarn_delivery' && String(byId[l.job_id].party_id) !== String(partyId)) throw httpError(400, `Job ${byId[l.job_id].job_id} belongs to a different party`);
  }
  // Over-delivery only warns: the caller repeats the request with confirm: true to go ahead.
  const stock = await stockOf(c, lines.map((l) => l.job_id), exceptChallan);
  return lines.filter((l) => l.delivery_qty > stock[l.job_id] + 1e-9)
    .map((l) => ({ job_id: l.job_id, job: byId[l.job_id].job_id, available: stock[l.job_id], asked: l.delivery_qty }));
}

async function writeLines(c, id, lines) {
  await c.query('DELETE FROM yarn_movement WHERE challan_id = $1', [id]);
  for (const [i, l] of lines.entries()) {
    await c.query('INSERT INTO yarn_movement (challan_id, position, job_id, bag_ctn, program_qty, delivery_qty, yarn_count, yarn_brand, yarn_lot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, i + 1, l.job_id, l.bag_ctn, l.program_qty, l.delivery_qty, l.yarn_count ?? null, l.yarn_brand ?? null, l.yarn_lot ?? null]);
  }
}

async function createYarnChallan(actor, kind, input, { confirm = false } = {}) {
  if (!YARN_KINDS.includes(kind)) throw httpError(400, 'unknown challan kind');
  const p = clean(input);
  const id = await tx(async (c) => {
    const { rows: [party] } = await c.query('SELECT id FROM party WHERE id = $1 AND deleted_at IS NULL', [p.party_id]);
    if (!party) throw httpError(400, 'that party does not exist');
    const over = await checkLines(c, p.party_id, p.lines, 0, kind);
    if (over.length && !confirm) throw httpError(409, 'more than the stock in hand', { over });
    const enteredAt = new Date();
    const challanNo = await numbering.nextChallanNo(c, enteredAt);
    const gatePassNo = await numbering.nextGatePassNo(c, enteredAt);
    const { rows: [row] } = await c.query(
      `INSERT INTO challan (kind, challan_no, gate_pass_no, doc_date, entered_at, party_id, vehicle_no, remarks, received_by, receiver_contact, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING id`,
      [kind, challanNo, gatePassNo, p.doc_date, enteredAt, p.party_id, p.vehicle_no ?? null, p.remarks ?? null, p.received_by ?? null, p.receiver_contact ?? null, actor.id]);
    await writeLines(c, row.id, p.lines);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: row.id, action: 'create', newValues: { kind, challan_no: challanNo, gate_pass_no: gatePassNo, ...p } });
    if (over.length) await writeAudit(c, { userId: actor.id, table: 'challan', rowId: row.id, action: 'warning', newValues: { over } });
    return row.id;
  });
  return getChallan(id);
}

// The challan with each line's Job details read from the Job (nothing is copied onto the line).
async function getChallan(id) {
  const { rows: [h] } = await pool.query(
    `SELECT c.*, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date_s, p.name_en AS party_name_en, p.name_bn AS party_name_bn, p.address AS party_address, p.phone AS party_phone,
            u.full_name AS approved_by_name, c.signature_mode
       FROM challan c JOIN party p ON p.id = c.party_id LEFT JOIN app_user u ON u.id = c.approved_by
      WHERE c.id = $1 AND c.deleted_at IS NULL`, [id]);
  if (!h) throw httpError(404, 'challan not found');
  const { rows: lines } = await pool.query(
    `SELECT m.job_id, j.job_id AS job_code, m.bag_ctn, m.yarn_count, m.yarn_brand, m.yarn_lot, m.program_qty::float8 AS program_qty, m.delivery_qty::float8 AS delivery_qty,
            j.buyer, j.order_no, j.program_no, j.fabric_type
       FROM yarn_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = $1 ORDER BY m.position`, [id]);
  for (const l of lines) {
    l.yarn = l.yarn_count || l.yarn_brand || l.yarn_lot
      ? [{ count: l.yarn_count, brand: l.yarn_brand, lot: l.yarn_lot }]
      : (await pool.query('SELECT count, brand, lot FROM job_yarn_line WHERE job_id = $1 ORDER BY position', [l.job_id])).rows;
    const attrs = (await pool.query('SELECT kind, value FROM job_attribute WHERE job_id = $1 ORDER BY kind, position', [l.job_id])).rows;
    l.attributes = {};
    for (const a of attrs) (l.attributes[a.kind] ||= []).push(a.value);
  }
  const { doc_date, doc_date_s, ...rest } = h;
  return { ...rest, doc_date: doc_date_s, lines, total_qty: Math.round(lines.reduce((s, l) => s + l.delivery_qty, 0) * 1000) / 1000 };
}

async function listChallans(kind, { q, limit = 5000, offset = 0 } = {}) {
  const params = [kind];
  let where = 'c.deleted_at IS NULL AND c.kind = $1';
  if (q) {
    params.push(q);
    where += ` AND (c.challan_no ILIKE '%' || $2 || '%' OR p.name_en ILIKE '%' || $2 || '%' OR p.name_bn ILIKE '%' || $2 || '%' OR c.vehicle_no ILIKE '%' || $2 || '%'
                 OR EXISTS (SELECT 1 FROM yarn_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.job_id ILIKE '%' || $2 || '%'))`;
  }
  params.push(Math.min(Number(limit) || 5000, 5000), Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT c.id, c.challan_no, c.gate_pass_no, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date, p.name_en AS party_name_en, c.vehicle_no,
            (c.approved_at IS NOT NULL) AS approved, au.full_name AS approved_by_name,
            coalesce((SELECT sum(delivery_qty) FROM yarn_movement m WHERE m.challan_id = c.id), 0)::float8 AS total_qty,
            (SELECT string_agg(j.job_id, ', ' ORDER BY m.position) FROM yarn_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id) AS jobs,
            (SELECT string_agg(DISTINCT j.buyer, ', ') FROM yarn_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.buyer IS NOT NULL) AS buyer,
            (SELECT string_agg(DISTINCT j.order_no, ', ') FROM yarn_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.order_no IS NOT NULL) AS order_no,
            (SELECT string_agg(DISTINCT j.fabric_type, ', ') FROM yarn_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.fabric_type IS NOT NULL) AS fabric_type,
            (SELECT string_agg(DISTINCT coalesce(m.yarn_count, y.count), ', ') FROM yarn_movement m JOIN job_yarn_line y ON y.job_id = m.job_id AND (m.yarn_count IS NULL OR y.count = m.yarn_count) WHERE m.challan_id = c.id AND coalesce(m.yarn_count, y.count) IS NOT NULL) AS yarn_count,
            (SELECT string_agg(DISTINCT coalesce(m.yarn_brand, y.brand), ', ') FROM yarn_movement m JOIN job_yarn_line y ON y.job_id = m.job_id AND (m.yarn_brand IS NULL OR y.brand = m.yarn_brand) WHERE m.challan_id = c.id AND coalesce(m.yarn_brand, y.brand) IS NOT NULL) AS yarn_brand,
            (SELECT string_agg(DISTINCT coalesce(m.yarn_lot, y.lot), ', ') FROM yarn_movement m JOIN job_yarn_line y ON y.job_id = m.job_id AND (m.yarn_lot IS NULL OR y.lot = m.yarn_lot) WHERE m.challan_id = c.id AND coalesce(m.yarn_lot, y.lot) IS NOT NULL) AS yarn_lot
       FROM challan c JOIN party p ON p.id = c.party_id LEFT JOIN app_user au ON au.id = c.approved_by
      WHERE ${where} ORDER BY c.entered_at DESC, c.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows;
}

async function challanHistory(id) {
  const { rows } = await pool.query(
    `SELECT a.at, a.action, a.old_values, a.new_values, a.reason, u.full_name AS by
       FROM audit_log a LEFT JOIN app_user u ON u.id = a.user_id
      WHERE a.table_name = 'challan' AND a.row_id = $1 AND a.action IN ('create', 'update', 'delete', 'approve', 'unapprove') ORDER BY a.at, a.id`, [id]);
  return rows;
}

// Only an authorizer who has saved a signature can approve; the approval is who and when.
async function approveChallan(actor, id, mode = 'online') {
  if (!actor.is_authorizer) throw httpError(403, 'only an authorizer can approve a challan');
  if (mode !== 'online' && mode !== 'offline') throw httpError(400, 'signature must be online or offline');
  if (mode === 'online' && !actor.has_signature) throw httpError(409, 'upload your signature first (My signature)');
  await tx(async (c) => {
    const { rows: [h] } = await c.query('SELECT id, kind, approved_at FROM challan WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!h) throw httpError(404, 'challan not found');
    if (h.kind === 'fabrics_received') throw httpError(400, 'an incoming challan is not approved');
    if (h.approved_at) throw httpError(409, 'this challan is already approved');
    await c.query('UPDATE challan SET approved_by = $1, approved_at = now(), signature_mode = $3, updated_at = now(), updated_by = $1 WHERE id = $2', [actor.id, id, mode]);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'approve', newValues: { signature: mode } });
  });
  return getChallan(id);
}

// Admin only. Any edit to an approved challan clears the approval, so it must be approved again before it prints.
async function updateYarnChallan(actor, id, input, { confirm = false } = {}) {
  await tx(async (c) => {
    const { rows: [locked] } = await c.query('SELECT id FROM challan WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!locked) throw httpError(404, 'challan not found');
    const before = await getChallanIn(c, id);
    const p = clean(input, { partial: true });
    const partyId = p.party_id ?? before.party_id;
    const lines = p.lines ?? before.lines.map((l) => ({ job_id: Number(l.job_id), bag_ctn: l.bag_ctn, yarn_count: l.yarn_count, yarn_brand: l.yarn_brand, yarn_lot: l.yarn_lot, program_qty: l.program_qty, delivery_qty: l.delivery_qty }));
    const over = await checkLines(c, partyId, lines, id, before.kind);
    if (over.length && !confirm) throw httpError(409, 'more than the stock in hand', { over });
    const flat = (h, ls) => ({ doc_date: h.doc_date, party_id: Number(h.party_id), vehicle_no: h.vehicle_no, remarks: h.remarks, received_by: h.received_by, receiver_contact: h.receiver_contact, lines: ls });
    const bl = before.lines.map((l) => ({ job_id: Number(l.job_id), bag_ctn: l.bag_ctn, yarn_count: l.yarn_count, yarn_brand: l.yarn_brand, yarn_lot: l.yarn_lot, program_qty: l.program_qty, delivery_qty: l.delivery_qty }));
    const { oldValues, newValues, changed } = diff(flat(before, bl), { ...flat(before, bl), ...p, lines });
    if (!changed) return;
    const cols = Object.keys(newValues).filter((k) => k !== 'lines');
    const sets = [...cols.map((k, i) => `${k} = $${i + 1}`), 'updated_at = now()', `updated_by = $${cols.length + 1}`, 'approved_by = NULL', 'approved_at = NULL', 'signature_mode = NULL'];
    await c.query(`UPDATE challan SET ${sets.join(', ')} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newValues[k]), actor.id, id]);
    if ('lines' in newValues) await writeLines(c, id, lines);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'update', oldValues, newValues });
    if (before.approved_at) await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'unapprove', reason: 'edited after approval' });
  });
  return getChallan(id);
}

async function getChallanIn(c, id) {
  const { rows: [h] } = await c.query("SELECT *, to_char(doc_date, 'YYYY-MM-DD') AS doc_date_s FROM challan WHERE id = $1", [id]);
  const { rows: lines } = await c.query('SELECT job_id, bag_ctn, yarn_count, yarn_brand, yarn_lot, program_qty::float8 AS program_qty, delivery_qty::float8 AS delivery_qty FROM yarn_movement WHERE challan_id = $1 ORDER BY position', [id]);
  return { ...h, doc_date: h.doc_date_s, lines };
}

async function deleteChallan(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [h] } = await c.query('SELECT id, challan_no FROM challan WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!h) throw httpError(404, 'challan not found');
    await c.query('UPDATE challan SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'delete', oldValues: { challan_no: h.challan_no }, reason });
  });
}

// Jobs the entry form can offer, with the kg still in store. Optional party filter.
async function jobOptions({ q, party_id, via }, { canSeeRate = false } = {}) {
  const params = [];
  let where = 'j.deleted_at IS NULL';
  if (Number(party_id)) {
    params.push(Number(party_id));
    // via=sub: also the Jobs whose yarn was delivered to this party as a sub-contractor
    where += via === 'sub'
      ? ` AND (j.party_id = $${params.length} OR EXISTS (SELECT 1 FROM yarn_movement m JOIN challan c ON c.id = m.challan_id WHERE m.job_id = j.id AND c.kind = 'yarn_delivery' AND c.party_id = $${params.length} AND c.deleted_at IS NULL))`
      : ` AND j.party_id = $${params.length}`;
  }
  if (q) { params.push(q); where += ` AND (j.job_id ILIKE '%' || $${params.length} || '%' OR j.buyer ILIKE '%' || $${params.length} || '%' OR j.order_no ILIKE '%' || $${params.length} || '%')`; }
  const { rows } = await pool.query(
    `SELECT j.id, j.job_id, j.buyer, j.order_no, j.program_no, j.fabric_type, j.party_id, (SELECT name_en FROM party WHERE id = j.party_id) AS party_name_en, j.rate::float8 AS rate FROM job j WHERE ${where} ORDER BY j.job_seq DESC LIMIT 20`, params);
  const stock = await stockOf(pool, rows.map((r) => r.id));
  for (const r of rows) {
    if (!canSeeRate) delete r.rate;
    r.in_store = stock[r.id];
    r.yarn = (await pool.query('SELECT count, brand, lot FROM job_yarn_line WHERE job_id = $1 ORDER BY position', [r.id])).rows;
    const attrs = (await pool.query('SELECT kind, value FROM job_attribute WHERE job_id = $1 ORDER BY kind, position', [r.id])).rows;
    r.attributes = {};
    for (const a of attrs) (r.attributes[a.kind] ||= []).push(a.value);
  }
  return rows;
}

module.exports = { createYarnChallan, getChallan, listChallans, challanHistory, approveChallan, updateYarnChallan, deleteChallan, jobOptions };
