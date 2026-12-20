const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');

const FIELDS = ['name_en', 'name_bn', 'phone', 'address', 'opening_receivable', 'opening_payable', 'opening_as_of', 'active'];
const SIMILARITY = 0.45; // Maltikraft vs Multikraft is about 0.5

function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

function clean(input) {
  const out = {};
  for (const f of FIELDS) if (input[f] !== undefined) out[f] = input[f] === '' ? null : input[f];
  // A blank opening balance means none, not unknown: the columns cannot be empty.
  for (const f of ['opening_receivable', 'opening_payable']) if (f in out && out[f] === null) out[f] = 0;
  if (out.name_en !== undefined) out.name_en = String(out.name_en || '').trim();
  return out;
}

function validate(p, { creating }) {
  if (creating && !p.name_en) throw httpError(400, 'name_en is required');
  if (p.name_en !== undefined && !p.name_en) throw httpError(400, 'name_en cannot be empty');
  for (const f of ['opening_receivable', 'opening_payable']) {
    if (p[f] !== undefined && p[f] !== null && !(Number(p[f]) >= 0)) throw httpError(400, `${f} must be zero or more`);
  }
}

async function findSimilar(client, nameEn, nameBn, excludeId = 0) {
  const { rows } = await client.query(
    `SELECT id, name_en, name_bn,
            greatest(similarity(lower(name_en), lower($1)), CASE WHEN $2::text IS NULL OR name_bn IS NULL THEN 0 ELSE similarity(name_bn, $2) END) AS score
       FROM party
      WHERE deleted_at IS NULL AND id <> $3
        AND (similarity(lower(name_en), lower($1)) >= $4
             OR ($2::text IS NOT NULL AND name_bn IS NOT NULL AND similarity(name_bn, $2) >= $4))
      ORDER BY score DESC LIMIT 5`,
    [nameEn, nameBn || null, excludeId, SIMILARITY]
  );
  return rows.map((r) => ({ id: r.id, name_en: r.name_en, name_bn: r.name_bn, score: Number(Number(r.score).toFixed(2)) }));
}

// A similar name gives a warning (409) unless the caller repeats the request with confirm: true.
async function createParty(actor, input, { confirm = false } = {}) {
  const p = clean(input);
  validate(p, { creating: true });
  return tx(async (c) => {
    const similar = await findSimilar(c, p.name_en, p.name_bn);
    if (similar.length && !confirm) throw httpError(409, 'similar party name exists', { similar });
    const cols = Object.keys(p);
    let row;
    try {
      ({ rows: [row] } = await c.query(
        `INSERT INTO party (${cols.join(', ')}, created_by, updated_by)
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING *`,
        [...cols.map((k) => p[k]), actor.id]
      ));
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'a party with this English name already exists');
      throw err;
    }
    await writeAudit(c, { userId: actor.id, table: 'party', rowId: row.id, action: 'create', newValues: p });
    if (similar.length) await writeAudit(c, { userId: actor.id, table: 'party', rowId: row.id, action: 'warning', newValues: { similar } });
    return { party: row, similar };
  });
}

async function listParties({ q, includeInactive = false, limit = 5000, offset = 0 } = {}) {
  const params = [];
  let where = 'deleted_at IS NULL';
  if (!includeInactive) where += ' AND active';
  let order = 'lower(name_en)';
  if (q) {
    params.push(q);
    // Substring matches first, then typo-tolerant trigram matches, in English or Bangla.
    where += ` AND (name_en ILIKE '%' || $1 || '%' OR name_bn ILIKE '%' || $1 || '%'
                    OR similarity(lower(name_en), lower($1)) >= 0.3 OR similarity(name_bn, $1) >= 0.3)`;
    order = `greatest(similarity(lower(name_en), lower($1)), coalesce(similarity(name_bn, $1), 0)) DESC, lower(name_en)`;
  }
  params.push(Math.min(Number(limit) || 5000, 5000), Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT * FROM party WHERE ${where} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return rows;
}

async function getParty(id) {
  const { rows } = await pool.query('SELECT * FROM party WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw httpError(404, 'party not found');
  return rows[0];
}

// The View screen shows each changed field's old value struck through with the new one beneath it.
async function partyHistory(id) {
  const { rows } = await pool.query(
    `SELECT a.at, a.action, a.old_values, a.new_values, a.reason, u.full_name AS by
       FROM audit_log a LEFT JOIN app_user u ON u.id = a.user_id
      WHERE a.table_name = 'party' AND a.row_id = $1 AND a.action IN ('create', 'update', 'delete') ORDER BY a.at, a.id`,
    [id]
  );
  return rows;
}

// Admin only (the route enforces it).
async function updateParty(actor, id, input, { confirm = false } = {}) {
  const p = clean(input);
  validate(p, { creating: false });
  return tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM party WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    const before = rows[0];
    if (!before) throw httpError(404, 'party not found');
    const { oldValues, newValues, changed } = diff(before, p);
    if (!changed) return { party: before, similar: [] };
    let similar = [];
    if (newValues.name_en !== undefined || newValues.name_bn !== undefined) {
      similar = await findSimilar(c, p.name_en ?? before.name_en, p.name_bn ?? before.name_bn, id);
      if (similar.length && !confirm) throw httpError(409, 'similar party name exists', { similar });
    }
    const cols = Object.keys(newValues);
    let row;
    try {
      ({ rows: [row] } = await c.query(
        `UPDATE party SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1}
          WHERE id = $${cols.length + 2} RETURNING *`,
        [...cols.map((k) => newValues[k]), actor.id, id]
      ));
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'a party with this English name already exists');
      throw err;
    }
    await writeAudit(c, { userId: actor.id, table: 'party', rowId: id, action: 'update', oldValues, newValues });
    return { party: row, similar };
  });
}

async function deleteParty(actor, id, reason = null) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM party WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!rows[0]) throw httpError(404, 'party not found');
    await c.query('UPDATE party SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'party', rowId: id, action: 'delete', oldValues: rows[0], reason });
  });
}

module.exports = { createParty, listParties, getParty, partyHistory, updateParty, deleteParty };
