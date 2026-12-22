'use strict';
const { pool, tx } = require('./db');
const { writeAudit } = require('./audit');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const T = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const FIELDS = ['name_en', 'name_bn', 'designation', 'joining_date', 'father_name', 'mother_name', 'nid_no', 'phone', 'nominee_name', 'nominee_phone', 'nominee_relation'];
const COLS = `id, code, name_en, name_bn, designation, monthly_salary::float8 AS salary, to_char(joining_date, 'YYYY-MM-DD') AS joining_date,
  father_name, mother_name, nid_no, phone, nominee_name, nominee_phone, nominee_relation, active, (photo IS NOT NULL) AS has_photo`;

async function list({ all = false } = {}) {
  const { rows } = await pool.query(`SELECT ${COLS} FROM employee WHERE deleted_at IS NULL ${all ? '' : 'AND active'} ORDER BY lower(name_en), id`);
  return rows;
}
async function get(id) {
  const { rows: [r] } = await pool.query(`SELECT ${COLS} FROM employee WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!r) throw httpError(404, 'employee not found');
  return r;
}

function clean(input) {
  const out = {};
  for (const f of FIELDS) if (input[f] !== undefined) out[f] = T(input[f]);
  if (input.name_en !== undefined && !out.name_en) throw httpError(400, 'name is required');
  if (out.joining_date && !/^\d{4}-\d{2}-\d{2}$/.test(out.joining_date)) throw httpError(400, 'joining date must be a date');
  if (input.salary !== undefined) {
    const n = Number(input.salary);
    if (!Number.isFinite(n) || n < 0) throw httpError(400, 'salary must be zero or more');
    out.monthly_salary = n;
  }
  if (input.active !== undefined) out.active = !!input.active;
  return out;
}

async function save(actor, id, input) {
  const p = clean(input);
  return tx(async (c) => {
    if (!id) {
      if (!p.name_en) throw httpError(400, 'name is required');
      const { rows: [n] } = await c.query(`SELECT coalesce(max(substring(code from '^E(\\d+)$')::int), 0) + 1 AS n FROM employee`);
      const code = `E${String(n.n).padStart(3, '0')}`;
      const cols = ['code', 'created_by', 'updated_by', ...Object.keys(p).filter((k) => k !== 'monthly_salary'), 'monthly_salary'];
      const vals = [code, actor.id, actor.id, ...Object.keys(p).filter((k) => k !== 'monthly_salary').map((k) => p[k]), p.monthly_salary ?? 0];
      const { rows: [r] } = await c.query(`INSERT INTO employee (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, vals);
      await writeAudit(c, { userId: actor.id, table: 'employee', rowId: r.id, action: 'create', newValues: { code, ...p } });
      return r.id;
    }
    const { rows: [old] } = await c.query('SELECT id FROM employee WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!old) throw httpError(404, 'employee not found');
    const keys = Object.keys(p);
    if (keys.length) {
      await c.query(`UPDATE employee SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now(), updated_by = $2 WHERE id = $1`, [id, actor.id, ...keys.map((k) => p[k])]);
      await writeAudit(c, { userId: actor.id, table: 'employee', rowId: id, action: 'update', newValues: p });
    }
    return id;
  });
}

function mimeOf(buf) {
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}
async function setPhoto(actor, id, base64) {
  const buf = Buffer.from(String(base64 || ''), 'base64');
  const mime = mimeOf(buf);
  if (!mime) throw httpError(400, 'the photo must be a PNG or JPEG picture');
  if (buf.length > 200 * 1024) throw httpError(400, 'the photo must be 200 KB or smaller');
  await tx(async (c) => {
    const r = await c.query('UPDATE employee SET photo = $2, photo_mime = $3, updated_at = now(), updated_by = $4 WHERE id = $1 AND deleted_at IS NULL', [id, buf, mime, actor.id]);
    if (!r.rowCount) throw httpError(404, 'employee not found');
    await writeAudit(c, { userId: actor.id, table: 'employee', rowId: id, action: 'update', newValues: { photo: 'uploaded' } });
  });
}
async function getPhoto(id) {
  const { rows: [r] } = await pool.query('SELECT photo, photo_mime FROM employee WHERE id = $1 AND deleted_at IS NULL', [id]);
  return r && r.photo ? { data: r.photo, mime: r.photo_mime } : null;
}
async function remove(actor, id) {
  await tx(async (c) => {
    const r = await c.query('UPDATE employee SET deleted_at = now(), deleted_by = $2, active = false WHERE id = $1 AND deleted_at IS NULL', [id, actor.id]);
    if (!r.rowCount) throw httpError(404, 'employee not found');
    await writeAudit(c, { userId: actor.id, table: 'employee', rowId: id, action: 'delete' });
  });
}
module.exports = { list, get, save, setPhoto, getPhoto, remove };
