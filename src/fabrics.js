const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const numbering = require('./numbering');

const KINDS = ['fabrics_delivery', 'fabrics_received'];
const BILL_TYPES = ['bill', 'no_bill', 'pending'];
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };

function clean(input, kind, { partial = false } = {}) {
  const out = {};
  if (input.doc_date !== undefined || !partial) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.doc_date || ''))) throw httpError(400, 'doc_date is required (YYYY-MM-DD)');
    out.doc_date = input.doc_date;
  }
  if (input.party_id !== undefined || !partial) {
    if (!Number(input.party_id)) throw httpError(400, 'party_id is required');
    out.party_id = Number(input.party_id);
  }
  if (input.bill_type !== undefined || !partial) {
    if (!BILL_TYPES.includes(input.bill_type)) throw httpError(400, 'choose Bill, No Bill or Pending');
    out.bill_type = input.bill_type;
  }
  const textFields = ['vehicle_no', 'remarks', 'received_by', 'receiver_contact'].concat(kind === 'fabrics_received' ? ['external_challan_no', 'reference_bill_no'] : []);
  for (const f of textFields) if (input[f] !== undefined) out[f] = text(input[f]);
  if (input.lines !== undefined || !partial) {
    const lines = (input.lines || []).filter((l) => l && (l.job_id || l.qty)).map((l) => ({ job_id: Number(l.job_id), roll: text(l.roll), qty: Number(l.qty) }));
    if (!lines.length) throw httpError(400, 'add at least one line');
    for (const l of lines) {
      if (!l.job_id) throw httpError(400, 'every line needs a Job');
      if (!(l.qty > 0)) throw httpError(400, 'every line needs a quantity above zero');
    }
    if (new Set(lines.map((l) => l.job_id)).size !== lines.length) throw httpError(400, 'a Job can appear only once on a challan');
    out.lines = lines;
  }
  return out;
}

// A Job belongs to its owner party. Fabrics Received may also come from a sub-contractor the Job's yarn was delivered to.
async function loadJobs(c, partyId, lines, kind = 'fabrics_delivery') {
  const { rows } = await c.query('SELECT id, job_id, party_id, rate::float8 AS rate FROM job WHERE id = ANY($1) AND deleted_at IS NULL', [lines.map((l) => l.job_id)]);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  for (const l of lines) {
    if (!byId[l.job_id]) throw httpError(400, 'a Job on this challan does not exist');
    if (String(byId[l.job_id].party_id) !== String(partyId)) {
      const { rows: [sub] } = kind === 'fabrics_received'
        ? await c.query(`SELECT 1 FROM yarn_movement m JOIN challan ch ON ch.id = m.challan_id WHERE m.job_id = $1 AND ch.kind = 'yarn_delivery' AND ch.party_id = $2 AND ch.deleted_at IS NULL LIMIT 1`, [l.job_id, partyId])
        : { rows: [] };
      if (!sub) throw httpError(400, `Job ${byId[l.job_id].job_id} belongs to a different party`);
    }
  }
  return byId;
}

// Fabrics Delivery only warns when it takes out more than the Job has in store (made in production + received back - delivered).
async function overDelivery(c, jobs, lines, exceptChallan) {
  const { rows } = await c.query(
    `SELECT j.id, j.job_id,
            (COALESCE((SELECT sum(qty) FROM production_entry WHERE job_id = j.id AND deleted_at IS NULL), 0)
           + COALESCE((SELECT sum(m.qty) FROM fabrics_movement m JOIN challan ch ON ch.id = m.challan_id WHERE m.job_id = j.id AND ch.kind = 'fabrics_received' AND ch.deleted_at IS NULL AND ch.id <> $2), 0)
           - COALESCE((SELECT sum(m.qty) FROM fabrics_movement m JOIN challan ch ON ch.id = m.challan_id WHERE m.job_id = j.id AND ch.kind = 'fabrics_delivery' AND ch.deleted_at IS NULL AND ch.id <> $2), 0))::float8 AS stock
       FROM job j WHERE j.id = ANY($1)`, [lines.map((l) => l.job_id), exceptChallan]);
  const stock = Object.fromEntries(rows.map((r) => [r.id, Math.round(r.stock * 1000) / 1000]));
  return lines.filter((l) => l.qty > stock[l.job_id] + 1e-9).map((l) => ({ job_id: l.job_id, job: jobs[l.job_id].job_id, available: stock[l.job_id], asked: l.qty }));
}

