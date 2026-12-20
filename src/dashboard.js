const { pool } = require('./db');
const store = require('./store');

const r2 = (n) => Math.round(n * 100) / 100;
const dhakaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()); // 2026-12-19

// Date range of a period in Asia/Dhaka. 'total' has no limits.
function range(period, today = dhakaToday()) {
  const [y, m] = today.split('-');
  if (period === 'day') return { from: today, to: today };
  if (period === 'month') return { from: `${y}-${m}-01`, to: `${y}-${m}-31` };
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (period === 'total') return { from: '0001-01-01', to: '9999-12-31' };
  throw Object.assign(new Error('period must be day, month, year or total'), { status: 400 });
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
  const kinds = ['yarn_delivery', 'yarn_return', 'fabrics_delivery', 'wastage_delivery'].filter(can);
  if (kinds.length) out.waiting_approval = (await pool.query(`SELECT count(*)::int AS n FROM challan WHERE deleted_at IS NULL AND approved_by IS NULL AND kind = ANY($1)`, [kinds])).rows[0].n;
  return out;
}

module.exports = { dashboard, range };
