const { pool } = require('./db');
const payment = require('./payment');

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;

// Monthly Report: one page of six parts, computed from the other tables. Nothing is stored.
async function monthlyReport(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) throw Object.assign(new Error('month must look like 2026-12'), { status: 400 });
  const start = `${month}-01`;
  const next = "($1::date + interval '1 month')";

  // 1. Expenses by sector
  const { rows: sectors } = await pool.query(
    `SELECT c.id, c.name_en, c.name_bn, COALESCE(sum(e.amount) FILTER (WHERE e.deleted_at IS NULL AND e.entry_date >= $1 AND e.entry_date < ${next}), 0)::float8 AS amount
       FROM expense_category c LEFT JOIN cash_entry e ON e.category_id = c.id AND e.kind = 'expense' WHERE c.deleted_at IS NULL GROUP BY c.id ORDER BY c.name_en`, [start]);
  const expenses = sectors.filter((s) => s.amount > 0 || true); // every sector is listed, blank when nothing was spent
  const totalExpenditure = round2(expenses.reduce((a, s) => a + s.amount, 0));

  // 2. Debit Balance register: rows started on or before the month and not cleared before its end
  const { rows: debit } = await pool.query(
    `SELECT name, amount::float8 AS amount FROM debit_balance WHERE deleted_at IS NULL AND period < ${next} AND (cleared_on IS NULL OR cleared_on >= ${next}) ORDER BY period, id`, [start]);
  const debitTotal = round2(debit.reduce((a, r) => a + r.amount, 0));

  // 3. Fabrics delivery by party
  const { rows: deliv } = await pool.query(
    `SELECT c.party_id, sum(m.qty)::float8 AS kg,
            COALESCE(sum(round(m.rate * m.qty, 2)) FILTER (WHERE EXISTS (SELECT 1 FROM bill b WHERE b.challan_id = c.id AND b.status = 'active' AND b.side = 'receivable')), 0)::float8 AS amount
       FROM fabrics_movement m JOIN challan c ON c.id = m.challan_id WHERE c.kind = 'fabrics_delivery' AND c.deleted_at IS NULL AND c.doc_date >= $1 AND c.doc_date < ${next} GROUP BY c.party_id`, [start]);
  const { rows: recv } = await pool.query(
    `SELECT y.id, to_char(y.paid_on, 'YYYY-MM-DD') AS date, y.method, y.party_id, y.amount::float8 AS amount FROM payment y
      WHERE y.direction = 'received' AND y.deleted_at IS NULL AND y.paid_on >= $1 AND y.paid_on < ${next} ORDER BY y.paid_on, y.id`, [start]);
  const { rows: parties } = await pool.query('SELECT id, name_en, name_bn FROM party WHERE deleted_at IS NULL ORDER BY name_en');
  const byParty = new Map(parties.map((p) => [p.id, p]));
  const ids = new Set([...deliv.map((d) => d.party_id), ...recv.map((r) => r.party_id)]);
  const { rows: withOpening } = await pool.query('SELECT id FROM party WHERE deleted_at IS NULL AND opening_receivable > 0');
  withOpening.forEach((p) => ids.add(p.id));
  const delivery = [];
  for (const id of ids) {
    const led = await payment.ledger('receivable', id);
    const previous = round2(led.opening + led.rows.filter((r) => r.date < start).reduce((a, r) => a + r.debit - r.credit, 0));
    const d = deliv.find((x) => x.party_id === id) || { kg: 0, amount: 0 };
    const paid = round2(recv.filter((r) => r.party_id === id).reduce((a, r) => a + r.amount, 0));
    if (!d.kg && !paid && !previous) continue;
    delivery.push({ party_id: id, name_en: byParty.get(id).name_en, name_bn: byParty.get(id).name_bn, kg: round3(d.kg), avg_rate: d.kg ? round2(d.amount / d.kg) : 0, amount: round2(d.amount),
      payment: paid, previous_due: previous, total_due: round2(previous + d.amount - paid) });
  }
  delivery.sort((a, b) => a.name_en.localeCompare(b.name_en));
  const dsum = (k) => round2(delivery.reduce((a, r) => a + r[k], 0));
  const deliveryTotals = { kg: round3(delivery.reduce((a, r) => a + r.kg, 0)), amount: dsum('amount'), payment: dsum('payment'), previous_due: dsum('previous_due'), total_due: dsum('total_due') };
  deliveryTotals.avg_rate = deliveryTotals.kg ? round2(deliveryTotals.amount / deliveryTotals.kg) : 0;

  // 4. Party payments received in the month
  const payments = recv.map((r) => ({ date: r.date, method: r.method, party_name_en: byParty.get(r.party_id).name_en, amount: r.amount }));
  const totalCollection = round2(recv.reduce((a, r) => a + r.amount, 0));

  // 5. Yarn collected for knitting: Jobs received in the month
  const { rows: yarn } = await pool.query(
    `SELECT to_char(j.received_date, 'YYYY-MM-DD') AS date, p.name_en AS party_name_en, j.supplier_challan_no AS challan_no, j.job_id AS job_code,
            COALESCE((SELECT sum(qty) FROM job_yarn_line WHERE job_id = j.id), 0)::float8 AS kg, COALESCE(j.transport_cost, 0) AS transport, COALESCE(j.conveyance, 0) AS conveyance
       FROM job j JOIN party p ON p.id = j.party_id WHERE j.deleted_at IS NULL AND j.received_date >= $1 AND j.received_date < ${next} ORDER BY j.received_date, j.job_seq`, [start]);
  const yarnTotals = { kg: round3(yarn.reduce((a, r) => a + r.kg, 0)), transport: yarn.reduce((a, r) => a + r.transport, 0), conveyance: yarn.reduce((a, r) => a + r.conveyance, 0) };

  // 6. Summary. Previous Account = party payments of the month - delivery amount of the month, never below 0.
  const summary = {
    total_expenditure: totalExpenditure, total_delivery: deliveryTotals.amount, profit_loss: round2(deliveryTotals.amount - totalExpenditure),
    total_collection: totalCollection, previous_account: Math.max(0, round2(totalCollection - deliveryTotals.amount)), loan_from_md: round2(totalExpenditure - totalCollection),
  };
  return { month, expenses, total_expenditure: totalExpenditure, debit, debit_total: debitTotal, delivery, delivery_totals: deliveryTotals, payments, yarn, yarn_totals: yarnTotals, summary };
}

module.exports = { monthlyReport };
