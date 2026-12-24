const { pool } = require('./db');
const store = require('./store');

const r2 = (n) => Math.round(n * 100) / 100;
const dhakaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()); // 2026-12-19

// Date range of a period in Asia/Dhaka. 'total' has no limits.
function range(period, today = dhakaToday()) {
  const [y, m] = today.split('-');
  const ymd = (dt) => dt.toISOString().slice(0, 10);
  const day = new Date(`${today}T00:00:00Z`);
  const monday = new Date(day); monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7)); // weeks run Monday to Sunday
  const plus = (dt, n) => { const x = new Date(dt); x.setUTCDate(x.getUTCDate() + n); return x; };
  if (period === 'day' || period === 'today') return { from: today, to: today };
  if (period === 'week') return { from: ymd(monday), to: ymd(plus(monday, 6)) };
  if (period === 'last_week') return { from: ymd(plus(monday, -7)), to: ymd(plus(monday, -1)) };
  if (period === 'month') return { from: `${y}-${m}-01`, to: `${y}-${m}-31` };
  if (period === 'last_month') { const f = new Date(Date.UTC(Number(y), Number(m) - 2, 1)); const l = new Date(Date.UTC(Number(y), Number(m) - 1, 0)); return { from: ymd(f), to: ymd(l) }; }
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (period === 'last_year') return { from: `${Number(y) - 1}-01-01`, to: `${Number(y) - 1}-12-31` };
  if (period === 'total') return { from: '0001-01-01', to: '9999-12-31' };
  throw Object.assign(new Error('period must be today, week, last_week, month, last_month, year, last_year or total'), { status: 400 });
}

// Home-page numbers for one period. A figure is included only when the user may see its module; money figures need the money tick.
// Stock is what is in the store now, whatever the period.
async function dashboard(user, period = 'month') {
  const can = (m) => user.is_admin || !!(user.permissions[m] && user.permissions[m].can_view);
  const money = (m) => can(m) && (user.is_admin || !!(user.permissions[m] && user.permissions[m].can_see_money));
  const { from, to } = range(period);
  const one = async (sql) => (await pool.query(sql, [from, to])).rows[0];
  const out = { period, from: period === 'total' ? null : from, to: period === 'total' ? null : to };
  if (can('store')) {
    out.yarn_stock = (await store.yarnStock()).totals.stock;
    out.fabrics_stock = (await store.fabricsStock()).totals.stock;
  }
  if (money('bill')) {
    out.total_bill = r2((await one(`SELECT COALESCE(sum(t.total), 0)::float8 AS v FROM bill b JOIN challan c ON c.id = b.challan_id JOIN bill_total t ON t.bill_id = b.id
      WHERE b.side = 'receivable' AND b.status = 'active' AND c.deleted_at IS NULL AND c.doc_date BETWEEN $1 AND $2`)).v);
    out.total_payment = r2((await one(`SELECT COALESCE(sum(amount), 0)::float8 AS v FROM payment WHERE direction = 'received' AND deleted_at IS NULL AND paid_on BETWEEN $1 AND $2`)).v);
  }
  if (money('expense')) out.total_expense = r2((await one(`SELECT COALESCE(sum(amount), 0)::float8 AS v FROM cash_entry WHERE kind = 'expense' AND deleted_at IS NULL AND entry_date BETWEEN $1 AND $2`)).v);
  if (can('production')) {
    const r = await one(`SELECT COALESCE(sum(qty), 0)::float8 AS q, COALESCE(sum(amount), 0)::float8 AS a FROM production_entry WHERE deleted_at IS NULL AND entry_date BETWEEN $1 AND $2`);
    out.total_production = Math.round(r.q * 1000) / 1000;
    if (money('production')) out.production_amount = r2(r.a);
  }
  if (can('wastage_delivery')) {
    const r = await one(`SELECT COALESCE(sum(w.qty), 0)::float8 AS q, COALESCE(sum(round(w.rate * w.qty, 2)), 0)::float8 AS a FROM wastage_line w JOIN challan c ON c.id = w.challan_id
      WHERE c.kind = 'wastage_delivery' AND c.deleted_at IS NULL AND c.doc_date BETWEEN $1 AND $2`);
    out.wastage_qty = Math.round(r.q * 1000) / 1000;
    if (money('wastage_delivery')) out.wastage_amount = r2(r.a);
  }
  if (can('production')) out.knitting_balance = await knittingBalance();
  const kinds = ['yarn_delivery', 'yarn_return', 'fabrics_delivery', 'wastage_delivery'].filter(can);
  if (kinds.length) out.waiting_approval = (await pool.query(`SELECT count(*)::int AS n FROM challan WHERE deleted_at IS NULL AND approved_by IS NULL AND kind = ANY($1)`, [kinds])).rows[0].n;
  return out;
}


// Knitting Balance per M/DIA = program quantity of its Jobs - what has been knitted. The finish date counts the balance
// against the average daily production of the last two days that M/DIA was knitted, from today.
async function knittingBalance(today = dhakaToday()) {
  const { rows } = await pool.query(`
    WITH dia AS (
      SELECT j.id AS job_id, COALESCE(j.program_qty, 0) AS program_qty,
             COALESCE((SELECT string_agg(a.value, ', ' ORDER BY a.position) FROM job_attribute a WHERE a.job_id = j.id AND a.kind = 'm_dia'), '-') AS m_dia
        FROM job j WHERE j.deleted_at IS NULL),
    prod AS (
      SELECT d.m_dia, p.entry_date, sum(p.qty)::float8 AS qty
        FROM production_entry p JOIN dia d ON d.job_id = p.job_id WHERE p.deleted_at IS NULL GROUP BY d.m_dia, p.entry_date),
    tot AS (
      SELECT d.m_dia, sum(d.program_qty)::float8 AS program,
             COALESCE((SELECT sum(q.qty) FROM prod q WHERE q.m_dia = d.m_dia), 0)::float8 AS produced
        FROM dia d GROUP BY d.m_dia),
    last2 AS (
      SELECT m_dia, avg(qty)::float8 AS avg_qty FROM (
        SELECT m_dia, qty, row_number() OVER (PARTITION BY m_dia ORDER BY entry_date DESC) AS rn FROM prod) x WHERE rn <= 2 GROUP BY m_dia)
    SELECT t.m_dia, t.program, t.produced, l.avg_qty FROM tot t LEFT JOIN last2 l USING (m_dia)
     WHERE t.program - t.produced > 0.0005 ORDER BY t.m_dia`);
  const profile = await require('./production').profileMachines();
  const { profileMatches } = require('./production');
  return rows.map((r) => {
    const machines = profile.filter((d) => r.m_dia.split(', ').some((v) => profileMatches(d, v))).map((d) => d.serial_no);
    const balance = Math.round((r.program - r.produced) * 1000) / 1000;
    const avg = r.avg_qty ? Math.round(r.avg_qty * 1000) / 1000 : null;
    let finish = null;
    if (avg) {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + Math.ceil(balance / avg));
      finish = d.toISOString().slice(0, 10);
    }
    return { m_dia: r.m_dia, machines, balance, avg_daily: avg, finish_date: finish };
  });
}

module.exports = { dashboard, range, knittingBalance };
