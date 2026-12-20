const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const num = (v) => Number(v);

// ---- Yarn in store, per Job: received - returned - delivered - used in production + Balance Yarn left on machines ----
async function yarnStock({ q, onlyInStock } = {}) {
  const params = [];
  let where = 'j.deleted_at IS NULL';
  if (q) { params.push(`%${String(q).trim()}%`); where += ` AND (j.job_id ILIKE $1 OR p.name_en ILIKE $1 OR p.name_bn ILIKE $1)`; }
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT j.id AS job_pk, j.job_id AS job_code, p.name_en AS party_name_en, p.name_bn AS party_name_bn, j.fabric_type,
              COALESCE((SELECT sum(qty) FROM job_yarn_line WHERE job_id = j.id), 0)::float8 AS received,
              COALESCE((SELECT sum(m.delivery_qty) FROM yarn_movement m JOIN challan c ON c.id = m.challan_id
                         WHERE m.job_id = j.id AND c.kind = 'yarn_return' AND c.deleted_at IS NULL), 0)::float8 AS returned,
              COALESCE((SELECT sum(m.delivery_qty) FROM yarn_movement m JOIN challan c ON c.id = m.challan_id
                         WHERE m.job_id = j.id AND c.kind = 'yarn_delivery' AND c.deleted_at IS NULL), 0)::float8 AS delivered,
              COALESCE((SELECT sum(qty) FROM production_entry WHERE job_id = j.id AND deleted_at IS NULL), 0)::float8 AS used,
              COALESCE((SELECT sum(qty) FROM balance_yarn WHERE job_id = j.id), 0)::float8 AS balance
         FROM job j JOIN party p ON p.id = j.party_id WHERE ${where}) s
      ${onlyInStock ? 'WHERE received - returned - delivered - used + balance <> 0' : ''}
      ORDER BY job_code`, params);
  const out = rows.map((r) => ({ ...r, stock: round3(r.received - r.returned - r.delivered - r.used + r.balance) }));
  return { rows: out, totals: sum(out, ['received', 'returned', 'delivered', 'used', 'balance', 'stock']) };
}

// ---- Fabrics in store, per Job: made in production + received back - delivered ----
async function fabricsStock({ q, onlyInStock } = {}) {
  const params = [];
  let where = 'j.deleted_at IS NULL';
  if (q) { params.push(`%${String(q).trim()}%`); where += ` AND (j.job_id ILIKE $1 OR p.name_en ILIKE $1 OR p.name_bn ILIKE $1)`; }
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT j.id AS job_pk, j.job_id AS job_code, p.name_en AS party_name_en, p.name_bn AS party_name_bn, j.fabric_type,
              COALESCE((SELECT sum(qty) FROM production_entry WHERE job_id = j.id AND deleted_at IS NULL), 0)::float8 AS produced,
              COALESCE((SELECT sum(m.qty) FROM fabrics_movement m JOIN challan c ON c.id = m.challan_id
                         WHERE m.job_id = j.id AND c.kind = 'fabrics_received' AND c.deleted_at IS NULL), 0)::float8 AS received,
              COALESCE((SELECT sum(m.qty) FROM fabrics_movement m JOIN challan c ON c.id = m.challan_id
                         WHERE m.job_id = j.id AND c.kind = 'fabrics_delivery' AND c.deleted_at IS NULL), 0)::float8 AS delivered
         FROM job j JOIN party p ON p.id = j.party_id WHERE ${where}) s
      ${onlyInStock ? 'WHERE produced + received - delivered <> 0' : ''}
      ORDER BY job_code`, params);
  const out = rows.map((r) => ({ ...r, stock: round3(r.produced + r.received - r.delivered) }));
  return { rows: out, totals: sum(out, ['produced', 'received', 'delivered', 'stock']) };
}

const round3 = (n) => Math.round(n * 1000) / 1000;
const sum = (rows, keys) => Object.fromEntries(keys.map((k) => [k, round3(rows.reduce((a, r) => a + r[k], 0))]));

