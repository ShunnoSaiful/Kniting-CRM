const crypto = require('crypto');
const { pool, tx } = require('./db');
const { writeAudit, diff } = require('./audit');
const { hashPassword, MODULES } = require('./auth');
const mailer = require('./mailer');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const EDITABLE = ['full_name', 'email', 'language', 'label', 'position', 'active', 'is_authorizer'];

// A position must be one that an employee has in the Employee table.
async function checkPosition(c, position) {
  const { rows } = await c.query('SELECT 1 FROM employee WHERE deleted_at IS NULL AND lower(btrim(designation)) = lower(btrim($1)) LIMIT 1', [position]);
  if (!rows[0]) throw httpError(400, 'the position must be a designation from the Employee table');
}

async function positions() {
  const { rows } = await pool.query("SELECT DISTINCT btrim(designation) AS position FROM employee WHERE deleted_at IS NULL AND btrim(coalesce(designation, '')) <> '' ORDER BY 1");
  return rows.map((r) => r.position);
}

async function listUsers() {
  const { rows } = await pool.query(
    `SELECT id, username, full_name, email, language, label, position, is_admin, active, is_authorizer, (signature_image IS NOT NULL) AS has_signature FROM app_user WHERE deleted_at IS NULL ORDER BY is_admin DESC, lower(username)`
  );
  return rows;
}

async function getUser(id) {
  const { rows } = await pool.query(
    'SELECT id, username, full_name, email, language, label, position, is_admin, active, is_authorizer, (signature_image IS NOT NULL) AS has_signature FROM app_user WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw httpError(404, 'user not found');
  const perms = await pool.query('SELECT module, can_view, can_create, can_edit, can_print, can_see_money FROM user_permission WHERE user_id = $1 ORDER BY module', [id]);
  return { ...rows[0], permissions: perms.rows };
}

// There is one Admin. The Admin cannot be deactivated or demoted, and nobody else can become one.
async function updateUser(actor, id, input) {
  await tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM app_user WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    const before = rows[0];
    if (!before) throw httpError(404, 'user not found');
    const patch = {};
    for (const k of EDITABLE) if (input[k] !== undefined) patch[k] = input[k] === '' ? null : input[k];
    if (patch.active === false && before.is_admin) throw httpError(400, 'the Admin cannot be deactivated');
    if ('is_authorizer' in patch && typeof patch.is_authorizer !== 'boolean') throw httpError(400, 'is_authorizer must be true or false');
    if (patch.active === false) patch.is_authorizer = false; // a deactivated user can no longer approve
    if (patch.language && !['bn', 'en'].includes(patch.language)) throw httpError(400, 'language must be bn or en');
    if (patch.position && patch.position !== before.position) await checkPosition(c, patch.position);
    if (patch.label && !['store', 'accounts', 'production'].includes(patch.label)) throw httpError(400, 'unknown label');
    const { oldValues, newValues, changed } = diff(before, patch);
    if (!changed) return;
    const cols = Object.keys(newValues);
    try {
      await c.query(
        `UPDATE app_user SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`,
        [...cols.map((k) => newValues[k]), actor.id, id]);
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'this email is already used by another user');
      throw err;
    }
    await writeAudit(c, { userId: actor.id, table: 'app_user', rowId: id, action: 'update', oldValues, newValues });
  });
  // Read after the change is committed; reading inside the transaction used another connection and saw the old row.
  return getUser(id);
}

// Admin types a temporary password for a user, for when email is not set up yet.
async function setPassword(actor, id, password) {
  if (!password || password.length < 8) throw httpError(400, 'password must be at least 8 characters');
  return tx(async (c) => {
    const r = await c.query('UPDATE app_user SET password_hash = $1, updated_at = now(), updated_by = $2 WHERE id = $3 AND deleted_at IS NULL', [await hashPassword(password), actor.id, id]);
    if (!r.rowCount) throw httpError(404, 'user not found');
    await writeAudit(c, { userId: actor.id, table: 'app_user', rowId: id, action: 'update', newValues: { password: 'changed by Admin' } });
  });
}

