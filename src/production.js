const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };

// ---- Machines (Admin keeps the list) ----
async function listMachines({ includeInactive = false } = {}) {
  const { rows } = await pool.query(
    `SELECT id, mc_no, job_change_prompt, active FROM machine WHERE deleted_at IS NULL ${includeInactive ? '' : 'AND active'}
      ORDER BY (CASE WHEN mc_no ~ '^[0-9]+$' THEN lpad(mc_no, 8, '0') ELSE mc_no END)`);
  return rows;
}
async function saveMachine(actor, id, input) {
  const patch = {};
  if (input.mc_no !== undefined) { patch.mc_no = text(input.mc_no); if (!patch.mc_no) throw httpError(400, 'machine number is required'); }
  for (const f of ['job_change_prompt', 'active']) if (input[f] !== undefined) {
    if (typeof input[f] !== 'boolean') throw httpError(400, `${f} must be true or false`);
    patch[f] = input[f];
  }
  return tx(async (c) => {
    try {
      if (!id) {
        if (!patch.mc_no) throw httpError(400, 'machine number is required');
        const { rows: [m] } = await c.query('INSERT INTO machine (mc_no, job_change_prompt, created_by, updated_by) VALUES ($1, $2, $3, $3) RETURNING id, mc_no, job_change_prompt, active',
          [patch.mc_no, patch.job_change_prompt ?? true, actor.id]);
        await writeAudit(c, { userId: actor.id, table: 'machine', rowId: m.id, action: 'create', newValues: m });
        return m;
      }
      const { rows: [before] } = await c.query('SELECT * FROM machine WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!before) throw httpError(404, 'machine not found');
      const { oldValues, newValues, changed } = diff(before, patch);
      if (!changed) return before;
      const cols = Object.keys(newValues);
      const { rows: [m] } = await c.query(`UPDATE machine SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2} RETURNING id, mc_no, job_change_prompt, active`,
        [...cols.map((k) => newValues[k]), actor.id, id]);
      await writeAudit(c, { userId: actor.id, table: 'machine', rowId: id, action: 'update', oldValues, newValues });
      return m;
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'a machine with this number already exists');
      throw err;
    }
  });
}

// ---- Entries ----
function cleanEntry(input, { partial = false } = {}) {
  const out = {};
  if (input.entry_date !== undefined || !partial) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.entry_date || ''))) throw httpError(400, 'entry_date is required (YYYY-MM-DD)');
    out.entry_date = input.entry_date;
  }
  for (const f of ['machine_id', 'job_id']) if (input[f] !== undefined || (!partial && !(f === 'machine_id' && text(input.mc_no)))) {
    if (!Number(input[f])) throw httpError(400, `${f} is required`);
    out[f] = Number(input[f]);
  }
  if (input.shift !== undefined || !partial) {
    const sh = String(input.shift || '').toLowerCase();
    if (!['a', 'b'].includes(sh)) throw httpError(400, 'shift must be A or B');
    out.shift = sh;
  }
  if (input.qty !== undefined || !partial) {
    if (!(Number(input.qty) > 0)) throw httpError(400, 'quantity must be above zero');
    out.qty = Number(input.qty);
  }
  for (const f of ['operator', 'roll']) if (input[f] !== undefined) out[f] = text(input[f]);
  return out;
}

// The machine's most recent entry before this one: an earlier day, or the same day's A shift when saving B.
async function previousEntry(c, machineId, date, shift, exceptId = 0) {
  const { rows: [r] } = await c.query(
    `SELECT id, job_id, to_char(entry_date, 'YYYY-MM-DD') AS entry_date FROM production_entry
      WHERE machine_id = $1 AND deleted_at IS NULL AND id <> $4 AND (entry_date < $2 OR (entry_date = $2 AND shift < $3))
      ORDER BY entry_date DESC, shift DESC, id DESC LIMIT 1`, [machineId, date, shift, exceptId]);
  return r || null;
}

async function yarnLinesOf(c, jobId) {
  const { rows } = await c.query('SELECT id, count, brand, lot, bag_ctn, qty::float8 AS qty FROM job_yarn_line WHERE job_id = $1 ORDER BY position', [jobId]);
  return rows;
}

