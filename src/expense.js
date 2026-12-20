const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const { nextVoucherNo } = require('./numbering');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const round2 = (n) => Math.round(n * 100) / 100;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const monthStart = (month) => {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw httpError(400, 'month must look like 2026-12');
  return `${month}-01`;
};

// ---- Categories (the Admin keeps the list) ----
async function listCategories({ includeInactive = false } = {}) {
  const { rows } = await pool.query(`SELECT id, name_en, name_bn, active FROM expense_category WHERE deleted_at IS NULL ${includeInactive ? '' : 'AND active'} ORDER BY name_en`);
  return rows;
}
async function saveCategory(actor, id, input) {
  const patch = {};
  if (input.name_en !== undefined || !id) { patch.name_en = text(input.name_en); if (!patch.name_en) throw httpError(400, 'name is required'); }
  if (input.name_bn !== undefined) patch.name_bn = text(input.name_bn);
  if (input.active !== undefined) {
    if (typeof input.active !== 'boolean') throw httpError(400, 'active must be true or false');
    patch.active = input.active;
  }
  return tx(async (c) => {
    try {
      if (!id) {
        const cols = Object.keys(patch);
        const { rows: [r] } = await c.query(`INSERT INTO expense_category (${cols.join(', ')}, created_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING id, name_en, name_bn, active`, [...cols.map((k) => patch[k]), actor.id]);
        await writeAudit(c, { userId: actor.id, table: 'expense_category', rowId: r.id, action: 'create', newValues: patch });
        return r;
      }
      const { rows: [before] } = await c.query('SELECT * FROM expense_category WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!before) throw httpError(404, 'category not found');
      const { oldValues, newValues, changed } = diff(before, patch);
      if (!changed) return before;
      const cols = Object.keys(newValues);
      const { rows: [r] } = await c.query(`UPDATE expense_category SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${cols.length + 1} RETURNING id, name_en, name_bn, active`, [...cols.map((k) => newValues[k]), id]);
      await writeAudit(c, { userId: actor.id, table: 'expense_category', rowId: id, action: 'update', oldValues, newValues });
      return r;
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'a category with this name already exists');
      throw err;
    }
  });
}

// ---- Cash book ----
function cleanEntry(input, partial) {
  const out = {};
  if (input.entry_date !== undefined || !partial) { if (!isDate(input.entry_date)) throw httpError(400, 'entry_date is required (YYYY-MM-DD)'); out.entry_date = input.entry_date; }
  if (!partial) {
    if (!['expense', 'cash_received'].includes(input.kind)) throw httpError(400, 'kind must be expense or cash_received');
    out.kind = input.kind;
  }
  if (input.amount !== undefined || !partial) { if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero'); out.amount = Number(input.amount); }
  for (const f of ['description', 'received_by']) if (input[f] !== undefined) out[f] = text(input[f]);
  if (input.category_id !== undefined) out.category_id = input.category_id ? Number(input.category_id) : null;
  return out;
}

async function addEntry(actor, input) {
  const e = cleanEntry(input, false);
  if (e.kind === 'expense') {
    if (!e.category_id) throw httpError(400, 'category is required for an expense');
  } else { e.category_id = null; e.received_by = null; }
  return tx(async (c) => {
    if (e.category_id) {
      const { rows: [cat] } = await c.query('SELECT active FROM expense_category WHERE id = $1 AND deleted_at IS NULL', [e.category_id]);
      if (!cat) throw httpError(400, 'unknown category');
      if (!cat.active) throw httpError(400, 'this category is switched off');
    }
    if (e.kind === 'expense') e.voucher_no = await nextVoucherNo(c);
    const cols = Object.keys(e);
    const { rows: [row] } = await c.query(`INSERT INTO cash_entry (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING *`, [...cols.map((k) => e[k]), actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'cash_entry', rowId: row.id, action: 'create', newValues: e });
    return row;
  });
}

async function updateEntry(actor, id, input) {
  const patch = cleanEntry(input, true);
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM cash_entry WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'entry not found');
    if (before.kind === 'cash_received') { delete patch.category_id; delete patch.received_by; }
    else if (patch.category_id === null) throw httpError(400, 'category is required for an expense');
    const { oldValues, newValues, changed } = diff(before, patch);
    if (!changed) return before;
    const cols = Object.keys(newValues);
    const { rows: [row] } = await c.query(`UPDATE cash_entry SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2} RETURNING *`, [...cols.map((k) => newValues[k]), actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'cash_entry', rowId: id, action: 'update', oldValues, newValues });
    return row;
  });
}

async function deleteEntry(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [e] } = await c.query('SELECT id FROM cash_entry WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!e) throw httpError(404, 'entry not found');
    await c.query('UPDATE cash_entry SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'cash_entry', rowId: id, action: 'delete', reason });
  });
}

