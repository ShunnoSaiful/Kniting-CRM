const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const round2 = (n) => Math.round(n * 100) / 100;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const checkMonth = (m) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''))) throw httpError(400, 'month must look like 2026-12'); return m; };
const daysInMonth = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };
const dayList = (m) => Array.from({ length: daysInMonth(m) }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`);
const isFriday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 5;

// ---- Employees ----
async function listEmployees({ includeInactive = false } = {}) {
  const { rows } = await pool.query(`SELECT id, code, name_en, name_bn, designation, monthly_salary::float8 AS monthly_salary, active FROM employee WHERE deleted_at IS NULL ${includeInactive ? '' : 'AND active'} ORDER BY code`);
  return rows;
}
async function saveEmployee(actor, id, input) {
  const patch = {};
  if (input.code !== undefined || !id) { patch.code = text(input.code); if (!patch.code) throw httpError(400, 'code is required'); }
  if (input.name_en !== undefined || !id) { patch.name_en = text(input.name_en); if (!patch.name_en) throw httpError(400, 'name is required'); }
  if (input.name_bn !== undefined) patch.name_bn = text(input.name_bn);
  if (input.designation !== undefined) patch.designation = text(input.designation);
  if (input.monthly_salary !== undefined || !id) { if (!(Number(input.monthly_salary) >= 0) || input.monthly_salary === '' || input.monthly_salary == null) throw httpError(400, 'monthly salary is required'); patch.monthly_salary = Number(input.monthly_salary); }
  if (input.active !== undefined) { if (typeof input.active !== 'boolean') throw httpError(400, 'active must be true or false'); patch.active = input.active; }
  return tx(async (c) => {
    try {
      if (!id) {
        const cols = Object.keys(patch);
        const { rows: [r] } = await c.query(`INSERT INTO employee (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING id`, [...cols.map((k) => patch[k]), actor.id]);
        await writeAudit(c, { userId: actor.id, table: 'employee', rowId: r.id, action: 'create', newValues: patch });
        return r.id;
      }
      const { rows: [before] } = await c.query('SELECT * FROM employee WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!before) throw httpError(404, 'employee not found');
      const { oldValues, newValues, changed } = diff({ ...before, monthly_salary: Number(before.monthly_salary) }, patch);
      if (changed) {
        const cols = Object.keys(newValues);
        await c.query(`UPDATE employee SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newValues[k]), actor.id, id]);
        await writeAudit(c, { userId: actor.id, table: 'employee', rowId: id, action: 'update', oldValues, newValues });
      }
      return id;
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'an employee with this code already exists');
      throw err;
    }
  });
}

// ---- Holidays (the Admin keeps the paid-holiday list) ----
async function listHolidays(year) {
  const { rows } = await pool.query(`SELECT to_char(holiday_date, 'YYYY-MM-DD') AS holiday_date, name FROM holiday WHERE ($1::int IS NULL OR extract(year FROM holiday_date) = $1) ORDER BY holiday_date`, [year || null]);
  return rows;
}
async function addHoliday(actor, input) {
  if (!isDate(input.holiday_date)) throw httpError(400, 'holiday_date is required (YYYY-MM-DD)');
  const name = text(input.name); if (!name) throw httpError(400, 'name is required');
  return tx(async (c) => {
    try { await c.query('INSERT INTO holiday (holiday_date, name) VALUES ($1, $2)', [input.holiday_date, name]); }
    catch (err) { if (err.code === '23505') throw httpError(409, 'this date is already a holiday'); throw err; }
    await writeAudit(c, { userId: actor.id, table: 'holiday', rowId: Number(input.holiday_date.replace(/-/g, '')), action: 'create', newValues: { holiday_date: input.holiday_date, name } });
  });
}
async function deleteHoliday(actor, date) {
  await tx(async (c) => {
    const { rowCount } = await c.query('DELETE FROM holiday WHERE holiday_date = $1', [date]);
    if (!rowCount) throw httpError(404, 'holiday not found');
    await writeAudit(c, { userId: actor.id, table: 'holiday', rowId: Number(String(date).replace(/-/g, '')), action: 'delete' });
  });
}