// Money already recorded against this party on the bill's side. Changing or voiding a bill after that shifts the party's balance, so the Admin is asked first.
async function paymentsRecorded(c, partyId, kind) {
  const { rows: [r] } = await c.query(
    `SELECT COALESCE(sum(amount), 0)::float8 AS total, count(*)::int AS n FROM payment WHERE party_id = $1 AND direction = $2 AND deleted_at IS NULL`,
    [partyId, kind === 'fabrics_delivery' ? 'received' : 'paid']);
  return r;
}

// Rate on each line: 0 for No Bill, otherwise the Job's rate (kept as it was if this Job was already on the challan).
function priceLines(lines, jobs, billType, keep = {}) {
  return lines.map((l) => {
    let rate = 0;
    if (billType !== 'no_bill') {
      rate = keep[l.job_id] !== undefined ? keep[l.job_id] : jobs[l.job_id].rate;
      if (rate === null || rate === undefined) {
        if (billType === 'bill') throw httpError(400, `Job ${jobs[l.job_id].job_id} has no rate yet, so it cannot be billed`);
        rate = 0;
      }
    }
    return { ...l, rate };
  });
}

async function writeLines(c, id, lines) {
  await c.query('DELETE FROM fabrics_movement WHERE challan_id = $1', [id]);
  for (const [i, l] of lines.entries()) {
    await c.query('INSERT INTO fabrics_movement (challan_id, position, job_id, roll, qty, rate) VALUES ($1,$2,$3,$4,$5,$6)', [id, i + 1, l.job_id, l.roll, l.qty, l.rate]);
  }
}

