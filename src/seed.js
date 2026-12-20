const { pool } = require('./db');
const { hashPassword } = require('./auth');

// Creates the first Admin when there is none. The password comes from ADMIN_PASSWORD; with no value
// set, a random one is printed once. Change it after the first sign-in.
async function seedAdmin() {
  const { rows } = await pool.query('SELECT 1 FROM app_user WHERE is_admin AND deleted_at IS NULL LIMIT 1');
  if (rows.length) return;
  const password = process.env.ADMIN_PASSWORD || require('crypto').randomBytes(9).toString('base64url');
  await pool.query(
    `INSERT INTO app_user (username, password_hash, full_name, is_admin) VALUES ('admin', $1, 'Administrator', true)`,
    [await hashPassword(password)]
  );
  console.log(process.env.ADMIN_PASSWORD ? 'created Admin user "admin"' : `created Admin user "admin" with password ${password}`);
}

// Company details from the client's own challan, bill and voucher. Written only when a field is still empty,
// so whatever the Admin has typed in Settings is never overwritten.
const COMPANY_DEFAULTS = {
  company_name: 'GreenWave Fashion Limited',
  company_tagline: '100% Export Oriented Knitting Factory',
  company_address: 'Yearpur, Zirabo, Ashulia, Dhaka-1341',
  company_phone: '+88 01999-919726',
  company_email: 'greenwavefashionltd@gmail.com',
};
async function seedCompany() {
  for (const [key, value] of Object.entries(COMPANY_DEFAULTS)) {
    await pool.query('INSERT INTO app_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, value]);
  }
}

module.exports = { seedAdmin, seedCompany, COMPANY_DEFAULTS };