// One month: the amount brought forward (worked out from every earlier entry, never typed), the lines in entry order with a
// running Total cost and Balance, and the month's totals.
async function cashBook(month) {
  const start = monthStart(month);
  const { rows: [bf] } = await pool.query(
    `SELECT COALESCE(sum(CASE kind WHEN 'cash_received' THEN amount ELSE -amount END), 0)::float8 AS v FROM cash_entry WHERE deleted_at IS NULL AND entry_date < $1`, [start]);
  const { rows } = await pool.query(
    `SELECT e.id, to_char(e.entry_date, 'YYYY-MM-DD') AS entry_date, e.kind, e.category_id, c.name_en AS category_en, c.name_bn AS category_bn,
            e.description, e.received_by, e.amount::float8 AS amount, e.voucher_no
       FROM cash_entry e LEFT JOIN expense_category c ON c.id = e.category_id
      WHERE e.deleted_at IS NULL AND e.entry_date >= $1 AND e.entry_date < ($1::date + interval '1 month') ORDER BY e.entry_date, e.id`, [start]);
  let cost = 0, received = 0;
  const lines = rows.map((r) => {
    if (r.kind === 'expense') cost = round2(cost + r.amount); else received = round2(received + r.amount);
    return { ...r, total_cost: cost, balance: round2(bf.v + received - cost) };
  });
  return { month, brought_forward: round2(bf.v), rows: lines, totals: { cost, received, closing: round2(bf.v + received - cost) } };
}

async function getEntry(id) {
  const { rows: [r] } = await pool.query(
    `SELECT e.id, to_char(e.entry_date, 'YYYY-MM-DD') AS entry_date, e.kind, e.category_id, c.name_en AS category_en, c.name_bn AS category_bn,
            e.description, e.received_by, e.amount::float8 AS amount, e.voucher_no
       FROM cash_entry e LEFT JOIN expense_category c ON c.id = e.category_id WHERE e.id = $1 AND e.deleted_at IS NULL`, [id]);
  if (!r) throw httpError(404, 'entry not found');
  return r;
}

// ---- Debit Balance register: every name stays on each month's report until it is cleared ----
async function debitBalance(month) {
  const start = monthStart(month);
  const { rows } = await pool.query(
    `SELECT d.id, d.name, d.party_id, d.amount::float8 AS amount, d.note, to_char(d.period, 'YYYY-MM-DD') AS period, to_char(d.cleared_on, 'YYYY-MM-DD') AS cleared_on
       FROM debit_balance d
      WHERE d.deleted_at IS NULL AND d.period < ($1::date + interval '1 month')
        AND (d.cleared_on IS NULL OR d.cleared_on >= ($1::date + interval '1 month'))
      ORDER BY d.period, d.id`, [start]);
  return { month, rows, total: round2(rows.reduce((a, r) => a + r.amount, 0)) };
}

async function addDebit(actor, input) {
  const name = text(input.name);
  if (!name) throw httpError(400, 'name is required');
  if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero');
  const period = input.period ? monthStart(String(input.period).slice(0, 7)) : null;
  if (!period) throw httpError(400, 'period (month) is required');
  const partyId = input.party_id ? Number(input.party_id) : null;
  return tx(async (c) => {
    if (partyId) { const { rows } = await c.query('SELECT 1 FROM party WHERE id = $1 AND deleted_at IS NULL', [partyId]); if (!rows.length) throw httpError(400, 'unknown party'); }
    const { rows: [r] } = await c.query(`INSERT INTO debit_balance (period, name, party_id, amount, note, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING *`,
      [period, name, partyId, Number(input.amount), text(input.note), actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'debit_balance', rowId: r.id, action: 'create', newValues: { period, name, amount: Number(input.amount) } });
    return r;
  });
}

// Marking a row cleared (or putting it back) is the one change a non-Admin with the Debit Balance tick may make.
async function setCleared(actor, id, clearedOn) {
  if (clearedOn !== null && !isDate(clearedOn)) throw httpError(400, 'cleared date must look like 2026-12-18');
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM debit_balance WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'row not found');
    if (clearedOn === null && !actor.is_admin) throw httpError(403, 'only an Admin can put a cleared row back');
    const old = before.cleared_on ? new Intl.DateTimeFormat('en-CA').format(before.cleared_on) : null;
    const { rows: [r] } = await c.query('UPDATE debit_balance SET cleared_on = $1, updated_at = now(), updated_by = $2 WHERE id = $3 RETURNING *', [clearedOn, actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'debit_balance', rowId: id, action: 'update', oldValues: { cleared_on: old }, newValues: { cleared_on: clearedOn } });
    return r;
  });
}

async function updateDebit(actor, id, input) {
  const patch = {};
  if (input.name !== undefined) { patch.name = text(input.name); if (!patch.name) throw httpError(400, 'name is required'); }
  if (input.amount !== undefined) { if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero'); patch.amount = Number(input.amount); }
  if (input.note !== undefined) patch.note = text(input.note);
  if (input.period !== undefined) patch.period = monthStart(String(input.period).slice(0, 7));
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM debit_balance WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'row not found');
    const cmp = { ...before, amount: Number(before.amount), period: before.period && new Intl.DateTimeFormat('en-CA').format(before.period) };
    const { oldValues, newValues, changed } = diff(cmp, patch);
    if (!changed) return before;
    const cols = Object.keys(newValues);
    const { rows: [r] } = await c.query(`UPDATE debit_balance SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2} RETURNING *`, [...cols.map((k) => newValues[k]), actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'debit_balance', rowId: id, action: 'update', oldValues, newValues });
    return r;
  });
}

async function deleteDebit(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [r] } = await c.query('SELECT id FROM debit_balance WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!r) throw httpError(404, 'row not found');
    await c.query('UPDATE debit_balance SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'debit_balance', rowId: id, action: 'delete', reason });
  });
}

module.exports = { listCategories, saveCategory, addEntry, updateEntry, deleteEntry, cashBook, getEntry, debitBalance, addDebit, setCleared, updateDebit, deleteDebit };
