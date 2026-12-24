// Trash: everything an Admin deleted stays here (soft-deleted rows). Only the Admin can see it, restore an item, or delete it for good.
const { pool, tx } = require('./db');
const { writeAudit } = require('./audit');

const httpError = (status, message) => Object.assign(new Error(message), { status });

// key = table name. `label` is the text that identifies a row in the list (SQL over alias r).
const TABLES = {
  challan: { title: 'Challan', label: "COALESCE(r.challan_no, '') || ' · ' || initcap(replace(r.kind, '_', ' ')) || ' · ' || to_char(r.doc_date, 'YYYY-MM-DD')" },
  job: { title: 'Job', label: "r.job_id || ' ' || COALESCE(r.buyer, '')" },
  party: { title: 'Party', label: 'r.name_en' },
  employee: { title: 'Employee', label: "r.code || ' ' || r.name_en" },
  doc_record: { title: 'Document', label: "r.section || ': ' || COALESCE(r.description, '')" },
  doc_file: { title: 'Document file', label: "COALESCE(r.description, r.file_name)" },
  lc_doc: { title: 'LC document', label: "COALESCE(r.description, r.file_name)" },
  proforma_invoice: { title: 'PI', label: 'r.pi_no' },
  bank_account: { title: 'Bank account', label: "r.bank_name || ' ' || r.account_no" },
  bank_txn: { title: 'Bank entry', label: "r.kind || ' ' || to_char(r.txn_date, 'YYYY-MM-DD') || ' ' || COALESCE(r.note, '')" },
  cash_entry: { title: 'Cash book entry', label: "to_char(r.entry_date, 'YYYY-MM-DD') || ' ' || COALESCE(r.description, '')" },
  debit_balance: { title: 'Debit balance', label: "r.period || ' ' || r.name" },
  expense_category: { title: 'Expense category', label: 'r.name_en' },
  machine: { title: 'Machine', label: 'r.mc_no' },
  payment: { title: 'Payment', label: "r.direction || ' ' || to_char(r.paid_on, 'YYYY-MM-DD') || ' ' || COALESCE(r.money_received_no, '')" },
  pay_adjustment: { title: 'Pay adjustment', label: "r.kind || ' ' || to_char(r.entry_date, 'YYYY-MM-DD') || ' ' || COALESCE(r.note, '')" },
  pay_run: { title: 'Salary month', label: 'r.period' },
  salary_row: { title: 'Salary row', label: "r.period || ' ' || r.name_en" },
  production_entry: { title: 'Production entry', label: "to_char(r.entry_date, 'YYYY-MM-DD') || ' ' || COALESCE(r.operator, '')" },
  store_item: { title: 'Store item', label: 'r.name' },
  store_movement: { title: 'Store movement', label: "to_char(r.move_date, 'YYYY-MM-DD') || ' ' || r.direction || ' ' || COALESCE(r.party_or_to, '')" },
};

// Rows that belong to a trashed item and go with it when it is deleted for good.
const OWNED = {
  challan: [
    'DELETE FROM bill_total WHERE bill_id IN (SELECT id FROM bill WHERE challan_id = $1)',
    'DELETE FROM bill WHERE challan_id = $1', 'DELETE FROM fabrics_movement WHERE challan_id = $1',
    'DELETE FROM wastage_line WHERE challan_id = $1', 'DELETE FROM yarn_movement WHERE challan_id = $1',
  ],
  job: ['DELETE FROM job_yarn_line WHERE job_id = $1', 'DELETE FROM job_attribute WHERE job_id = $1'],
  employee: ['DELETE FROM attendance WHERE employee_id = $1', 'DELETE FROM pay_adjustment WHERE employee_id = $1', 'DELETE FROM salary_row WHERE employee_id = $1'],
  pay_run: ['DELETE FROM pay_adjustment WHERE pay_run_id = $1'],
  bank_account: ['DELETE FROM bank_txn WHERE account_id = $1'],
};

function tableOf(key) {
  if (!Object.prototype.hasOwnProperty.call(TABLES, key)) throw httpError(404, 'unknown type');
  return TABLES[key];
}

async function list({ type, q } = {}) {
  const keys = type && TABLES[type] ? [type] : Object.keys(TABLES);
  const out = [];
  for (const key of keys) {
    const t = TABLES[key];
    const { rows } = await pool.query(
      `SELECT r.id, ${t.label} AS label, r.deleted_at,
              a.at AS audit_at, a.reason, u.full_name AS deleted_by_name
         FROM ${key} r
         LEFT JOIN LATERAL (SELECT at, user_id, reason FROM audit_log WHERE table_name = $1 AND row_id = r.id AND action = 'delete' ORDER BY at DESC LIMIT 1) a ON true
         LEFT JOIN app_user u ON u.id = a.user_id
        WHERE r.deleted_at IS NOT NULL ORDER BY r.deleted_at DESC LIMIT 500`, [key]);
    for (const r of rows) out.push({ type: key, title: t.title, id: r.id, label: String(r.label || '').trim(), deleted_at: r.deleted_at, deleted_by_name: r.deleted_by_name, reason: r.reason });
  }
  out.sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));
  const needle = String(q || '').trim().toLowerCase();
  return needle ? out.filter((r) => `${r.title} ${r.label} ${r.deleted_by_name || ''} ${r.reason || ''}`.toLowerCase().includes(needle)) : out;
}

async function restore(actor, key, id) {
  tableOf(key);
  try {
    await tx(async (c) => {
      const { rowCount } = await c.query(`UPDATE ${key} SET deleted_at = NULL WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
      if (!rowCount) throw httpError(404, 'not in the trash');
      await writeAudit(c, { userId: actor.id, table: key, rowId: id, action: 'restore' });
    });
  } catch (e) {
    if (e.code === '23505') throw httpError(409, 'Cannot restore: another active record already uses the same number or name.');
    throw e;
  }
}

// Permanent delete. A row that other records still point to cannot be removed; the message says so.
async function purge(actor, key, id) {
  tableOf(key);
  try {
    await tx(async (c) => {
      const { rows: [old] } = await c.query(`SELECT to_jsonb(r) - 'content' - 'photo' AS j FROM ${key} r WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
      if (!old) throw httpError(404, 'not in the trash');
      for (const sql of OWNED[key] || []) await c.query(sql, [id]);
      await c.query(`DELETE FROM ${key} WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
      await writeAudit(c, { userId: actor.id, table: key, rowId: id, action: 'purge', oldValues: old.j });
    });
  } catch (e) {
    if (e.code === '23503') throw httpError(409, 'Cannot delete for good: other records still use this item. Delete those first.');
    throw e;
  }
}

module.exports = { list, restore, purge, TABLES };