// ---- Attendance (by hand for now) ----
async function attendanceSheet(employeeId, month) {
  checkMonth(month);
  const { rows: [emp] } = await pool.query('SELECT id, code, name_en, name_bn FROM employee WHERE id = $1 AND deleted_at IS NULL', [employeeId]);
  if (!emp) throw httpError(404, 'employee not found');
  const { rows: att } = await pool.query(`SELECT to_char(work_date, 'YYYY-MM-DD') AS d, ot_hours::float8 AS ot FROM attendance WHERE employee_id = $1 AND to_char(work_date, 'YYYY-MM') = $2`, [employeeId, month]);
  const { rows: hol } = await pool.query(`SELECT to_char(holiday_date, 'YYYY-MM-DD') AS d, name FROM holiday WHERE to_char(holiday_date, 'YYYY-MM') = $1`, [month]);
  const { rows: [run] } = await pool.query(`SELECT id FROM pay_run WHERE employee_id = $1 AND period = $2 AND deleted_at IS NULL`, [employeeId, `${month}-01`]);
  const a = new Map(att.map((r) => [r.d, r.ot])); const h = new Map(hol.map((r) => [r.d, r.name]));
  return {
    employee: emp, month, locked: !!run,
    days: dayList(month).map((d) => ({ date: d, friday: isFriday(d), holiday: h.get(d) || null, present: a.has(d), ot_hours: a.get(d) || 0 })),
  };
}