async function makeBill(c, actor, challanId, partyId, kind, enteredAt) {
  const billNo = await numbering.nextBillId(c, enteredAt);
  const { rows: [b] } = await c.query(
    `INSERT INTO bill (bill_no, challan_id, party_id, side, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [billNo, challanId, partyId, kind === 'fabrics_delivery' ? 'receivable' : 'payable', actor.id]);
  await writeAudit(c, { userId: actor.id, table: 'bill', rowId: b.id, action: 'create', newValues: { bill_no: billNo, challan_id: challanId } });
  return billNo;
}
async function voidBill(c, actor, challanId, reason) {
  const { rows } = await c.query(`UPDATE bill SET status = 'void', voided_at = now(), void_reason = $2 WHERE challan_id = $1 AND status = 'active' RETURNING id, bill_no`, [challanId, reason]);
  for (const b of rows) await writeAudit(c, { userId: actor.id, table: 'bill', rowId: b.id, action: 'update', oldValues: { status: 'active' }, newValues: { status: 'void' }, reason });
}

// The supplier's bill number is typed by hand, so a repeat only warns.
async function duplicateReference(c, partyId, ref, exceptId = 0) {
  if (!ref) return [];
  const { rows } = await c.query(
    `SELECT id, to_char(doc_date, 'YYYY-MM-DD') AS doc_date FROM challan
      WHERE kind = 'fabrics_received' AND party_id = $1 AND lower(reference_bill_no) = lower($2) AND deleted_at IS NULL AND id <> $3`, [partyId, ref, exceptId]);
  return rows;
}

async function createFabricsChallan(actor, kind, input, { confirm = false } = {}) {
  if (!KINDS.includes(kind)) throw httpError(400, 'unknown challan kind');
  const p = clean(input, kind);
  const id = await tx(async (c) => {
    const { rows: [party] } = await c.query('SELECT id FROM party WHERE id = $1 AND deleted_at IS NULL', [p.party_id]);
    if (!party) throw httpError(400, 'that party does not exist');
    const jobs = await loadJobs(c, p.party_id, p.lines, kind);
    const priced = priceLines(p.lines, jobs, p.bill_type);
    const over = kind === 'fabrics_delivery' ? await overDelivery(c, jobs, p.lines, 0) : [];
    if (over.length && !confirm) throw httpError(409, 'more than the fabrics in store', { over });
    const dup = await duplicateReference(c, p.party_id, p.reference_bill_no);
    if (dup.length && !confirm) throw httpError(409, 'this supplier bill number was used before', { duplicate: dup });
    const enteredAt = new Date();
    const out = kind === 'fabrics_delivery';
    const challanNo = out ? await numbering.nextChallanNo(c, enteredAt) : null;
    const gatePassNo = out ? await numbering.nextGatePassNo(c, enteredAt) : null;
    const { rows: [row] } = await c.query(
      `INSERT INTO challan (kind, challan_no, gate_pass_no, doc_date, entered_at, party_id, vehicle_no, remarks, external_challan_no, received_by, receiver_contact, bill_type, reference_bill_no, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) RETURNING id`,
      [kind, challanNo, gatePassNo, p.doc_date, enteredAt, p.party_id, p.vehicle_no ?? null, p.remarks ?? null, p.external_challan_no ?? null, p.received_by ?? null, p.receiver_contact ?? null, p.bill_type, p.reference_bill_no ?? null, actor.id]);
    await writeLines(c, row.id, priced);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: row.id, action: 'create', newValues: { kind, challan_no: challanNo, gate_pass_no: gatePassNo, ...p, lines: priced } });
    if (over.length) await writeAudit(c, { userId: actor.id, table: 'challan', rowId: row.id, action: 'warning', newValues: { over } });
    if (dup.length) await writeAudit(c, { userId: actor.id, table: 'challan', rowId: row.id, action: 'warning', newValues: { duplicate_reference_bill_no: p.reference_bill_no } });
    if (p.bill_type === 'bill') await makeBill(c, actor, row.id, p.party_id, kind, enteredAt);
    return row.id;
  });
  return getFabricsChallan(id, { canSeeMoney: true });
}

async function getFabricsChallan(id, { canSeeMoney }) {
  const { rows: [h] } = await pool.query(
    `SELECT c.*, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date_s, p.name_en AS party_name_en, p.name_bn AS party_name_bn, p.address AS party_address, p.phone AS party_phone,
            u.full_name AS approved_by_name, c.signature_mode
       FROM challan c JOIN party p ON p.id = c.party_id LEFT JOIN app_user u ON u.id = c.approved_by
      WHERE c.id = $1 AND c.deleted_at IS NULL AND c.kind IN ('fabrics_delivery', 'fabrics_received')`, [id]);
  if (!h) throw httpError(404, 'challan not found');
  const { rows: lines } = await pool.query(
    `SELECT m.job_id, j.job_id AS job_code, m.roll, m.qty::float8 AS qty, m.rate::float8 AS rate, j.buyer, j.order_no, j.program_no, j.fabric_type
       FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = $1 ORDER BY m.position`, [id]);
  for (const l of lines) {
    l.yarn = (await pool.query('SELECT count, brand, lot FROM job_yarn_line WHERE job_id = $1 ORDER BY position', [l.job_id])).rows;
    const attrs = (await pool.query('SELECT kind, value FROM job_attribute WHERE job_id = $1 ORDER BY kind, position', [l.job_id])).rows;
    l.attributes = {};
    for (const a of attrs) (l.attributes[a.kind] ||= []).push(a.value);
  }
  const { rows: [bill] } = await pool.query(
    `SELECT b.id, b.bill_no, b.status, t.total::float8 AS total FROM bill b JOIN bill_total t ON t.bill_id = b.id WHERE b.challan_id = $1 AND b.status = 'active'`, [id]);
  const { doc_date, doc_date_s, ...rest } = h;
  const out = { ...rest, doc_date: doc_date_s, lines, total_qty: Math.round(lines.reduce((s, l) => s + l.qty, 0) * 1000) / 1000, bill: bill ? { id: bill.id, bill_no: bill.bill_no, total: bill.total } : null };
  if (!canSeeMoney) { for (const l of out.lines) delete l.rate; if (out.bill) delete out.bill.total; }
  return out;
}

async function listFabricsChallans(kind, { q, limit = 5000, offset = 0 } = {}) {
  const params = [kind];
  let where = 'c.deleted_at IS NULL AND c.kind = $1';
  if (q) {
    params.push(q);
    where += ` AND (c.challan_no ILIKE '%' || $2 || '%' OR c.external_challan_no ILIKE '%' || $2 || '%' OR p.name_en ILIKE '%' || $2 || '%' OR p.name_bn ILIKE '%' || $2 || '%' OR c.vehicle_no ILIKE '%' || $2 || '%'
                 OR EXISTS (SELECT 1 FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.job_id ILIKE '%' || $2 || '%'))`;
  }
  params.push(Math.min(Number(limit) || 5000, 5000), Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT c.id, c.challan_no, c.external_challan_no, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date, p.name_en AS party_name_en, c.vehicle_no, c.bill_type,
            (c.approved_at IS NOT NULL) AS approved, au.full_name AS approved_by_name,
            coalesce((SELECT sum(qty) FROM fabrics_movement m WHERE m.challan_id = c.id), 0)::float8 AS total_qty,
            (SELECT string_agg(DISTINCT op.name_en, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id JOIN party op ON op.id = j.party_id WHERE m.challan_id = c.id AND j.party_id <> c.party_id) AS owner_party,
            (SELECT string_agg(j.job_id, ', ' ORDER BY m.position) FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id) AS jobs,
            (SELECT string_agg(DISTINCT j.buyer, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.buyer IS NOT NULL) AS buyer,
            (SELECT string_agg(DISTINCT j.order_no, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.order_no IS NOT NULL) AS order_no,
            (SELECT string_agg(DISTINCT j.fabric_type, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.fabric_type IS NOT NULL) AS fabric_type,
            (SELECT b.bill_no FROM bill b WHERE b.challan_id = c.id AND b.status = 'active') AS bill_no
       FROM challan c JOIN party p ON p.id = c.party_id LEFT JOIN app_user au ON au.id = c.approved_by
      WHERE ${where} ORDER BY c.entered_at DESC, c.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows;
}

// Admin only. Qty or roll edits recalculate the bill (its total is computed from the lines). A bill-type change
// creates or voids the bill; an approved outgoing challan loses its approval on any edit.
async function updateFabricsChallan(actor, id, input, { confirm = false } = {}) {
  await tx(async (c) => {
    const { rows: [locked] } = await c.query(`SELECT * FROM challan WHERE id = $1 AND deleted_at IS NULL AND kind IN ('fabrics_delivery', 'fabrics_received') FOR UPDATE`, [id]);
    if (!locked) throw httpError(404, 'challan not found');
    const kind = locked.kind;
    const { rows: oldLines } = await c.query('SELECT job_id, roll, qty::float8 AS qty, rate::float8 AS rate FROM fabrics_movement WHERE challan_id = $1 ORDER BY position', [id]);
    const p = clean(input, kind, { partial: true });
    const partyId = p.party_id ?? Number(locked.party_id);
    const billType = p.bill_type ?? locked.bill_type;
    const rawLines = p.lines ?? oldLines.map((l) => ({ job_id: Number(l.job_id), roll: l.roll, qty: l.qty }));
    const jobs = await loadJobs(c, partyId, rawLines, kind);
    // A line keeps its rate unless the bill type changes; then rates are copied from the Jobs again (No Bill zeroed them).
    const keep = locked.bill_type !== billType ? {} : Object.fromEntries(oldLines.map((l) => [Number(l.job_id), l.rate]));
    const priced = priceLines(rawLines, jobs, billType, keep);
    const over = kind === 'fabrics_delivery' ? await overDelivery(c, jobs, rawLines.filter((l) => { const was = oldLines.find((o) => Number(o.job_id) === Number(l.job_id)); return !was || l.qty > was.qty; }), id) : []; // only lines that are new or went up
    if (over.length && !confirm) throw httpError(409, 'more than the fabrics in store', { over });
    const ref = p.reference_bill_no !== undefined ? p.reference_bill_no : locked.reference_bill_no;
    const dup = ref && ref !== locked.reference_bill_no ? await duplicateReference(c, partyId, ref, id) : [];
    if (dup.length && !confirm) throw httpError(409, 'this supplier bill number was used before', { duplicate: dup });

    const sum = (ls) => Math.round(ls.reduce((s, l) => s + Number(l.qty) * Number(l.rate || 0), 0) * 100) / 100;
    const oldBilled = locked.bill_type === 'bill' ? sum(oldLines) : 0;
    const newBilled = billType === 'bill' ? sum(priced) : 0;
    const paid = oldBilled !== newBilled || String(partyId) !== String(locked.party_id) ? await paymentsRecorded(c, Number(locked.party_id), kind) : { n: 0 };
    if (paid.n && !confirm) throw httpError(409, 'payments are already recorded for this party', { paid: { amount: paid.total, count: paid.n, was: oldBilled, now: newBilled } });

    const headerKeys = ['doc_date', 'party_id', 'vehicle_no', 'remarks', 'bill_type', 'external_challan_no', 'received_by', 'receiver_contact', 'reference_bill_no'];
    const flat = (h, ls) => ({ ...Object.fromEntries(headerKeys.map((k) => [k, k === 'party_id' ? Number(h[k]) : h[k]])), lines: ls.map((l) => ({ job_id: Number(l.job_id), roll: l.roll, qty: l.qty, rate: l.rate })) });
    const beforeDate = (await c.query("SELECT to_char(doc_date, 'YYYY-MM-DD') AS d FROM challan WHERE id = $1", [id])).rows[0].d;
    const { oldValues, newValues, changed } = diff(flat({ ...locked, doc_date: beforeDate }, oldLines), { ...flat({ ...locked, doc_date: beforeDate }, oldLines), ...p, lines: priced.map((l) => ({ job_id: l.job_id, roll: l.roll, qty: l.qty, rate: l.rate })) });
    if (!changed) return;
    const cols = Object.keys(newValues).filter((k) => k !== 'lines');
    const sets = [...cols.map((k, i) => `${k} = $${i + 1}`), 'updated_at = now()', `updated_by = $${cols.length + 1}`, 'approved_by = NULL', 'approved_at = NULL'];
    await c.query(`UPDATE challan SET ${sets.join(', ')} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newValues[k]), actor.id, id]);
    if ('lines' in newValues) await writeLines(c, id, priced);
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'update', oldValues, newValues });
    if (locked.approved_at) await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'unapprove', reason: 'edited after approval' });
    if (billType !== locked.bill_type) {
      if (billType === 'bill') await makeBill(c, actor, id, partyId, kind, new Date());
      else await voidBill(c, actor, id, billType === 'no_bill' ? 'changed to No Bill' : 'changed to Pending');
    }
  });
  return getFabricsChallan(id, { canSeeMoney: true });
}