// Always answers the same way, so nobody can use it to find out which emails have accounts.
async function requestReset(email, baseUrl) {
  if (!email) return;
  const { rows } = await pool.query('SELECT id, full_name FROM app_user WHERE lower(email) = lower($1) AND deleted_at IS NULL AND active', [email]);
  const user = rows[0];
  if (!user) return;
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO password_reset (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [user.id, sha(token)]);
  await mailer.sendMail({
    to: email,
    subject: 'Reset your password',
    text: `Hello ${user.full_name},\n\nOpen this link within one hour to choose a new password:\n${baseUrl}/reset?token=${token}\n\nIf you did not ask for this, ignore this email.`,
  });
}

async function resetPassword(token, password) {
  if (!password || password.length < 8) throw httpError(400, 'password must be at least 8 characters');
  return tx(async (c) => {
    const { rows } = await c.query(
      'SELECT * FROM password_reset WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE', [sha(token || '')]);
    if (!rows[0]) throw httpError(400, 'this reset link is invalid or has expired');
    await c.query('UPDATE app_user SET password_hash = $1, updated_at = now(), updated_by = $2 WHERE id = $2', [await hashPassword(password), rows[0].user_id]);
    await c.query('UPDATE password_reset SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [rows[0].user_id]);
    await writeAudit(c, { userId: rows[0].user_id, table: 'app_user', rowId: rows[0].user_id, action: 'update', newValues: { password: 'reset by email link' } });
  });
}

// Signature pictures: PNG or JPEG, up to 200 KB, checked by their first bytes and not by what the browser claims.
const MAX_SIGNATURE = 200 * 1024;
function sniffImage(buf) {
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

// Only an authorizer can add a signature, and only their own.
async function setSignature(actor, base64) {
  if (!actor.is_authorizer) throw httpError(403, 'only an authorizer can upload a signature');
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length) throw httpError(400, 'no picture received');
  if (buf.length > MAX_SIGNATURE) throw httpError(400, 'the picture is larger than 200 KB');
  const mime = sniffImage(buf);
  if (!mime) throw httpError(400, 'the signature must be a PNG or JPEG picture');
  await tx(async (c) => {
    await c.query('UPDATE app_user SET signature_image = $1, signature_mime = $2, updated_at = now(), updated_by = $3 WHERE id = $3', [buf, mime, actor.id]);
    await writeAudit(c, { userId: actor.id, table: 'app_user', rowId: actor.id, action: 'update', newValues: { signature: 'uploaded' } });
  });
}

async function removeSignature(actor, id) {
  if (!actor.is_admin && String(actor.id) !== String(id)) throw httpError(403, 'you can only remove your own signature');
  await tx(async (c) => {
    await c.query('UPDATE app_user SET signature_image = NULL, signature_mime = NULL, updated_at = now(), updated_by = $1 WHERE id = $2', [actor.id, id]);
    await writeAudit(c, { userId: actor.id, table: 'app_user', rowId: id, action: 'update', newValues: { signature: 'removed' } });
  });
}

async function getSignature(id) {
  const { rows } = await pool.query('SELECT signature_image, signature_mime FROM app_user WHERE id = $1 AND is_authorizer AND deleted_at IS NULL', [id]);
  return rows[0] && rows[0].signature_image ? { data: rows[0].signature_image, mime: rows[0].signature_mime } : null;
}

// Authorizers the Admin has named, for the "who approves" drop-down.
async function listAuthorizers() {
  const { rows } = await pool.query(
    `SELECT id, full_name, (signature_image IS NOT NULL) AS has_signature FROM app_user
     WHERE is_authorizer AND active AND deleted_at IS NULL ORDER BY lower(full_name)`);
  return rows;
}

module.exports = { setSignature, removeSignature, getSignature, listAuthorizers, listUsers, positions, getUser, updateUser, setPassword, requestReset, resetPassword, MODULES };
