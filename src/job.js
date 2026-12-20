const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const { nextSerial, formatJobId } = require('./numbering');

const KINDS = ['m_dia', 'f_dia', 'sl', 'f_gsm', 'color'];
const TEXT = ['supplier_challan_no', 'buyer', 'vehicle_no', 'order_no', 'program_no', 'fabric_type'];
const MONEY = ['rate', 'transport_cost', 'conveyance']; // hidden from users who may not see money

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };

// Turns the form body into clean values or throws a 400. `canSeeMoney` false drops the money fields.
function clean(input, { canSeeMoney, partial = false }) {
  const out = {};
  if (input.received_date !== undefined || !partial) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.received_date || ''))) throw httpError(400, 'received_date is required (YYYY-MM-DD)');
    out.received_date = input.received_date;
  }
  if (input.party_id !== undefined || !partial) {
    if (!Number(input.party_id)) throw httpError(400, 'party_id is required');
    out.party_id = Number(input.party_id);
  }
  for (const f of TEXT) if (input[f] !== undefined) out[f] = text(input[f]);
  for (const f of ['transport_cost', 'conveyance']) {
    if (input[f] === undefined) continue;
    const v = text(input[f]);
    if (v !== null && !/^\d+$/.test(v)) throw httpError(400, `${f} must be a whole number of taka`);
    out[f] = v === null ? null : Number(v);
  }
  for (const f of ['rate', 'program_qty']) {
    if (input[f] === undefined) continue;
    const v = text(input[f]);
    if (v !== null && !(Number(v) >= 0)) throw httpError(400, `${f} must be zero or more`);
    out[f] = v === null ? null : Number(v);
  }
  if (!canSeeMoney) for (const f of MONEY) delete out[f];

  if (input.lines !== undefined || !partial) {
    const lines = (input.lines || []).map((l) => ({ count: text(l.count), brand: text(l.brand), lot: text(l.lot), bag_ctn: text(l.bag_ctn), qty: l.qty }))
      .filter((l) => l.count || l.brand || l.lot || l.bag_ctn || (l.qty !== '' && l.qty != null));
    if (!lines.length) throw httpError(400, 'add at least one yarn line');
    for (const l of lines) {
      if (!(Number(l.qty) > 0)) throw httpError(400, 'every yarn line needs a quantity above zero');
      l.qty = Number(l.qty);
    }
    out.lines = lines;
  }
  if (input.attributes !== undefined || !partial) {
    out.attributes = {};
    for (const k of KINDS) out.attributes[k] = ((input.attributes || {})[k] || []).map(text).filter(Boolean);
  }
  return out;
}

