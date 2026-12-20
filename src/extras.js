// Bank accounts (with deposits and withdrawals), Roles, and the Credit Voucher list (money received from parties).
const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const { nextSerial } = require('./numbering');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s; };
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const D = (col) => `to_char(${col}, 'YYYY-MM-DD')`;

// ---- Bank accounts ----
async function listBanks() {
  const { rows } = await pool.query(`
    SELECT a.id, a.holder_name, a.bank_name, a.account_no, a.branch, a.routing_no,
           COALESCE(SUM(t.amount) FILTER (WHERE t.kind = 'deposit'), 0)::float AS deposit,
           COALESCE(SUM(t.amount) FILTER (WHERE t.kind = 'withdraw'), 0)::float AS withdraw
      FROM bank_account a LEFT JOIN bank_txn t ON t.account_id = a.id AND t.deleted_at IS NULL
     WHERE a.deleted_at IS NULL GROUP BY a.id ORDER BY a.bank_name, a.holder_name`);
  const accounts = rows.map((r) => ({ ...r, balance: Math.round((r.deposit - r.withdraw) * 100) / 100 }));
  const sum = (k) => Math.round(accounts.reduce((s, a) => s + a[k], 0) * 100) / 100;
  return { accounts, totals: { balance: sum('balance'), deposit: sum('deposit'), withdraw: sum('withdraw') } };
}
function bankFields(input, partial) {
  const out = {};
  for (const f of ['holder_name', 'bank_name', 'account_no']) {
    if (input[f] !== undefined || !partial) { out[f] = text(input[f]); if (!out[f]) throw httpError(400, `${f} is required`); }
  }
  for (const f of ['branch', 'routing_no']) if (input[f] !== undefined) out[f] = text(input[f]);
  return out;
}
const dupMessage = (e) => (e.code === '23505' ? httpError(409, 'this bank account already exists') : e);
async function addBank(actor, input) {
  const p = bankFields(input, false);
  try {
    return await tx(async (c) => {
      const cols = Object.keys(p);
      const { rows: [r] } = await c.query(`INSERT INTO bank_account (${cols.join(',')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING id`, [...cols.map((k) => p[k]), actor.id]);
      await writeAudit(c, { userId: actor.id, table: 'bank_account', rowId: r.id, action: 'create', newValues: p });
      return r.id;
    });
  } catch (e) { throw dupMessage(e); }
}
async function updateBank(actor, id, input) {
  const p = bankFields(input, true);
  try {
    return await tx(async (c) => {
      const { rows: [before] } = await c.query('SELECT * FROM bank_account WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!before) throw httpError(404, 'bank account not found');
      const { oldValues, newValues } = diff(before, p);
      const cols = Object.keys(newValues);
      if (cols.length) {
        await c.query(`UPDATE bank_account SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newValues[k]), actor.id, id]);
        await writeAudit(c, { userId: actor.id, table: 'bank_account', rowId: id, action: 'update', oldValues, newValues });
      }
      return id;
    });
  } catch (e) { throw dupMessage(e); }
}
async function deleteBank(actor, id, reason = null) {
  return tx(async (c) => {
    const { rows: [r] } = await c.query('SELECT id FROM bank_account WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!r) throw httpError(404, 'bank account not found');
    await c.query('UPDATE bank_txn SET deleted_at = now(), deleted_by = $1 WHERE account_id = $2 AND deleted_at IS NULL', [actor.id, id]);
    await c.query('UPDATE bank_account SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'bank_account', rowId: id, action: 'delete', reason });
  });
}
async function listTxns(accountId) {
  const { rows } = await pool.query(`
    SELECT t.id, t.account_id, ${D('t.txn_date')} AS txn_date, t.kind, t.amount::float AS amount, t.note, a.holder_name, a.bank_name, a.account_no
      FROM bank_txn t JOIN bank_account a ON a.id = t.account_id
     WHERE t.deleted_at IS NULL AND a.deleted_at IS NULL ${accountId ? 'AND t.account_id = $1' : ''} ORDER BY t.txn_date DESC, t.id DESC LIMIT 5000`, accountId ? [accountId] : []);
  return rows;
}
async function balanceOf(c, accountId, exceptTxn = null) {
  const { rows: [b] } = await c.query(`SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount ELSE -amount END), 0)::float AS bal FROM bank_txn WHERE account_id = $1 AND deleted_at IS NULL AND ($2::bigint IS NULL OR id <> $2)`, [accountId, exceptTxn]);
  return b.bal;
}
function txnFields(input) {
  if (!isDate(input.txn_date)) throw httpError(400, 'txn_date is required (YYYY-MM-DD)');
  if (!['deposit', 'withdraw'].includes(input.kind)) throw httpError(400, 'kind must be deposit or withdraw');
  if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero');
  return { txn_date: input.txn_date, kind: input.kind, amount: Number(input.amount), note: text(input.note) };
}
async function addTxn(actor, input) {
  const p = txnFields(input);
  return tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT id FROM bank_account WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [Number(input.account_id)]);
    if (!a) throw httpError(404, 'bank account not found');
    if (p.kind === 'withdraw' && (await balanceOf(c, a.id)) < p.amount) throw httpError(400, 'not enough balance in this account');
    const { rows: [r] } = await c.query('INSERT INTO bank_txn (account_id, txn_date, kind, amount, note, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING id', [a.id, p.txn_date, p.kind, p.amount, p.note, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'bank_txn', rowId: r.id, action: 'create', newValues: { account_id: a.id, ...p } });
    return r.id;
  });
}
async function updateTxn(actor, id, input) {
  const p = txnFields(input);
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM bank_txn WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'entry not found');
    await c.query('SELECT 1 FROM bank_account WHERE id = $1 FOR UPDATE', [before.account_id]);
    const bal = await balanceOf(c, before.account_id, id);
    if (bal + (p.kind === 'deposit' ? p.amount : -p.amount) < 0) throw httpError(400, 'not enough balance in this account');
    await c.query('UPDATE bank_txn SET txn_date=$1, kind=$2, amount=$3, note=$4, updated_at=now(), updated_by=$5 WHERE id=$6', [p.txn_date, p.kind, p.amount, p.note, actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'bank_txn', rowId: id, action: 'update', oldValues: { kind: before.kind, amount: Number(before.amount) }, newValues: p });
    return id;
  });
}
async function deleteTxn(actor, id, reason = null) {
  return tx(async (c) => {
    const { rows: [before] } = await c.query('SELECT * FROM bank_txn WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before) throw httpError(404, 'entry not found');
    await c.query('SELECT 1 FROM bank_account WHERE id = $1 FOR UPDATE', [before.account_id]);
    if (before.kind === 'deposit' && (await balanceOf(c, before.account_id, id)) < 0) throw httpError(400, 'deleting this deposit would make the balance negative');
    await c.query('UPDATE bank_txn SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'bank_txn', rowId: id, action: 'delete', reason });
  });
}

// ---- Roles ----
const { MODULES } = require('./auth');
function cleanPerms(list) {
  if (!Array.isArray(list)) throw httpError(400, 'permissions must be a list');
  return list.filter((p) => p && (p.can_view || p.can_create || p.can_see_money)).map((p) => {
    if (!MODULES.includes(p.module)) throw httpError(400, `unknown module ${p.module}`);
    return { module: p.module, can_view: !!p.can_view, can_create: !!p.can_create, can_see_money: !!p.can_see_money };
  });
}
async function listRoles() {
  const { rows } = await pool.query('SELECT id, name, permissions FROM app_role WHERE deleted_at IS NULL ORDER BY lower(name)');
  return rows;
}
async function saveRole(actor, id, input) {
  const name = text(input.name);
  if (!name) throw httpError(400, 'name is required');
  const permissions = cleanPerms(input.permissions || []);
  try {
    return await tx(async (c) => {
      if (id) {
        const { rows: [before] } = await c.query('SELECT * FROM app_role WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
        if (!before) throw httpError(404, 'role not found');
        await c.query('UPDATE app_role SET name=$1, permissions=$2, updated_at=now(), updated_by=$3 WHERE id=$4', [name, JSON.stringify(permissions), actor.id, id]);
        await writeAudit(c, { userId: actor.id, table: 'app_role', rowId: id, action: 'update', oldValues: { name: before.name, permissions: before.permissions }, newValues: { name, permissions } });
        return id;
      }
      const { rows: [r] } = await c.query('INSERT INTO app_role (name, permissions, created_by, updated_by) VALUES ($1,$2,$3,$3) RETURNING id', [name, JSON.stringify(permissions), actor.id]);
      await writeAudit(c, { userId: actor.id, table: 'app_role', rowId: r.id, action: 'create', newValues: { name, permissions } });
      return r.id;
    });
  } catch (e) { throw e.code === '23505' ? httpError(409, 'a role with this name already exists') : e; }
}
async function deleteRole(actor, id, reason = null) {
  return tx(async (c) => {
    const { rows: [r] } = await c.query('SELECT id FROM app_role WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!r) throw httpError(404, 'role not found');
    await c.query('UPDATE app_role SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'app_role', rowId: id, action: 'delete', reason });
  });
}

// ---- Credit Voucher: money received from a party (the "received" side of Payment) ----
async function listCredits() {
  const { rows } = await pool.query(`
    SELECT p.id, p.money_received_no AS voucher_no, ${D('p.paid_on')} AS paid_on, p.party_id, pt.name_en AS party_name_en, pt.name_bn AS party_name_bn, p.method, p.amount::float AS amount, p.note
      FROM payment p JOIN party pt ON pt.id = p.party_id
     WHERE p.direction = 'received' AND p.deleted_at IS NULL ORDER BY p.paid_on DESC, p.id DESC LIMIT 5000`);
  return rows;
}
async function addCredit(actor, input) {
  if (!Number(input.party_id)) throw httpError(400, 'party is required');
  if (!isDate(input.paid_on)) throw httpError(400, 'paid_on is required (YYYY-MM-DD)');
  if (!['cash', 'account', 'cheque', 'lc'].includes(input.method)) throw httpError(400, 'method must be cash, account, cheque or lc');
  if (!(Number(input.amount) > 0)) throw httpError(400, 'amount must be more than zero');
  return tx(async (c) => {
    const { rows: [party] } = await c.query('SELECT id FROM party WHERE id = $1 AND deleted_at IS NULL', [Number(input.party_id)]);
    if (!party) throw httpError(404, 'party not found');
    const no = text(input.money_received_no) || `CV-${String(await nextSerial(c, 'credit_voucher', '')).padStart(3, '0')}`;
    const { rows: [r] } = await c.query(`INSERT INTO payment (party_id, direction, money_received_no, method, amount, paid_on, note, created_by, updated_by) VALUES ($1,'received',$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
      [party.id, no, input.method, Number(input.amount), input.paid_on, text(input.note), actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'payment', rowId: r.id, action: 'create', newValues: { direction: 'received', voucher_no: no, amount: Number(input.amount) } });
    return { id: r.id, voucher_no: no };
  });
}

module.exports = { listBanks, addBank, updateBank, deleteBank, listTxns, addTxn, updateTxn, deleteTxn, listRoles, saveRole, deleteRole, listCredits, addCredit };
