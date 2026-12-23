const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const checkMonth = (m) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''))) throw httpError(400, 'month must look like 2026-12'); return m; };
const daysInMonth = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };
const fridays = (m) => Array.from({ length: daysInMonth(m) }, (_, i) => i + 1).filter((d) => new Date(`${m}-${String(d).padStart(2, '0')}T00:00:00Z`).getUTCDay() === 5).length;

const MONEY = ['gross', 'ot_allowance', 'double_mc', 'night_bill', 'attendance_bonus', 'mobile_bill', 'deduction'];
const DAYS = ['dom', 'work_days', 'absent', 'present', 'ot_days'];
const TEXT = ['name_en', 'name_bn', 'designation'];
const COLS = `id, position, employee_id, to_char(joining_date, 'YYYY-MM-DD') AS joining_date, name_en, name_bn, designation, gross::float8 AS gross, dom, work_days, absent::float8 AS absent, present::float8 AS present, ot_days::float8 AS ot_days,
  ot_allowance::float8 AS ot_allowance, double_mc::float8 AS double_mc, night_bill::float8 AS night_bill, attendance_bonus::float8 AS attendance_bonus, mobile_bill::float8 AS mobile_bill, deduction::float8 AS deduction`;

// Figures derived from the typed cells. Whole taka, as on the client's sheet.
function derive(r) {
  const perDay = r.dom ? Math.round(r.gross / r.dom) : 0;
  const totalSalary = r.dom ? Math.round((r.gross / r.dom) * r.present) : 0;
  const extras = [r.ot_allowance, r.double_mc, r.night_bill, r.attendance_bonus, r.mobile_bill].reduce((s, x) => s + Math.round(x), 0);
  return { ...r, per_day: perDay, total_salary: totalSalary, total_amount: totalSalary + extras - Math.round(r.deduction) };
}

async function getSheet(month) {
  checkMonth(month);
  const { rows: [s] } = await pool.query(`SELECT status, finalized_at FROM salary_sheet WHERE period = $1`, [`${month}-01`]);
  if (!s) return { month, exists: false, status: null, rows: [], totals: null };
  const { rows } = await pool.query(`SELECT ${COLS} FROM salary_row WHERE period = $1 AND deleted_at IS NULL ORDER BY position, id`, [`${month}-01`]);
  const list = rows.map(derive);
  const sum = (k) => list.reduce((a, r) => a + r[k], 0);
  return { month, exists: true, status: s.status, finalized_at: s.finalized_at, rows: list,
    totals: { gross: sum('gross'), total_salary: sum('total_salary'), ot_allowance: sum('ot_allowance'), double_mc: sum('double_mc'), night_bill: sum('night_bill'),
      attendance_bonus: sum('attendance_bonus'), mobile_bill: sum('mobile_bill'), deduction: sum('deduction'), total_amount: sum('total_amount') } };
}

// New month: copies names, designations and salaries from the latest earlier month, everything else starts at zero.
async function createSheet(actor, month) {
  checkMonth(month);
  const dom = daysInMonth(month);
  const work = dom - fridays(month);
  await tx(async (c) => {
    const { rows: [have] } = await c.query(`SELECT 1 FROM salary_sheet WHERE period = $1`, [`${month}-01`]);
    if (have) throw httpError(409, 'this month already has a salary sheet');
    await c.query(`INSERT INTO salary_sheet (period, created_by) VALUES ($1, $2)`, [`${month}-01`, actor.id]);
    const { rows: [prev] } = await c.query(`SELECT max(period) AS p FROM salary_sheet WHERE period < $1`, [`${month}-01`]);
    let n = 0;
    const { rows: emps } = await c.query(`SELECT id, name_en, name_bn, designation, monthly_salary AS gross, joining_date FROM employee WHERE deleted_at IS NULL AND active ORDER BY lower(name_en), id`);
    if (emps.length) {
      for (const e of emps) {
        n += 1;
        await c.query(`INSERT INTO salary_row (period, position, employee_id, joining_date, name_en, name_bn, designation, gross, dom, work_days, present, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::smallint,$10,$9::numeric,$11,$11)`,
          [`${month}-01`, n, e.id, e.joining_date, e.name_en, e.name_bn, e.designation, e.gross, dom, work, actor.id]);
      }
    } else if (prev.p) {
      const { rows } = await c.query(`SELECT name_en, name_bn, designation, gross FROM salary_row WHERE period = $1 AND deleted_at IS NULL ORDER BY position, id`, [prev.p]);
      for (const r of rows) {
        n += 1;
        await c.query(`INSERT INTO salary_row (period, position, name_en, name_bn, designation, gross, dom, work_days, present, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7::smallint,$8,$7::numeric,$9,$9)`,
          [`${month}-01`, n, r.name_en, r.name_bn, r.designation, r.gross, dom, work, actor.id]);
      }
    }
    await writeAudit(c, { userId: actor.id, table: 'salary_sheet', rowId: Number(month.replace('-', '')), action: 'create', newValues: { month, copied_rows: n } });
  });
  return getSheet(month);
}

async function openSheet(c, month) {
  const { rows: [s] } = await c.query(`SELECT status FROM salary_sheet WHERE period = $1 FOR UPDATE`, [`${month}-01`]);
  if (!s) throw httpError(404, 'no salary sheet for this month');
  if (s.status === 'final') throw httpError(409, 'the sheet is final; ask the Admin to reopen it');
}