// Challans of one party still waiting for a bill, for the prompt shown when a Job is picked.
async function pendingForParty(partyId, exceptChallan = 0) {
  const { rows } = await pool.query(
    `SELECT c.id, c.challan_no, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date,
            (SELECT string_agg(DISTINCT j.buyer, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.buyer IS NOT NULL) AS buyer,
            (SELECT string_agg(DISTINCT j.order_no, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.order_no IS NOT NULL) AS order_no,
            (SELECT string_agg(DISTINCT j.fabric_type, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.fabric_type IS NOT NULL) AS fabric_type,
            coalesce((SELECT sum(qty) FROM fabrics_movement m WHERE m.challan_id = c.id), 0)::float8 AS qty
       FROM challan c WHERE c.deleted_at IS NULL AND c.kind = 'fabrics_delivery' AND c.bill_type = 'pending' AND c.party_id = $1 AND c.id <> $2
      ORDER BY c.entered_at, c.id`, [partyId, exceptChallan]);
  return rows;
}

// Turns a Pending challan into a billed one right now: rates are copied from the Jobs and the bill number is taken.
async function billNow(actor, id) {
  let billNo;
  await tx(async (c) => {
    const { rows: [locked] } = await c.query(`SELECT * FROM challan WHERE id = $1 AND deleted_at IS NULL AND kind = 'fabrics_delivery' FOR UPDATE`, [id]);
    if (!locked) throw httpError(404, 'challan not found');
    if (locked.bill_type !== 'pending') throw httpError(409, 'only a challan with a pending bill can be billed now');
    const { rows: oldLines } = await c.query('SELECT job_id, roll, qty::float8 AS qty FROM fabrics_movement WHERE challan_id = $1 ORDER BY position', [id]);
    const lines = oldLines.map((l) => ({ job_id: Number(l.job_id), roll: l.roll, qty: l.qty }));
    const jobs = await loadJobs(c, Number(locked.party_id), lines);
    const priced = priceLines(lines, jobs, 'bill');
    await writeLines(c, id, priced);
    await c.query(`UPDATE challan SET bill_type = 'bill', updated_at = now(), updated_by = $2 WHERE id = $1`, [id, actor.id]);
    billNo = await makeBill(c, actor, id, Number(locked.party_id), 'fabrics_delivery', new Date());
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'update', oldValues: { bill_type: 'pending' }, newValues: { bill_type: 'bill', bill_no: billNo } });
  });
  return { bill_no: billNo };
}

async function deleteFabricsChallan(actor, id, reason = null, { confirm = false } = {}) {
  await tx(async (c) => {
    const { rows: [h] } = await c.query(`SELECT id, challan_no, kind, party_id, bill_type FROM challan WHERE id = $1 AND deleted_at IS NULL AND kind IN ('fabrics_delivery', 'fabrics_received') FOR UPDATE`, [id]);
    if (!h) throw httpError(404, 'challan not found');
    if (h.bill_type === 'bill') {
      const paid = await paymentsRecorded(c, Number(h.party_id), h.kind);
      if (paid.n && !confirm) throw httpError(409, 'payments are already recorded for this party', { paid: { amount: paid.total, count: paid.n } });
    }
    await c.query('UPDATE challan SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await voidBill(c, actor, id, 'challan deleted');
    await writeAudit(c, { userId: actor.id, table: 'challan', rowId: id, action: 'delete', oldValues: { challan_no: h.challan_no }, reason });
  });
}

module.exports = { createFabricsChallan, getFabricsChallan, listFabricsChallans, updateFabricsChallan, deleteFabricsChallan, pendingForParty, billNow };
