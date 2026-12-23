const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, tx } = require('./db');
const { writeAudit } = require('./audit');

const SECRET = process.env.JWT_SECRET || 'dev-only-change-me';

const MODULES = [
  'yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery',
  'bill', 'stat', 'sub_contract', 'production', 'store', 'expense', 'debit_balance', 'salary', 'employee', 'monthly_report',
  'party', 'doc', 'users', 'bank',
];

// Starting ticks for the three labels. An Admin can change any of them for any user.
const LABEL_DEFAULTS = {
  store: { modules: ['yarn_received', 'yarn_delivery', 'yarn_return', 'fabrics_delivery', 'fabrics_received', 'wastage_delivery', 'store'], money: false },
  accounts: { modules: ['bill', 'sub_contract', 'expense', 'debit_balance', 'salary', 'employee', 'stat', 'monthly_report'], money: true },
  production: { modules: ['production'], money: false },
};

async function hashPassword(plain) {
  return bcrypt.hash(plain, 10);
}

async function login(username, password) {
  const { rows } = await pool.query(
    'SELECT * FROM app_user WHERE lower(username) = lower($1) AND deleted_at IS NULL AND active',
    [username]
  );
  const user = rows[0];
  // Compare even when the user is missing so the time taken does not reveal which usernames exist.
  const ok = await bcrypt.compare(password || '', user ? user.password_hash : '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali');
  if (!user || !ok) return null;
  const token = jwt.sign({ uid: user.id }, SECRET, { expiresIn: '12h' });
  return { token, user: publicUser(user) };
}

function publicUser(u) {
  return { id: u.id, username: u.username, full_name: u.full_name, language: u.language, is_admin: u.is_admin, label: u.label,
    is_authorizer: !!u.is_authorizer, has_signature: !!u.signature_image };
}

async function userFromToken(token) {
  let payload;
  try { payload = jwt.verify(token, SECRET); } catch { return null; }
  const { rows } = await pool.query('SELECT * FROM app_user WHERE id = $1 AND deleted_at IS NULL AND active', [payload.uid]);
  if (!rows[0]) return null;
  const perms = await pool.query('SELECT * FROM user_permission WHERE user_id = $1', [payload.uid]);
  return { ...publicUser(rows[0]), permissions: Object.fromEntries(perms.rows.map((p) => [p.module, p])) };
}

// Admin creates a user and ticks what the user may do. Label defaults are applied, then overrides.
async function createUser(actor, { username, password, full_name, email = null, language = 'bn', label = null, position = null, is_admin = false, permissions }) {
  // There is one Admin, created at set-up. Nobody else can be made an Admin.
  if (is_admin) throw Object.assign(new Error('there is only one Admin'), { status: 400 });
  if (!password || password.length < 8) throw Object.assign(new Error('password must be at least 8 characters'), { status: 400 });
  return tx(async (c) => {
    if (position) {
      const ok = await c.query('SELECT 1 FROM employee WHERE deleted_at IS NULL AND lower(btrim(designation)) = lower(btrim($1)) LIMIT 1', [position]);
      if (!ok.rows[0]) throw Object.assign(new Error('the position must be a designation from the Employee table'), { status: 400 });
    }
    const { rows } = await c.query(
      `INSERT INTO app_user (username, password_hash, full_name, email, language, label, position, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id, username, full_name, email, language, label, position, is_admin`,
      [username, await hashPassword(password), full_name, email || null, language, label, position || null, actor.id]
    );
    const user = rows[0];
    const def = label ? LABEL_DEFAULTS[label] : null;
    const rowsToWrite = permissions || (def ? def.modules.map((m) => ({ module: m, can_view: true, can_create: true, can_edit: false, can_print: true, can_see_money: def.money })) : []);
    for (const p of rowsToWrite) {
      if (!MODULES.includes(p.module)) throw Object.assign(new Error(`unknown module ${p.module}`), { status: 400 });
      await c.query(
        `INSERT INTO user_permission (user_id, module, can_view, can_create, can_edit, can_print, can_see_money) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [user.id, p.module, !!p.can_view, !!p.can_create, !!p.can_edit, !!p.can_print, !!p.can_see_money]
      );
    }
    await writeAudit(c, { userId: actor.id, table: 'app_user', rowId: user.id, action: 'create', newValues: { ...user, permissions: rowsToWrite } });
    return user;
  });
}

// Replaces a user's per-module ticks (view, create, edit, print, see money). Delete is never granted here: it stays Admin-only.
async function setPermissions(actor, userId, permissions) {
  return tx(async (c) => {
    const before = (await c.query('SELECT module, can_view, can_create, can_edit, can_print, can_see_money FROM user_permission WHERE user_id = $1 ORDER BY module', [userId])).rows;
    await c.query('DELETE FROM user_permission WHERE user_id = $1', [userId]);
    for (const p of permissions) {
      if (!MODULES.includes(p.module)) throw Object.assign(new Error(`unknown module ${p.module}`), { status: 400 });
      await c.query(
        `INSERT INTO user_permission (user_id, module, can_view, can_create, can_edit, can_print, can_see_money) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId, p.module, !!p.can_view, !!p.can_create, !!p.can_edit, !!p.can_print, !!p.can_see_money]
      );
    }
    await writeAudit(c, { userId: actor.id, table: 'user_permission', rowId: userId, action: 'update', oldValues: { permissions: before }, newValues: { permissions } });
  });
}

module.exports = { MODULES, LABEL_DEFAULTS, hashPassword, login, userFromToken, createUser, setPermissions };