// When the Job on a machine changes and the machine asks for it, the Balance Yarn pop-up must be submitted
// (it may be empty if nothing was left). Without `balance` the caller gets 409 with the old Job's yarn lines.
async function createEntry(actor, input) {
  const p = cleanEntry(input);
  const balance = Array.isArray(input.balance) ? input.balance : null;
  const id = await tx(async (c) => {
    // MC No is typed. A number the factory has not used before becomes a machine on the spot.
    if (!p.machine_id) {
      const mc = text(input.mc_no);
      const { rows: [found] } = await c.query('SELECT id FROM machine WHERE lower(mc_no) = lower($1) AND deleted_at IS NULL', [mc]);
      if (found) p.machine_id = Number(found.id);
      else {
        const { rows: [made] } = await c.query('INSERT INTO machine (mc_no, created_by, updated_by) VALUES ($1, $2, $2) RETURNING id, mc_no, job_change_prompt, active', [mc, actor.id]);
        await writeAudit(c, { userId: actor.id, table: 'machine', rowId: made.id, action: 'create', newValues: { mc_no: mc } });
        p.machine_id = Number(made.id);
      }
    }
    const { rows: [m] } = await c.query('SELECT id, job_change_prompt FROM machine WHERE id = $1 AND deleted_at IS NULL AND active', [p.machine_id]);
    if (!m) throw httpError(400, 'that machine does not exist or is switched off');
    const { rows: [job] } = await c.query('SELECT id, job_id, rate::float8 AS rate FROM job WHERE id = $1 AND deleted_at IS NULL', [p.job_id]);
    if (!job) throw httpError(400, 'that Job does not exist');
    if (input.confirm !== true) {
      const { rows: [mm] } = await c.query('SELECT mc_no FROM machine WHERE id = $1', [p.machine_id]);
      const warn = await diaMismatch(mm.mc_no, p.job_id);
      if (warn) throw httpError(409, warn, { confirm: true, warning: warn });
    }
    const prev = await previousEntry(c, p.machine_id, p.entry_date, p.shift);
    const changed = prev && String(prev.job_id) !== String(p.job_id) && m.job_change_prompt;
    if (changed && balance === null) {
      const { rows: [old] } = await c.query('SELECT job_id FROM job WHERE id = $1', [prev.job_id]);
      throw httpError(409, 'balance yarn needed', { needs_balance: { old_job_id: Number(prev.job_id), old_job: old.job_id, left_on: prev.entry_date, yarn_lines: await yarnLinesOf(c, prev.job_id) } });
    }
    const { rows: [e] } = await c.query(
      `INSERT INTO production_entry (entry_date, machine_id, job_id, operator, shift, roll, qty, rate, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id`,
      [p.entry_date, p.machine_id, p.job_id, p.operator ?? null, p.shift, p.roll ?? null, p.qty, job.rate ?? 0, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'production_entry', rowId: e.id, action: 'create', newValues: { ...p, rate: job.rate ?? 0 } });
    if (changed) {
      const valid = new Set((await yarnLinesOf(c, prev.job_id)).map((l) => String(l.id)));
      for (const b of balance) {
        const qty = Number(b.qty);
        if (!(qty > 0)) continue; // a blank or zero row means nothing was left of that yarn
        if (!valid.has(String(b.yarn_line_id))) throw httpError(400, 'a balance row does not belong to the previous Job');
        await c.query(
          `INSERT INTO balance_yarn (entry_date, machine_id, job_id, yarn_line_id, bag_ctn, qty, production_entry_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [prev.entry_date, p.machine_id, prev.job_id, Number(b.yarn_line_id), text(b.bag_ctn), qty, e.id, actor.id]);
      }
      await writeAudit(c, { userId: actor.id, table: 'production_entry', rowId: e.id, action: 'create', newValues: { balance_yarn: balance.filter((b) => Number(b.qty) > 0) } });
    }
    return e.id;
  });
  return getEntry(id, { canSeeMoney: true });
}

async function getEntry(id, { canSeeMoney }) {
  const { rows: [r] } = await pool.query(
    `SELECT e.id, to_char(e.entry_date, 'YYYY-MM-DD') AS entry_date, e.machine_id, m.mc_no, e.job_id, j.job_id AS job_code, e.operator, e.shift, e.roll, e.qty::float8 AS qty, e.rate::float8 AS rate, e.amount::float8 AS amount
       FROM production_entry e JOIN machine m ON m.id = e.machine_id JOIN job j ON j.id = e.job_id WHERE e.id = $1 AND e.deleted_at IS NULL`, [id]);
  if (!r) throw httpError(404, 'entry not found');
  if (!canSeeMoney) { delete r.rate; delete r.amount; }
  return r;
}

// Admin only. Changing the Job here does not ask for Balance Yarn; the entry's rate is copied from the Job again.
async function updateEntry(actor, id, input) {
  await tx(async (c) => {
    const { rows: [before] } = await c.query(
      `SELECT id, to_char(entry_date, 'YYYY-MM-DD') AS entry_date, machine_id::int8 AS machine_id, job_id::int8 AS job_id, operator, shift, roll, qty::float8 AS qty FROM production_entry WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id]);
    if (!before) throw httpError(404, 'entry not found');
    const p = cleanEntry(input, { partial: true });
    for (const k of ['machine_id', 'job_id']) if (p[k] !== undefined) p[k] = Number(p[k]);
    const norm = { ...before, machine_id: Number(before.machine_id), job_id: Number(before.job_id) };
    const { oldValues, newValues, changed } = diff(norm, { ...norm, ...p });
    if (!changed) return;
    const extra = [];
    const vals = [];
    if (newValues.job_id !== undefined) {
      const { rows: [job] } = await c.query('SELECT rate::float8 AS rate FROM job WHERE id = $1 AND deleted_at IS NULL', [newValues.job_id]);
      if (!job) throw httpError(400, 'that Job does not exist');
      newValues.rate = job.rate ?? 0;
    }
    const cols = Object.keys(newValues);
    await c.query(`UPDATE production_entry SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`,
      [...cols.map((k) => newValues[k]), actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'production_entry', rowId: id, action: 'update', oldValues, newValues });
    void extra; void vals;
  });
  return getEntry(id, { canSeeMoney: true });
}

async function deleteEntry(actor, id, reason = null) {
  await tx(async (c) => {
    const { rows: [e] } = await c.query('SELECT id FROM production_entry WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!e) throw httpError(404, 'entry not found');
    await c.query('UPDATE production_entry SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'production_entry', rowId: id, action: 'delete', reason });
  });
}

// The daily report: one row per machine and Job with shift A and B side by side. `date` null means every entry.
async function dailyReport({ date, canSeeMoney }) {
  const params = [];
  let where = 'e.deleted_at IS NULL';
  if (date) { params.push(date); where += ` AND e.entry_date = $1`; }
  const { rows } = await pool.query(
    `SELECT m.id AS machine_id, m.mc_no, j.id AS job_pk, j.job_id AS job_code, p.name_en AS party_name_en, j.fabric_type,
            to_char(min(e.entry_date), 'YYYY-MM-DD') AS first_date,
            coalesce(sum(e.qty) FILTER (WHERE e.shift = 'a'), 0)::float8 AS qty_a, coalesce(sum(e.qty) FILTER (WHERE e.shift = 'b'), 0)::float8 AS qty_b,
            string_agg(DISTINCT e.operator, ', ') FILTER (WHERE e.shift = 'a' AND e.operator IS NOT NULL) AS operator_a,
            string_agg(DISTINCT e.operator, ', ') FILTER (WHERE e.shift = 'b' AND e.operator IS NOT NULL) AS operator_b,
            sum(e.qty)::float8 AS total, max(e.rate)::float8 AS rate, sum(e.amount)::float8 AS amount
       FROM production_entry e JOIN machine m ON m.id = e.machine_id JOIN job j ON j.id = e.job_id JOIN party p ON p.id = j.party_id
      WHERE ${where} GROUP BY m.id, m.mc_no, j.id, j.job_id, p.name_en, j.fabric_type
      ORDER BY (CASE WHEN m.mc_no ~ '^[0-9]+$' THEN lpad(m.mc_no, 8, '0') ELSE m.mc_no END), j.job_id`, params);
  for (const r of rows) {
    const attrs = (await pool.query('SELECT kind, value FROM job_attribute WHERE job_id = $1 ORDER BY kind, position', [r.job_pk])).rows;
    r.attributes = {};
    for (const a of attrs) (r.attributes[a.kind] ||= []).push(a.value);
  }
  const sum = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const totals = { qty_a: sum('qty_a'), qty_b: sum('qty_b'), total: sum('total'), amount: sum('amount') };
  totals.avg_rate = totals.total ? Math.round((totals.amount / totals.total) * 100) / 100 : 0;
  // Month so far: the month of the chosen day, or the current Dhaka month when listing everything.
  const monthDay = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const { rows: [mo] } = await pool.query(
    `SELECT coalesce(sum(qty), 0)::float8 AS qty, coalesce(sum(amount), 0)::float8 AS amount FROM production_entry
      WHERE deleted_at IS NULL AND date_trunc('month', entry_date) = date_trunc('month', $1::date) AND entry_date <= $1::date`, [monthDay]);
  const out = { date: date || null, rows, totals, month: { day: monthDay, qty: mo.qty, amount: mo.amount } };
  if (!canSeeMoney) {
    for (const r of out.rows) { delete r.rate; delete r.amount; }
    delete out.totals.amount; delete out.totals.avg_rate; delete out.month.amount;
  }
  return out;
}

// Individual entries behind one report row, so the Admin can correct or delete one.
async function entriesFor({ machineId, jobId, date, canSeeMoney }) {
  const params = [machineId, jobId];
  let where = 'e.deleted_at IS NULL AND e.machine_id = $1 AND e.job_id = $2';
  if (date) { params.push(date); where += ' AND e.entry_date = $3'; }
  const { rows } = await pool.query(
    `SELECT e.id, to_char(e.entry_date, 'YYYY-MM-DD') AS entry_date, e.shift, e.operator, e.roll, e.qty::float8 AS qty, e.rate::float8 AS rate, e.amount::float8 AS amount
       FROM production_entry e WHERE ${where} ORDER BY e.entry_date, e.shift, e.id`, params);
  if (!canSeeMoney) for (const r of rows) { delete r.rate; delete r.amount; }
  return rows;
}


// Machine numbers come from the Company Profile (Doc module): each profile row has a Serial Number (the machine number) and a
// DIA. A Job's M/DIA such as 34x24 matches a row whose DIA is "34x24", or whose DIA and Gauge together read 34 and 24.
const norm = (v) => String(v || '').toLowerCase().replace(/[\s*×]/g, (ch) => (ch === ' ' ? '' : 'x'));
async function profileMachines() {
  const { rows } = await pool.query(`SELECT data FROM doc_record WHERE section = 'profile' AND deleted_at IS NULL ORDER BY id`);
  return rows.flatMap((r) => (Array.isArray(r.data.machines) && r.data.machines.length ? r.data.machines : [r.data])).filter((d) => d.serial_no);
}
function profileMatches(d, mdia) {
  const m = norm(mdia);
  if (!m) return false;
  return norm(d.dia) === m || (d.gauge && norm(`${d.dia}x${d.gauge}`) === m);
}
async function machinesForDia(mdia) {
  return (await profileMachines()).filter((d) => profileMatches(d, mdia)).map((d) => d.serial_no);
}
async function machinesForJob(jobId) {
  const { rows } = await pool.query(`SELECT value FROM job_attribute WHERE job_id = $1 AND kind = 'm_dia' ORDER BY position`, [jobId]);
  const all = await profileMachines();
  const out = new Set();
  for (const r of rows) for (const d of all) if (profileMatches(d, r.value)) out.add(d.serial_no);
  return { m_dia: rows.map((r) => r.value), machines: [...out] };
}

// Warns when the machine's DIA (Company Profile) does not fit the Job's M/DIA.
async function diaMismatch(mcNo, jobPk) {
  const { rows } = await pool.query(`SELECT value FROM job_attribute WHERE job_id = $1 AND kind = 'm_dia' ORDER BY position`, [jobPk]);
  if (!rows.length) return null;
  const mine = (await profileMachines()).filter((d) => String(d.serial_no).toLowerCase() === String(mcNo).toLowerCase());
  if (!mine.length) return null;
  if (rows.some((r) => mine.some((d) => profileMatches(d, r.value)))) return null;
  const mcDia = mine.map((d) => (d.gauge ? `${d.dia}x${d.gauge}` : d.dia)).join(', ');
  return `Machine ${mcNo} has M/DIA ${mcDia} in the Company Profile, but this Job needs ${rows.map((r) => r.value).join(', ')}.`;
}

module.exports = { diaMismatch, machinesForDia, machinesForJob, profileMachines, profileMatches, listMachines, saveMachine, createEntry, getEntry, updateEntry, deleteEntry, dailyReport, entriesFor, yarnLinesOf };