// One Job as plain data: the row, its lines, its attribute lists and the received total (computed, never stored).
async function load(client, id) {
  const { rows } = await client.query(
    `SELECT j.*, p.name_en AS party_name_en, p.name_bn AS party_name_bn FROM job j JOIN party p ON p.id = j.party_id WHERE j.id = $1 AND j.deleted_at IS NULL`, [id]);
  if (!rows[0]) return null;
  const lines = (await client.query('SELECT count, brand, lot, bag_ctn, qty::float8 AS qty FROM job_yarn_line WHERE job_id = $1 ORDER BY position', [id])).rows;
  const attrs = (await client.query('SELECT kind, value FROM job_attribute WHERE job_id = $1 ORDER BY kind, position', [id])).rows;
  const attributes = Object.fromEntries(KINDS.map((k) => [k, attrs.filter((a) => a.kind === k).map((a) => a.value)]));
  const j = rows[0];
  return {
    ...j, rate: j.rate === null ? null : Number(j.rate), program_qty: j.program_qty === null ? null : Number(j.program_qty),
    received_date: j.received_date instanceof Date ? ymd(j.received_date) : j.received_date,
    lines, attributes, received_qty: Math.round(lines.reduce((s, l) => s + l.qty, 0) * 1000) / 1000,
  };
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function writeChildren(c, id, lines, attributes) {
  await c.query('DELETE FROM job_yarn_line WHERE job_id = $1', [id]);
  await c.query('DELETE FROM job_attribute WHERE job_id = $1', [id]);
  for (const [i, l] of lines.entries()) {
    await c.query('INSERT INTO job_yarn_line (job_id, position, count, brand, lot, bag_ctn, qty) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, i + 1, l.count, l.brand, l.lot, l.bag_ctn, l.qty]);
  }
  for (const k of KINDS) {
    for (const [i, v] of attributes[k].entries()) await c.query('INSERT INTO job_attribute (job_id, kind, position, value) VALUES ($1,$2,$3,$4)', [id, k, i + 1, v]);
  }
}

async function partyOk(c, partyId) {
  const { rows } = await c.query('SELECT 1 FROM party WHERE id = $1 AND deleted_at IS NULL', [partyId]);
  if (!rows[0]) throw httpError(400, 'that party does not exist');
}

// The Job ID is taken inside the same transaction as the save, so a failed save leaves no gap and no half-made Job.
async function createJob(actor, input, { canSeeMoney }) {
  const p = clean(input, { canSeeMoney });
  const id = await tx(async (c) => {
    await partyOk(c, p.party_id);
    const seq = await nextSerial(c, 'job', '');
    const scalars = { ...p }; delete scalars.lines; delete scalars.attributes;
    const cols = Object.keys(scalars);
    const { rows: [row] } = await c.query(
      `INSERT INTO job (job_seq, job_id, ${cols.join(', ')}, created_by, updated_by)
       VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(', ')}, $${cols.length + 3}, $${cols.length + 3}) RETURNING id`,
      [seq, formatJobId(seq), ...cols.map((k) => scalars[k]), actor.id]);
    await writeChildren(c, row.id, p.lines, p.attributes);
    await writeAudit(c, { userId: actor.id, table: 'job', rowId: row.id, action: 'create', newValues: { job_id: formatJobId(seq), ...scalars, lines: p.lines, attributes: p.attributes } });
    return row.id;
  });
  return getJob(id, { canSeeMoney });
}

function hideMoney(job, canSeeMoney) {
  if (canSeeMoney) return job;
  const out = { ...job };
  for (const f of MONEY) delete out[f];
  return out;
}

async function getJob(id, { canSeeMoney }) {
  const j = await load(pool, id);
  if (!j) throw httpError(404, 'job not found');
  return hideMoney(j, canSeeMoney);
}

async function listJobs({ q, limit = 5000, offset = 0 } = {}, { canSeeMoney }) {
  const params = [];
  let where = 'j.deleted_at IS NULL';
  if (q) {
    params.push(q);
    where += ` AND (j.job_id ILIKE '%' || $1 || '%' OR p.name_en ILIKE '%' || $1 || '%' OR p.name_bn ILIKE '%' || $1 || '%'
                 OR j.buyer ILIKE '%' || $1 || '%' OR j.order_no ILIKE '%' || $1 || '%' OR j.supplier_challan_no ILIKE '%' || $1 || '%'
                 OR similarity(lower(p.name_en), lower($1)) >= 0.3)`;
  }
  params.push(Math.min(Number(limit) || 5000, 5000), Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT j.id, j.job_id, to_char(j.received_date, 'YYYY-MM-DD') AS received_date, p.name_en AS party_name_en, p.name_bn AS party_name_bn,
            j.buyer, j.order_no, j.fabric_type, j.vehicle_no, j.rate::float8 AS rate,
            coalesce((SELECT sum(qty) FROM job_yarn_line l WHERE l.job_id = j.id), 0)::float8 AS received_qty
       FROM job j JOIN party p ON p.id = j.party_id WHERE ${where}
      ORDER BY j.job_seq DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows.map((r) => hideMoney(r, canSeeMoney));
}

async function jobHistory(id) {
  const { rows } = await pool.query(
    `SELECT a.at, a.action, a.old_values, a.new_values, a.reason, u.full_name AS by
       FROM audit_log a LEFT JOIN app_user u ON u.id = a.user_id
      WHERE a.table_name = 'job' AND a.row_id = $1 AND a.action IN ('create', 'update', 'delete') ORDER BY a.at, a.id`, [id]);
  return rows;
}

// Admin only (the route enforces it). Lines and attribute lists are sent whole and replace the old ones.
async function updateJob(actor, id, input) {
  await tx(async (c) => {
    const { rows: [locked] } = await c.query('SELECT id FROM job WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!locked) throw httpError(404, 'job not found');
    const before = await load(c, id);
    const p = clean(input, { canSeeMoney: true, partial: true });
    if (p.party_id) await partyOk(c, p.party_id);
    const flat = (j) => ({ ...Object.fromEntries(Object.entries(j).filter(([k]) => ['received_date', 'party_id', 'supplier_challan_no', 'buyer', 'vehicle_no', 'order_no', 'program_no', 'transport_cost', 'conveyance', 'program_qty', 'rate', 'fabric_type'].includes(k))), lines: j.lines, attributes: j.attributes });
    const after = { ...flat(before), ...p };
    const { oldValues, newValues, changed } = diff(flat(before), after);
    if (!changed) return;
    const scalarCols = Object.keys(newValues).filter((k) => k !== 'lines' && k !== 'attributes');
    const sets = [...scalarCols.map((k, i) => `${k} = $${i + 1}`), `updated_at = now()`, `updated_by = $${scalarCols.length + 1}`];
    await c.query(`UPDATE job SET ${sets.join(', ')} WHERE id = $${scalarCols.length + 2}`, [...scalarCols.map((k) => newValues[k]), actor.id, id]);
    if ('lines' in newValues || 'attributes' in newValues) await writeChildren(c, id, after.lines, after.attributes);
    await writeAudit(c, { userId: actor.id, table: 'job', rowId: id, action: 'update', oldValues, newValues });
  });
  return getJob(id, { canSeeMoney: true });
}

async function deleteJob(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [locked] } = await c.query('SELECT id FROM job WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!locked) throw httpError(404, 'job not found');
    const before = await load(c, id);
    await c.query('UPDATE job SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'job', rowId: id, action: 'delete', oldValues: { job_id: before.job_id }, reason });
  });
}

module.exports = { createJob, getJob, listJobs, jobHistory, updateJob, deleteJob };