async function addRow(actor, month, input = {}) {
  checkMonth(month);
  const dom = daysInMonth(month);
  let id;
  await tx(async (c) => {
    await openSheet(c, month);
    let name = String(input.name_en || '').trim(); let nameBn = input.name_bn || null; let desig = input.designation || null; let gross = Number(input.gross) || 0; let join = null; let empId = null;
    if (input.employee_id) {
      const { rows: [e] } = await c.query(`SELECT id, name_en, name_bn, designation, monthly_salary::float8 AS gross, joining_date FROM employee WHERE id = $1 AND deleted_at IS NULL`, [Number(input.employee_id)]);
      if (!e) throw httpError(400, 'that employee does not exist');
      const { rows: [dup] } = await c.query(`SELECT 1 FROM salary_row WHERE period = $1 AND employee_id = $2 AND deleted_at IS NULL`, [`${month}-01`, e.id]);
      if (dup) throw httpError(409, 'this employee is already on the sheet');
      ({ name_en: name, name_bn: nameBn, designation: desig, gross, joining_date: join } = e); empId = e.id;
    }
    if (!name) throw httpError(400, 'name is required');
    if (gross < 0) throw httpError(400, 'salary cannot be negative');
    const { rows: [m] } = await c.query(`SELECT COALESCE(max(position), 0) + 1 AS p FROM salary_row WHERE period = $1`, [`${month}-01`]);
    const { rows: [r] } = await c.query(
      `INSERT INTO salary_row (period, position, employee_id, joining_date, name_en, name_bn, designation, gross, dom, work_days, present, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::smallint,$10,$9::numeric,$11,$11) RETURNING id`,
      [`${month}-01`, m.p, empId, join, name, nameBn, desig, gross, dom, dom - fridays(month), actor.id]);
    id = r.id;
    await writeAudit(c, { userId: actor.id, table: 'salary_row', rowId: id, action: 'create', newValues: { month, name_en: name, gross, employee_id: empId } });
  });
  return id;
}

// One cell. Changing days keeps the sheet's rule: Present = DOM - Absent, unless Present itself is what was typed.
async function updateCell(actor, id, input = {}) {
  if (['name_en', 'name_bn', 'designation', 'gross', 'dom', 'work_days', 'joining_date'].some((k) => k in input)) throw httpError(400, 'name, designation, salary, joining date, days of month and work days come from the Employee page; change them there');
  const keys = Object.keys(input).filter((k) => [...TEXT, ...MONEY, ...DAYS].includes(k));
  if (keys.length !== 1) throw httpError(400, 'change one cell at a time');
  const key = keys[0];
  let value = input[key];
  if (TEXT.includes(key)) { value = String(value ?? '').trim() || null; if (key === 'name_en' && !value) throw httpError(400, 'name is required'); }
  else {
    value = Number(value === '' || value == null ? 0 : value);
    if (!Number.isFinite(value) || value < 0) throw httpError(400, 'enter a number, zero or more');
    if (DAYS.includes(key) && value > (key === 'ot_days' ? 62 : 31)) throw httpError(400, 'too many days');
  }
  await tx(async (c) => {
    const { rows: [before] } = await c.query(`SELECT *, to_char(period, 'YYYY-MM') AS month FROM salary_row WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id]);
    if (!before) throw httpError(404, 'row not found');
    await openSheet(c, before.month);
    const patch = { [key]: value };
    if (key === 'absent') patch.present = Math.max(0, Number(before.dom) - value);
    if (key === 'dom') patch.present = Math.max(0, value - Number(before.absent));
    if ((patch.present ?? 0) > 31) throw httpError(400, 'too many days');
    const sets = Object.keys(patch).map((k, i) => `${k} = $${i + 2}`);
    await c.query(`UPDATE salary_row SET ${sets.join(', ')}, updated_by = $${sets.length + 2}, updated_at = now() WHERE id = $1`, [id, ...Object.values(patch), actor.id]);
    const num = (v) => (v === null || v === undefined || typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
    const { oldValues, newValues, changed } = diff(Object.fromEntries(Object.keys(patch).map((k) => [k, num(before[k])])), patch);
    if (changed) await writeAudit(c, { userId: actor.id, table: 'salary_row', rowId: id, action: 'update', oldValues, newValues });
  });
  const { rows: [r] } = await pool.query(`SELECT ${COLS} FROM salary_row WHERE id = $1`, [id]);
  return derive(r);
}

async function deleteRow(actor, id) {
  await tx(async (c) => {
    const { rows: [r] } = await c.query(`SELECT name_en, to_char(period, 'YYYY-MM') AS month FROM salary_row WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id]);
    if (!r) throw httpError(404, 'row not found');
    await openSheet(c, r.month);
    await c.query(`UPDATE salary_row SET deleted_at = now(), updated_by = $2 WHERE id = $1`, [id, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'salary_row', rowId: id, action: 'delete', oldValues: { name_en: r.name_en, month: r.month } });
  });
}

async function setStatus(actor, month, status) {
  checkMonth(month);
  await tx(async (c) => {
    const { rows: [s] } = await c.query(`SELECT status FROM salary_sheet WHERE period = $1 FOR UPDATE`, [`${month}-01`]);
    if (!s) throw httpError(404, 'no salary sheet for this month');
    if (s.status === status) throw httpError(409, `the sheet is already ${status}`);
    await c.query(`UPDATE salary_sheet SET status = $2, finalized_by = $3, finalized_at = CASE WHEN $2 = 'final' THEN now() END WHERE period = $1`, [`${month}-01`, status, status === 'final' ? actor.id : null]);
    await writeAudit(c, { userId: actor.id, table: 'salary_sheet', rowId: Number(month.replace('-', '')), action: status === 'final' ? 'approve' : 'unapprove', newValues: { month, status } });
  });
  return getSheet(month);
}

module.exports = { getSheet, createSheet, addRow, updateCell, deleteRow, setStatus };