// ---- Items ----
// Stock = in - out. Average cost = money paid in / quantity in; stock value = stock x average cost (money access only).
async function listItems({ q, canSeeMoney, lowOnly }) {
  const params = [];
  let where = 'i.deleted_at IS NULL';
  if (q) { params.push(`%${String(q).trim()}%`); where += ' AND i.name ILIKE $1'; }
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT i.id, i.name, i.category, i.unit, i.reorder_level::float8 AS reorder_level, i.active,
              COALESCE(sum(m.qty) FILTER (WHERE m.direction = 'in'), 0)::float8 AS qty_in,
              COALESCE(sum(m.qty) FILTER (WHERE m.direction = 'out'), 0)::float8 AS qty_out,
              COALESCE(sum(m.qty * m.unit_cost) FILTER (WHERE m.direction = 'in'), 0)::float8 AS cost_in
         FROM store_item i LEFT JOIN store_movement m ON m.item_id = i.id AND m.deleted_at IS NULL
        WHERE ${where} GROUP BY i.id) s ORDER BY name`, params);
  let out = rows.map((r) => {
    const stock = round3(r.qty_in - r.qty_out);
    const avg = r.qty_in > 0 ? r.cost_in / r.qty_in : 0;
    const row = { id: r.id, name: r.name, category: r.category, unit: r.unit, reorder_level: r.reorder_level, active: r.active,
      qty_in: r.qty_in, qty_out: r.qty_out, stock, low: r.active && r.reorder_level > 0 && stock <= r.reorder_level };
    if (canSeeMoney) { row.avg_cost = Math.round(avg * 100) / 100; row.value = Math.round(stock * avg * 100) / 100; }
    return row;
  });
  if (lowOnly) out = out.filter((r) => r.low);
  const totals = { low: out.filter((r) => r.low).length };
  if (canSeeMoney) totals.value = Math.round(out.reduce((a, r) => a + r.value, 0) * 100) / 100;
  return { rows: out, totals };
}

function cleanItem(input, partial) {
  const out = {};
  if (input.name !== undefined || !partial) { out.name = text(input.name); if (!out.name) throw httpError(400, 'name is required'); }
  if (input.category !== undefined) {
    if (!['consumable', 'spare', 'raw'].includes(input.category)) throw httpError(400, 'category must be consumable, spare or raw');
    out.category = input.category;
  }
  if (input.unit !== undefined) out.unit = text(input.unit) || 'pcs';
  if (input.reorder_level !== undefined && input.reorder_level !== '') {
    if (!(num(input.reorder_level) >= 0)) throw httpError(400, 'reorder level must be zero or more');
    out.reorder_level = num(input.reorder_level);
  } else if (input.reorder_level === '') out.reorder_level = 0;
  if (input.active !== undefined) {
    if (typeof input.active !== 'boolean') throw httpError(400, 'active must be true or false');
    out.active = input.active;
  }
  return out;
}

async function saveItem(actor, id, input) {
  const patch = cleanItem(input, !!id);
  return tx(async (c) => {
    try {
      if (!id) {
        const cols = Object.keys(patch);
        const { rows: [it] } = await c.query(
          `INSERT INTO store_item (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING *`,
          [...cols.map((k) => patch[k]), actor.id]);
        await writeAudit(c, { userId: actor.id, table: 'store_item', rowId: it.id, action: 'create', newValues: patch });
        return it;
      }
      const { rows: [before] } = await c.query('SELECT * FROM store_item WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!before) throw httpError(404, 'item not found');
      const { oldValues, newValues, changed } = diff(before, patch);
      if (!changed) return before;
      const cols = Object.keys(newValues);
      const { rows: [it] } = await c.query(
        `UPDATE store_item SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2} RETURNING *`,
        [...cols.map((k) => newValues[k]), actor.id, id]);
      await writeAudit(c, { userId: actor.id, table: 'store_item', rowId: id, action: 'update', oldValues, newValues });
      return it;
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'an item with this name already exists');
      throw err;
    }
  });
}

async function deleteItem(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [it] } = await c.query('SELECT id FROM store_item WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!it) throw httpError(404, 'item not found');
    const { rows: [{ n }] } = await c.query('SELECT count(*)::int AS n FROM store_movement WHERE item_id = $1 AND deleted_at IS NULL', [id]);
    if (n > 0) throw httpError(409, 'this item has movements; switch it off instead');
    await c.query('UPDATE store_item SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'store_item', rowId: id, action: 'delete', reason });
  });
}

// ---- Movements ----
function cleanMovement(input, partial) {
  const out = {};
  if (input.move_date !== undefined || !partial) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.move_date || ''))) throw httpError(400, 'move_date is required (YYYY-MM-DD)');
    out.move_date = input.move_date;
  }
  if (input.item_id !== undefined || !partial) { if (!Number(input.item_id)) throw httpError(400, 'item is required'); out.item_id = Number(input.item_id); }
  if (input.direction !== undefined || !partial) {
    if (!['in', 'out'].includes(input.direction)) throw httpError(400, 'direction must be in or out');
    out.direction = input.direction;
  }
  if (input.qty !== undefined || !partial) { if (!(num(input.qty) > 0)) throw httpError(400, 'qty must be more than zero'); out.qty = num(input.qty); }
  if (input.unit_cost !== undefined && input.unit_cost !== '') {
    if (!(num(input.unit_cost) >= 0)) throw httpError(400, 'cost must be zero or more');
    out.unit_cost = num(input.unit_cost);
  }
  for (const f of ['party_or_to', 'remarks']) if (input[f] !== undefined) out[f] = text(input[f]);
  return out;
}

async function stockOf(c, itemId) {
  const { rows: [r] } = await c.query(
    `SELECT COALESCE(sum(CASE direction WHEN 'in' THEN qty ELSE -qty END), 0)::float8 AS stock FROM store_movement WHERE item_id = $1 AND deleted_at IS NULL`, [itemId]);
  return r.stock;
}

// Taking out more than is in store only warns: 409 with `over`, repeat with confirm: true.
async function addMovement(actor, input, { canSeeMoney }) {
  const m = cleanMovement(input, false);
  if (!canSeeMoney) delete m.unit_cost;      // a user without money access cannot set a cost
  if (m.direction === 'out') delete m.unit_cost;
  return tx(async (c) => {
    const { rows: [it] } = await c.query('SELECT id, active FROM store_item WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [m.item_id]);
    if (!it) throw httpError(404, 'item not found');
    if (!it.active) throw httpError(400, 'this item is switched off');
    if (m.direction === 'out' && !input.confirm) {
      const stock = await stockOf(c, m.item_id);
      if (m.qty > stock) throw Object.assign(httpError(409, 'more than is in store'), { over: { stock, asked: m.qty } });
    }
    const cols = Object.keys(m);
    const { rows: [row] } = await c.query(
      `INSERT INTO store_movement (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING *`,
      [...cols.map((k) => m[k]), actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'store_movement', rowId: row.id, action: 'create', newValues: m });
    if (m.direction === 'out' && input.confirm) {
      const stock = await stockOf(c, m.item_id) + m.qty;
      if (m.qty > stock) await writeAudit(c, { userId: actor.id, table: 'store_movement', rowId: row.id, action: 'override', newValues: { stock_before: stock, taken: m.qty } });
    }
    return row;
  });
}

async function listMovements(itemId, { canSeeMoney }) {
  const { rows } = await pool.query(
    `SELECT id, to_char(move_date, 'YYYY-MM-DD') AS move_date, direction, qty::float8 AS qty, unit_cost::float8 AS unit_cost, party_or_to, remarks
       FROM store_movement WHERE item_id = $1 AND deleted_at IS NULL ORDER BY move_date DESC, id DESC`, [itemId]);
  return rows.map((r) => { if (!canSeeMoney) delete r.unit_cost; return r; });
}

async function updateMovement(actor, id, input) {
  const patch = cleanMovement(input, true);
  delete patch.item_id;
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM store_movement WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'movement not found');
    const { oldValues, newValues, changed } = diff(before, patch);
    if (!changed) return before;
    const cols = Object.keys(newValues);
    const { rows: [row] } = await c.query(
      `UPDATE store_movement SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2} RETURNING *`,
      [...cols.map((k) => newValues[k]), actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'store_movement', rowId: id, action: 'update', oldValues, newValues });
    return row;
  });
}

async function deleteMovement(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [m] } = await c.query('SELECT id FROM store_movement WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!m) throw httpError(404, 'movement not found');
    await c.query('UPDATE store_movement SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'store_movement', rowId: id, action: 'delete', reason });
  });
}

module.exports = { yarnStock, fabricsStock, listItems, saveItem, deleteItem, addMovement, listMovements, updateMovement, deleteMovement };