// Saves the whole month for one worker. Refused once a pay run exists for that month (an Admin removes the run first).
async function saveAttendance(actor, input) {
  const month = checkMonth(input.month);
  const employeeId = Number(input.employee_id);
  if (!employeeId || !Array.isArray(input.days)) throw httpError(400, 'employee_id and days are required');
  const valid = new Set(dayList(month));
  const rows = [];
  for (const d of input.days) {
    if (!valid.has(d.date)) throw httpError(400, `${d.date} is not in ${month}`);
    if (!d.present) continue;
    const ot = d.ot_hours === '' || d.ot_hours == null ? 0 : Number(d.ot_hours);
    if (!(ot >= 0 && ot <= 24)) throw httpError(400, 'overtime hours must be between 0 and 24');
    rows.push([d.date, ot]);
  }
  return tx(async (c) => {
    const { rows: [emp] } = await c.query('SELECT id FROM employee WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [employeeId]);
    if (!emp) throw httpError(404, 'employee not found');
    const { rows: [run] } = await c.query(`SELECT id FROM pay_run WHERE employee_id = $1 AND period = $2 AND deleted_at IS NULL`, [employeeId, `${month}-01`]);
    if (run) throw httpError(409, 'a pay run already exists for this month; an Admin must remove it first');
    await c.query(`DELETE FROM attendance WHERE employee_id = $1 AND to_char(work_date, 'YYYY-MM') = $2`, [employeeId, month]);
    for (const [d, ot] of rows) await c.query(`INSERT INTO attendance (employee_id, work_date, ot_hours, method, reason, created_by) VALUES ($1,$2,$3,'manual',$4,$5)`, [employeeId, d, ot, text(input.reason) || 'Entered by hand', actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'attendance', rowId: employeeId, action: 'update', newValues: { month, days_present: rows.length, ot_hours: rows.reduce((a, r) => a + r[1], 0) } });
    return { days_present: rows.length };
  });
}

// ---- Advances and fines ----
async function listAdjustments(month) {
  checkMonth(month);
  const { rows } = await pool.query(
    `SELECT a.id, a.employee_id, e.code, e.name_en, to_char(a.entry_date, 'YYYY-MM-DD') AS entry_date, a.kind, a.amount::float8 AS amount, a.note, a.pay_run_id
       FROM pay_adjustment a JOIN employee e ON e.id = a.employee_id WHERE a.deleted_at IS NULL AND to_char(a.entry_date, 'YYYY-MM') = $1 ORDER BY a.entry_date, a.id`, [month]);
  return rows;
}
const ADDED = ['allowance', 'double_mc', 'night_bill', 'attendance_bonus', 'mobile_bill'];   // added to the month's pay
const ADJUSTMENTS = ['advance', 'fine', ...ADDED];
async function addAdjustment(actor, input) {
  if (!Number(input.employee_id)) throw httpError(400, 'employee is required');
  if (!ADJUSTMENTS.includes(input.kind)) throw httpError(400, `kind must be one of ${ADJUSTMENTS.join(', ')}`);
  if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero');
  if (!isDate(input.entry_date)) throw httpError(400, 'entry_date is required (YYYY-MM-DD)');
  return tx(async (c) => {
    const { rows: [emp] } = await c.query('SELECT id FROM employee WHERE id = $1 AND deleted_at IS NULL', [Number(input.employee_id)]);
    if (!emp) throw httpError(404, 'employee not found');
    const { rows: [r] } = await c.query(`INSERT INTO pay_adjustment (employee_id, entry_date, kind, amount, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [Number(input.employee_id), input.entry_date, input.kind, Number(input.amount), text(input.note), actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'pay_adjustment', rowId: r.id, action: 'create', newValues: { kind: input.kind, amount: Number(input.amount) } });
    return r.id;
  });
}
async function deleteAdjustment(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT id, pay_run_id FROM pay_adjustment WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!a) throw httpError(404, 'entry not found');
    if (a.pay_run_id) throw httpError(409, 'already taken off a pay run; remove the pay run first');
    await c.query('UPDATE pay_adjustment SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'pay_adjustment', rowId: id, action: 'delete', reason });
  });
}

// ---- Pay run ----
// day rate = salary / days in month; absent = days with no attendance (not Fridays or paid holidays);
// OT days = overtime hours / 12 + one day for each Friday or paid holiday worked; OT pay = day rate x OT days x 1.5.
async function makeRuns(actor, month) {
  checkMonth(month);
  const dim = daysInMonth(month);
  const days = dayList(month);
  return tx(async (c) => {
    const { rows: emps } = await c.query(`SELECT id, monthly_salary::float8 AS salary FROM employee WHERE deleted_at IS NULL AND active
        AND id NOT IN (SELECT employee_id FROM pay_run WHERE period = $1 AND deleted_at IS NULL) ORDER BY code`, [`${month}-01`]);
    const { rows: hol } = await c.query(`SELECT to_char(holiday_date, 'YYYY-MM-DD') AS d FROM holiday WHERE to_char(holiday_date, 'YYYY-MM') = $1`, [month]);
    const holidays = new Set(hol.map((h) => h.d));
    const off = new Set(days.filter((d) => isFriday(d) || holidays.has(d)));
    let made = 0;
    for (const e of emps) {
      const { rows: att } = await c.query(`SELECT to_char(work_date, 'YYYY-MM-DD') AS d, ot_hours::float8 AS ot FROM attendance WHERE employee_id = $1 AND to_char(work_date, 'YYYY-MM') = $2`, [e.id, month]);
      const present = new Set(att.map((a) => a.d));
      const absent = days.filter((d) => !off.has(d) && !present.has(d)).length;
      const offWorked = att.filter((a) => off.has(a.d)).length;
      const otDays = round2(att.reduce((s, a) => s + a.ot, 0) / 12 + offWorked);
      const rate = e.salary / dim;
      const absentDeduction = round2(rate * absent);
      const otAmount = round2(rate * otDays * 1.5);
      const { rows: adj } = await c.query(`SELECT id, kind, amount::float8 AS amount FROM pay_adjustment WHERE employee_id = $1 AND deleted_at IS NULL AND pay_run_id IS NULL AND to_char(entry_date, 'YYYY-MM') = $2 FOR UPDATE`, [e.id, month]);
      const advance = round2(adj.filter((a) => a.kind === 'advance').reduce((s, a) => s + a.amount, 0));
      const fine = round2(adj.filter((a) => a.kind === 'fine').reduce((s, a) => s + a.amount, 0));
      const add = Object.fromEntries(ADDED.map((k) => [k, round2(adj.filter((x) => x.kind === k).reduce((s, x) => s + x.amount, 0))]));
      const net = round2(e.salary - absentDeduction + otAmount + ADDED.reduce((s, k) => s + add[k], 0) - advance - fine);
      const workDays = days.length - off.size;
      const { rows: [run] } = await c.query(`INSERT INTO pay_run (employee_id, period, days_in_month, absent_days, ot_days, monthly_salary, absent_deduction, ot_amount, advance_deducted, fine_deducted, net, work_days,
          allowance, double_mc, night_bill, attendance_bonus, mobile_bill, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
        [e.id, `${month}-01`, dim, absent, otDays, e.salary, absentDeduction, otAmount, advance, fine, net, workDays, add.allowance, add.double_mc, add.night_bill, add.attendance_bonus, add.mobile_bill, actor.id]);
      if (adj.length) await c.query('UPDATE pay_adjustment SET pay_run_id = $1 WHERE id = ANY($2)', [run.id, adj.map((a) => a.id)]);
      await writeAudit(c, { userId: actor.id, table: 'pay_run', rowId: run.id, action: 'create', newValues: { month, net } });
      made++;
    }
    return { made };
  });
}

async function listRuns(month) {
  checkMonth(month);
  const { rows } = await pool.query(
    `SELECT r.id, r.employee_id, e.code, e.name_en, e.name_bn, e.designation, r.work_days, r.allowance::float8 AS allowance, r.double_mc::float8 AS double_mc, r.night_bill::float8 AS night_bill, r.attendance_bonus::float8 AS attendance_bonus, r.mobile_bill::float8 AS mobile_bill, to_char(r.period, 'YYYY-MM') AS month, r.days_in_month, r.absent_days::float8 AS absent_days, r.ot_days::float8 AS ot_days,
            r.monthly_salary::float8 AS monthly_salary, r.absent_deduction::float8 AS absent_deduction, r.ot_amount::float8 AS ot_amount,
            r.advance_deducted::float8 AS advance_deducted, r.fine_deducted::float8 AS fine_deducted, r.net::float8 AS net, r.received_at
       FROM pay_run r JOIN employee e ON e.id = r.employee_id WHERE r.deleted_at IS NULL AND r.period = $1 ORDER BY e.code`, [`${month}-01`]);
  const sum = (k) => round2(rows.reduce((a, r) => a + r[k], 0));
  return { month, rows, totals: { allowance: sum('allowance'), double_mc: sum('double_mc'), night_bill: sum('night_bill'), attendance_bonus: sum('attendance_bonus'), mobile_bill: sum('mobile_bill'), monthly_salary: sum('monthly_salary'), absent_deduction: sum('absent_deduction'), ot_amount: sum('ot_amount'), advance_deducted: sum('advance_deducted'), fine_deducted: sum('fine_deducted'), net: sum('net') } };
}

async function receiveRun(actor, id) {
  return tx(async (c) => {
    const { rows: [r] } = await c.query('SELECT id, received_at FROM pay_run WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!r) throw httpError(404, 'pay run not found');
    if (r.received_at) throw httpError(409, 'already marked as paid');
    await c.query('UPDATE pay_run SET received_at = now() WHERE id = $1', [id]);
    await writeAudit(c, { userId: actor.id, table: 'pay_run', rowId: id, action: 'update', newValues: { received: true } });
  });
}

// An Admin removes a run that has not been paid; its advances and fines go back to be taken off the next run.
async function deleteRun(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [r] } = await c.query('SELECT id, received_at FROM pay_run WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!r) throw httpError(404, 'pay run not found');
    if (r.received_at) throw httpError(409, 'this pay run is already paid');
    await c.query('UPDATE pay_adjustment SET pay_run_id = NULL WHERE pay_run_id = $1', [id]);
    await c.query('UPDATE pay_run SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'pay_run', rowId: id, action: 'delete', reason });
  });
}

module.exports = { listEmployees, saveEmployee, listHolidays, addHoliday, deleteHoliday, attendanceSheet, saveAttendance, listAdjustments, addAdjustment, deleteAdjustment, makeRuns, listRuns, receiveRun, deleteRun };
