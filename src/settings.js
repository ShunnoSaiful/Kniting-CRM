const { pool, tx } = require('./db');
const { writeAudit } = require('./audit');

// Settings the Admin can change. 'secret' keys are never sent back to the browser.
const KEYS = {
  company_name: {}, company_name_bn: {}, company_short_name: {}, company_address: {}, company_address_bn: {}, company_phone: {}, company_tagline: {}, company_email: {}, company_bank_name: {}, company_bank_branch: {}, company_bank_account: {}, company_logo: {}, company_app_logo: {}, company_app_name: {}, company_app_show_name: {}, company_theme_color: {}, company_theme_font: {}, company_theme_font_size: {}, company_theme_font_color: {}, company_ui_layout: {}, company_ui_topbar: {}, company_ui_sidebar: {}, company_ui_side_w: {}, company_ui_table_pad: {}, company_ui_table_font: {}, company_ui_table_colw: {}, company_ui_actions: {},
  smtp_host: {}, smtp_port: {}, smtp_secure: {}, smtp_user: {}, smtp_pass: { secret: true }, mail_from: {},
};

async function getAll() {
  const { rows } = await pool.query('SELECT key, value FROM app_setting');
  const out = Object.fromEntries(Object.keys(KEYS).map((k) => [k, '']));
  for (const r of rows) if (r.key in KEYS) out[r.key] = r.value;
  return out;
}

// For the browser: secrets are replaced by a yes/no flag.
async function getPublic() {
  const all = await getAll();
  for (const k of Object.keys(KEYS)) if (KEYS[k].secret) { all[k + '_set'] = all[k] !== ''; delete all[k]; }
  return all;
}

// Only the print header fields, readable by any signed-in user.
async function getCompany() {
  const all = await getAll();
  return Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('company_')));
}

async function update(user, body) {
  const err = (m) => Object.assign(new Error(m), { status: 400 });
  const changes = {};
  for (const [k, v] of Object.entries(body)) {
    if (!(k in KEYS)) continue;
    if (KEYS[k].secret && (v === '' || v == null)) continue; // blank password box keeps the old one
    changes[k] = String(v ?? '').trim();
  }
  for (const key of ['company_logo', 'company_app_logo']) {
    if (!changes[key]) continue;
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(changes[key]);
    if (!m) throw err('the logo must be a PNG or JPEG picture');
    const bytes = Buffer.from(m[2], 'base64');
    if (bytes.length > 300 * 1024) throw err('the logo must be 300 KB or smaller');
    const isPng = bytes.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!(m[1] === 'png' ? isPng : isJpg)) throw err('the logo file is not a real picture');
  }
  if (changes.company_ui_layout && !['default', 'mini', 'boxed', 'rtl'].includes(changes.company_ui_layout)) throw err('unknown layout');
  for (const [k, presets] of [['company_ui_topbar', ['white', 'dark', 'accent', 'grey']], ['company_ui_sidebar', ['light', 'dark', 'accent', 'slate', 'deep']]]) {
    if (changes[k] && !presets.includes(changes[k]) && !/^#[0-9a-fA-F]{6}$/.test(changes[k])) throw err('unknown colour choice');
  }
  for (const k of ['company_theme_color', 'company_theme_font_color']) {
    if (changes[k] && !/^#[0-9a-fA-F]{6}$/.test(changes[k])) throw err('colours must look like #1d5fd0');
  }
  if (changes.company_theme_font && !['noto', 'noto_bn', 'system', 'serif', 'mono'].includes(changes.company_theme_font)) throw err('unknown font');
  if (changes.company_theme_font_size && !(/^\d{2}$/.test(changes.company_theme_font_size) && Number(changes.company_theme_font_size) >= 12 && Number(changes.company_theme_font_size) <= 20)) throw err('font size must be between 12 and 20');
  for (const [k, lo, hi] of [['company_ui_side_w', 200, 340], ['company_ui_table_pad', 3, 26], ['company_ui_table_font', 11, 20], ['company_ui_table_colw', 60, 260]]) {
    if (changes[k] && !(/^\d{1,3}$/.test(changes[k]) && Number(changes[k]) >= lo && Number(changes[k]) <= hi)) throw err(`${k.replace('company_ui_', '').replace('_', ' ')} must be between ${lo} and ${hi}`);
  }
  if (changes.company_ui_actions && !['icons', 'menu'].includes(changes.company_ui_actions)) throw err('unknown action button style');
  if (changes.smtp_port && !/^\d{1,5}$/.test(changes.smtp_port)) throw err('port must be a number');
  if (changes.mail_from && !/^[^\s@]+@[^\s@]+$|^.+<[^\s@]+@[^\s@]+>$/.test(changes.mail_from)) throw err('sender address is not valid');
  await tx(async (c) => {
    for (const [k, v] of Object.entries(changes)) {
      await c.query(
        `INSERT INTO app_setting (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`, [k, v]);
    }
    // Audit lists which keys changed, never the password value.
    await writeAudit(c, { userId: user.id, table: 'app_setting', rowId: 0, action: 'update',
      newValues: Object.fromEntries(Object.keys(changes).map((k) => [k, KEYS[k].secret ? '(changed)' : changes[k]])) });
  });
  return getPublic();
}

module.exports = { getAll, getPublic, getCompany, update };
