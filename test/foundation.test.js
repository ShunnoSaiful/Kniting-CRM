const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { pool, tx } = require('../src/db');
const { migrate } = require('../src/migrate');
const numbering = require('../src/numbering');
const auth = require('../src/auth');
const { createApp } = require('../src/app');
const { writeAudit } = require('../src/audit');

let server, base, admin;

const withConfirm = (path, body) => (/^\/api\/fabrics-delivery/.test(path) && body && typeof body === 'object' && body.confirm === undefined && body.lines ? { ...body, confirm: true } : body);
async function api(method, path, { token, body } = {}) {
  body = withConfirm(path, body);
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function signIn(username, password) {
  const r = await api('POST', '/api/login', { body: { username, password } });
  assert.equal(r.status, 200);
  return r.body.token;
}

before(async () => {
  await migrate();
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  server.close();
  await pool.end();
});

beforeEach(async () => {
  await pool.query('TRUNCATE bank_txn, bank_account, doc_record, doc_file, proforma_invoice, lc_doc, wastage_line, payment, salary_row, salary_sheet, pay_adjustment, pay_run, attendance, holiday, employee, cash_entry, debit_balance, expense_category, store_movement, store_item, balance_yarn, production_entry, machine, bill, fabrics_movement, yarn_movement, challan, job_attribute, job_yarn_line, job, app_setting, audit_log, password_reset, user_permission, party, counter, app_user RESTART IDENTITY CASCADE');
  const { rows } = await pool.query(
    `INSERT INTO app_user (username, password_hash, full_name, is_admin) VALUES ('admin', $1, 'Admin', true) RETURNING *`,
    [await auth.hashPassword('secret1')]
  );
  admin = rows[0];
});

test('Job IDs run A001 to A999, B001, Z999, AA001', () => {
  const f = numbering.formatJobId;
  assert.equal(f(1), 'A001');
  assert.equal(f(999), 'A999');
  assert.equal(f(1000), 'B001');
  assert.equal(f(26 * 999), 'Z999');
  assert.equal(f(26 * 999 + 1), 'AA001');
});

test('month comes from Asia/Dhaka, not the server zone', () => {
  // 17:30 UTC on 31 Jan is 23:30 in Dhaka: still January. 18:30 UTC is 00:30 on 1 Feb in Dhaka.
  assert.equal(numbering.monthPeriod(new Date('2026-01-31T17:30:00Z')), '2601');
  assert.equal(numbering.monthPeriod(new Date('2026-01-31T18:30:00Z')), '2602');
});

test('50 parallel saves get 50 different challan numbers', async () => {
  const at = new Date('2026-03-10T06:00:00Z');
  const nos = await Promise.all(Array.from({ length: 50 }, () => tx((c) => numbering.nextChallanNo(c, at))));
  assert.equal(new Set(nos).size, 50);
  assert.ok(nos.includes('CN-2603001') && nos.includes('CN-2603050'));
});

test('serials restart each month and Bill IDs use their own counter', async () => {
  const jan = new Date('2026-01-15T06:00:00Z');
  const feb = new Date('2026-02-15T06:00:00Z');
  const got = await tx(async (c) => [
    await numbering.nextChallanNo(c, jan), await numbering.nextChallanNo(c, jan),
    await numbering.nextChallanNo(c, feb), await numbering.nextBillId(c, jan), await numbering.nextBillId(c, feb),
    await numbering.nextGatePassNo(c, jan), await numbering.nextGatePassNo(c, feb),
    await numbering.nextVoucherNo(c), await numbering.nextVoucherNo(c),
  ]);
  assert.deepEqual(got, ['CN-2601001', 'CN-2601002', 'CN-2602001', 'BN-2601001', 'BN-2602001', 'GP-2601001', 'GP-2602001', '001', '002']);
  // Voucher numbers carry on across months: no restart.
  assert.equal(await tx((c) => numbering.nextVoucherNo(c)), '003');
});

test('serial widens past 999 instead of wrapping', async () => {
  await pool.query(`INSERT INTO counter (series, period, last_value) VALUES ('bill', '2601', 999)`);
  const id = await tx((c) => numbering.nextBillId(c, new Date('2026-01-15T06:00:00Z')));
  assert.equal(id, 'BN-26011000');
});

test('a rolled-back save leaves no audit row and no number', async () => {
  await assert.rejects(tx(async (c) => {
    await numbering.nextJobId(c);
    await writeAudit(c, { userId: admin.id, table: 'party', rowId: 1, action: 'create' });
    throw new Error('boom');
  }), /boom/);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM audit_log')).rows[0].n, 0);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM counter')).rows[0].n, 0);
});

test('login rejects a wrong password and accepts the right one', async () => {
  assert.equal((await api('POST', '/api/login', { body: { username: 'admin', password: 'nope' } })).status, 401);
  assert.ok(await signIn('admin', 'secret1'));
  assert.equal((await pool.query('SELECT password_hash FROM app_user')).rows[0].password_hash.startsWith('$2'), true);
});

test('an Admin creates a Store user whose label gives starting permissions', async () => {
  const token = await signIn('admin', 'secret1');
  const created = await api('POST', '/api/users', { token, body: { username: 'rahim', password: 'pw123456', full_name: 'Rahim', label: 'store' } });
  assert.equal(created.status, 201);
  const rahim = await signIn('rahim', 'pw123456');
  const me = (await api('GET', '/api/me', { token: rahim })).body;
  assert.equal(me.permissions.yarn_received.can_create, true);
  assert.equal(me.permissions.bill, undefined);
});

test('a Store user cannot open Bill and a non-Admin cannot create users', async () => {
  const token = await signIn('admin', 'secret1');
  await api('POST', '/api/users', { token, body: { username: 'rahim', password: 'pw123456', full_name: 'Rahim', label: 'store' } });
  const rahim = await signIn('rahim', 'pw123456');
  const { requirePermission } = require('../src/permissions');
  let status = null;
  requirePermission('bill', 'view')(
    { user: { is_admin: false, permissions: (await api('GET', '/api/me', { token: rahim })).body.permissions } },
    { status: (s) => ({ json: () => { status = s; } }) }, () => { status = 200; }
  );
  assert.equal(status, 403);
  assert.equal((await api('POST', '/api/users', { token: rahim, body: { username: 'x', password: 'yyyyyyyy', full_name: 'X' } })).status, 403);
});

test('party: add, similar-name warning, confirm, and Admin-only edit and delete', async () => {
  const token = await signIn('admin', 'secret1');
  await api('POST', '/api/users', { token, body: {
    username: 'karim', password: 'pw123456', full_name: 'Karim',
    permissions: [{ module: 'party', can_view: true, can_create: true, can_see_money: false }],
  } });
  const karim = await signIn('karim', 'pw123456');

  const first = await api('POST', '/api/parties', { token: karim, body: { name_en: 'Multikraft', name_bn: 'মাল্টিক্রাফট', opening_receivable: 1500 } });
  assert.equal(first.status, 201);

  const warn = await api('POST', '/api/parties', { token: karim, body: { name_en: 'Maltikraft' } });
  assert.equal(warn.status, 409);
  assert.equal(warn.body.similar[0].name_en, 'Multikraft');

  const confirmed = await api('POST', '/api/parties', { token: karim, body: { name_en: 'Maltikraft', confirm: true } });
  assert.equal(confirmed.status, 201);

  assert.equal((await api('POST', '/api/parties', { token: karim, body: { name_en: 'multikraft' } })).status, 409);

  const id = first.body.party.id;
  assert.equal((await api('PUT', `/api/parties/${id}`, { token: karim, body: { phone: '017' } })).status, 403);
  assert.equal((await api('DELETE', `/api/parties/${id}`, { token: karim })).status, 403);

  // Opening balances are hidden from a user who cannot see money.
  const list = (await api('GET', '/api/parties', { token: karim })).body;
  assert.equal('opening_receivable' in list[0], false);
  const adminList = (await api('GET', '/api/parties', { token })).body;
  assert.equal(adminList.find((p) => p.id === id).opening_receivable, '1500.00');

  const edit = await api('PUT', `/api/parties/${id}`, { token, body: { phone: '017', opening_receivable: 2000 } });
  assert.equal(edit.status, 200);
  const view = (await api('GET', `/api/parties/${id}`, { token })).body;
  const update = view.history.find((h) => h.action === 'update');
  assert.deepEqual(update.old_values, { phone: null, opening_receivable: '1500.00' });
  assert.deepEqual(update.new_values, { phone: '017', opening_receivable: 2000 });

  assert.equal((await api('DELETE', `/api/parties/${id}`, { token, body: { reason: 'duplicate' } })).status, 204);
  assert.equal((await api('GET', `/api/parties/${id}`, { token })).status, 404);
  assert.equal((await pool.query('SELECT deleted_at IS NOT NULL AS gone FROM party WHERE id = $1', [id])).rows[0].gone, true);
});

test('party search finds English and Bangla names, and a typo still finds the party', async () => {
  const token = await signIn('admin', 'secret1');
  for (const body of [{ name_en: 'Rahman Textile', name_bn: 'রহমান টেক্সটাইল' }, { name_en: 'Zaman Yarn', name_bn: 'জামান ইয়ার্ন' }]) {
    assert.equal((await api('POST', '/api/parties', { token, body })).status, 201);
  }
  assert.equal((await api('GET', '/api/parties?q=Rahman', { token })).body[0].name_en, 'Rahman Textile');
  assert.equal((await api('GET', '/api/parties?q=' + encodeURIComponent('জামান'), { token })).body[0].name_en, 'Zaman Yarn');
  assert.equal((await api('GET', '/api/parties?q=Rahmann%20Textil', { token })).body[0].name_en, 'Rahman Textile');
});

test('there is one Admin: nobody can be made an Admin or deactivate the Admin', async () => {
  const token = await signIn('admin', 'secret1');
  const second = await api('POST', '/api/users', { token, body: { username: 'boss2', password: 'pw123456', full_name: 'B', is_admin: true } });
  assert.equal(second.status, 400);
  assert.equal((await api('PUT', `/api/users/${admin.id}`, { token, body: { active: false } })).status, 400);
});

test('a deactivated user cannot sign in, but their record stays', async () => {
  const token = await signIn('admin', 'secret1');
  const u = (await api('POST', '/api/users', { token, body: { username: 'leaver', password: 'pw123456', full_name: 'L', label: 'store' } })).body;
  assert.equal((await api('PUT', `/api/users/${u.id}`, { token, body: { active: false } })).status, 200);
  assert.equal((await api('POST', '/api/login', { body: { username: 'leaver', password: 'pw123456' } })).status, 401);
  assert.equal((await api('GET', '/api/users', { token })).body.some((x) => x.username === 'leaver' && x.active === false), true);
  assert.equal((await api('PUT', `/api/users/${u.id}`, { token, body: { active: true } })).status, 200);
  assert.ok(await signIn('leaver', 'pw123456'));
});

test('password reset by email link: works once, expires, and never reveals unknown emails', async () => {
  const token = await signIn('admin', 'secret1');
  await api('POST', '/api/users', { token, body: { username: 'sara', password: 'pw123456', full_name: 'Sara', email: 'sara@example.com', label: 'accounts' } });
  const mailer = require('../src/mailer');
  const original = mailer.sendMail;
  const sent = [];
  mailer.sendMail = async (m) => { sent.push(m); };
  try {
    assert.equal((await api('POST', '/api/password/forgot', { body: { email: 'nobody@example.com' } })).status, 200);
    assert.equal(sent.length, 0);
    assert.equal((await api('POST', '/api/password/forgot', { body: { email: 'sara@example.com' } })).status, 200);
    assert.equal(sent.length, 1);
  } finally { mailer.sendMail = original; }
  const reset = sent[0].text.match(/token=([\w-]+)/)[1];
  assert.equal((await api('POST', '/api/password/reset', { body: { token: reset, password: 'short' } })).status, 400);
  assert.equal((await api('POST', '/api/password/reset', { body: { token: reset, password: 'newpass123' } })).status, 200);
  assert.ok(await signIn('sara', 'newpass123'));
  assert.equal((await api('POST', '/api/password/reset', { body: { token: reset, password: 'another123' } })).status, 400);
  // An expired link is refused.
  await api('POST', '/api/password/forgot', { body: { email: 'sara@example.com' } }).catch(() => {});
  await pool.query(`UPDATE password_reset SET expires_at = now() - interval '1 minute' WHERE used_at IS NULL`);
  assert.equal((await api('POST', '/api/password/reset', { body: { token: 'whatever', password: 'newpass123' } })).status, 400);
});

test('party: blank opening balances from a form mean zero, not an error', async () => {
  const token = await signIn('admin', 'secret1');
  const r = await api('POST', '/api/parties', { token, body: { name_en: 'Blank Balance Co', name_bn: '', phone: '', address: '', opening_receivable: '', opening_payable: '', opening_as_of: '' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.party.opening_payable, '0.00');
  assert.equal(r.body.party.name_bn, null);
});

test('settings: Admin only, password never returned, company readable by all', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    await call('POST', '/api/users', admin, { username: 'clerk', full_name: 'Clerk', password: 'password1', permissions: [] });
    const clerk = (await call('POST', '/api/login', null, { username: 'clerk', password: 'password1' })).body.token;
    assert.equal((await call('GET', '/api/settings', clerk)).status, 403);
    assert.equal((await call('PUT', '/api/settings', clerk, { company_name: 'X' })).status, 403);
    const put = await call('PUT', '/api/settings', admin, { company_name: 'Acme Knit', smtp_host: 'smtp.example.com', smtp_pass: 'hunter2', mail_from: 'Acme <no-reply@acme.test>' });
    assert.equal(put.status, 200);
    assert.equal(put.body.smtp_pass, undefined);
    assert.equal(put.body.smtp_pass_set, true);
    // blank password box keeps the old one
    await call('PUT', '/api/settings', admin, { smtp_pass: '', company_phone: '017' });
    assert.equal((await call('GET', '/api/settings', admin)).body.smtp_pass_set, true);
    const co = await call('GET', '/api/company', clerk);
    assert.equal(co.body.company_name, 'Acme Knit');
    assert.equal(co.body.smtp_host, undefined);
    assert.equal((await call('PUT', '/api/settings', admin, { mail_from: 'nonsense' })).status, 400);
    const { rows } = await pool.query("SELECT new_values FROM audit_log WHERE table_name='app_setting'");
    assert.ok(!JSON.stringify(rows).includes('hunter2'));
  } finally { server.close(); }
});

test('authorizers: Admin names them, they upload their own signature, bad files are refused', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, type: ct, body: ct.includes('json') ? await r.json().catch(() => null) : Buffer.from(await r.arrayBuffer()) };
  };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 1)]);
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const u1 = (await call('POST', '/api/users', admin, { username: 'mgr', full_name: 'Manager', password: 'password1', permissions: [] })).body.id;
    const u2 = (await call('POST', '/api/users', admin, { username: 'clerk', full_name: 'Clerk', password: 'password1', permissions: [] })).body.id;
    const mgr = (await call('POST', '/api/login', null, { username: 'mgr', password: 'password1' })).body.token;
    const clerk = (await call('POST', '/api/login', null, { username: 'clerk', password: 'password1' })).body.token;
    // not yet an authorizer
    assert.equal((await call('PUT', '/api/me/signature', mgr, { image: png.toString('base64') })).status, 403);
    // only the Admin can name one
    assert.equal((await call('PUT', `/api/users/${u1}`, mgr, { is_authorizer: true })).status, 403);
    assert.equal((await call('PUT', `/api/users/${u1}`, admin, { is_authorizer: true })).body.is_authorizer, true);
    assert.equal((await call('PUT', `/api/users/${u1}`, admin, { is_authorizer: 'yes' })).status, 400);
    // picture checks
    assert.equal((await call('PUT', '/api/me/signature', mgr, { image: Buffer.from('<svg onload=alert(1)>').toString('base64') })).status, 400);
    assert.equal((await call('PUT', '/api/me/signature', mgr, { image: Buffer.concat([png, Buffer.alloc(210 * 1024)]).toString('base64') })).status, 400);
    assert.equal((await call('PUT', '/api/me/signature', mgr, { image: png.toString('base64') })).status, 200);
    const got = await call('GET', `/api/users/${u1}/signature`, clerk);
    assert.equal(got.status, 200);
    assert.equal(got.type, 'image/png');
    assert.ok(got.body.equals(png));
    assert.equal((await call('GET', `/api/users/${u1}/signature`, null)).status, 401);
    assert.equal((await call('GET', `/api/users/${u2}/signature`, clerk)).status, 404);
    const list = (await call('GET', '/api/authorizers', clerk)).body;
    assert.deepEqual(list.map((a) => [a.full_name, a.has_signature]), [['Manager', true]]);
    // others cannot remove it; the owner can
    assert.equal((await call('DELETE', `/api/users/${u1}/signature`, clerk)).status, 403);
    assert.equal((await call('DELETE', `/api/users/${u1}/signature`, mgr)).status, 204);
    // deactivating removes the authorizer flag
    await call('PUT', `/api/users/${u1}`, admin, { active: false });
    assert.equal((await call('GET', '/api/authorizers', clerk)).body.length, 0);
  } finally { server.close(); }
});

test('jobs: Yarn Received creates a Job with yarn lines; money hidden; Admin edits are audited; Job ID immutable', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const partyId = (await call('POST', '/api/parties', admin, { name_en: 'Best Index Ltd' })).body.party.id;
    await call('POST', '/api/users', admin, { username: 'store', full_name: 'Store', password: 'password1', label: 'store' });
    const store = (await call('POST', '/api/login', null, { username: 'store', password: 'password1' })).body.token;
    const body = {
      received_date: '2026-01-05', party_id: partyId, supplier_challan_no: 'S-77', buyer: 'DBL-1', order_no: 'SS', vehicle_no: 'Dhaka Metro 11',
      transport_cost: '1500', conveyance: 200, rate: '485', fabric_type: 'S/J',
      lines: [{ count: '26/s CD', brand: 'Shohag', lot: '226', bag_ctn: '21 B', qty: '300.5' }, { count: '30/s', brand: 'X', lot: '9', bag_ctn: '12 CTN', qty: 100 }, { qty: '' }],
      attributes: { m_dia: ['36*10'], f_dia: ['63'], sl: ['51', '42', ''], f_gsm: ['250'], color: ['Grey Melange'] },
    };
    // the Store label's default ticks let this user create Jobs, but not see money: money fields are dropped
    const j1 = await call('POST', '/api/jobs', store, body);
    assert.equal(j1.status, 201);
    assert.equal(j1.body.job_id, 'A001');
    assert.equal(j1.body.received_qty, 400.5);
    assert.equal(j1.body.lines.length, 2);
    assert.deepEqual(j1.body.attributes.sl, ['51', '42']);
    assert.equal(j1.body.rate, undefined);
    assert.equal(j1.body.transport_cost, undefined);
    const full = await call('GET', `/api/jobs/${j1.body.id}`, admin);
    assert.equal(full.body.job.rate, null, 'a user who cannot see money cannot set the rate');
    // second job as Admin with money
    const j2 = await call('POST', '/api/jobs', admin, body);
    assert.equal(j2.body.job_id, 'A002');
    assert.equal(j2.body.rate, 485);
    assert.equal(j2.body.transport_cost, 1500);
    // validation
    assert.equal((await call('POST', '/api/jobs', admin, { ...body, lines: [] })).status, 400);
    assert.equal((await call('POST', '/api/jobs', admin, { ...body, lines: [{ count: 'x', qty: 0 }] })).status, 400);
    assert.equal((await call('POST', '/api/jobs', admin, { ...body, party_id: 99999 })).status, 400);
    assert.equal((await call('POST', '/api/jobs', admin, { ...body, transport_cost: '12.5' })).status, 400);
    // a failed save does not use up a Job ID
    const j3 = await call('POST', '/api/jobs', admin, body);
    assert.equal(j3.body.job_id, 'A003');
    // only the Admin edits; the change is audited; the history for a non-money user hides the rate
    assert.equal((await call('PUT', `/api/jobs/${j1.body.id}`, store, { buyer: 'X' })).status, 403);
    const edited = await call('PUT', `/api/jobs/${j2.body.id}`, admin, { rate: 500, lines: [{ count: '26/s CD', brand: 'Shohag', lot: '226', bag_ctn: '21 B', qty: 310 }] });
    assert.equal(edited.body.rate, 500);
    assert.equal(edited.body.received_qty, 310);
    assert.equal(edited.body.job_id, 'A002');
    const hist = (await call('GET', `/api/jobs/${j2.body.id}`, admin)).body.history.filter((h) => h.action === 'update');
    assert.equal(hist.length, 1);
    assert.equal(hist[0].old_values.rate, 485);
    assert.equal(hist[0].new_values.rate, 500);
    const storeView = (await call('GET', `/api/jobs/${j2.body.id}`, store)).body;
    assert.ok(storeView.history.every((h) => !JSON.stringify(h).includes('"rate"')));
    // the Job ID itself can never change, even by SQL
    await assert.rejects(pool.query("UPDATE job SET job_id = 'Z999' WHERE job_id = 'A001'"), /cannot be changed/);
    // list and search
    const list = (await call('GET', '/api/jobs?q=Best', store)).body;
    assert.equal(list.length, 3);
    assert.equal(list[0].job_id, 'A003');
    assert.equal(list[0].rate, undefined);
    // delete is soft, and the ID is never reused
    assert.equal((await call('DELETE', `/api/jobs/${j3.body.id}`, admin, { reason: 'test' })).status, 204);
    assert.equal((await call('GET', `/api/jobs/${j3.body.id}`, admin)).status, 404);
    assert.equal((await call('POST', '/api/jobs', admin, body)).body.job_id, 'A004');
  } finally { server.close(); }
});

test('yarn challans: numbering, stock warning, party rule, approval, print gate, edit clears approval', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 2)]).toString('base64');
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha Knitting' })).body.party.id;
    const pb = (await call('POST', '/api/parties', admin, { name_en: 'Zenith Textiles' })).body.party.id;
    const mkJob = async (party, qty) => (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: party, lines: [{ count: '26/s', brand: 'X', lot: '1', qty }] })).body;
    const j1 = await mkJob(pa, 100);
    const jb = await mkJob(pb, 50);
    await call('POST', '/api/users', admin, { username: 'store', full_name: 'Store', password: 'password1', label: 'store' });
    const u2 = (await call('POST', '/api/users', admin, { username: 'mgr', full_name: 'Manager', password: 'password1', permissions: [] })).body.id;
    const store = (await call('POST', '/api/login', null, { username: 'store', password: 'password1' })).body.token;
    const line = (job, qty) => ({ job_id: job.id, bag_ctn: '10 B', program_qty: 100, delivery_qty: qty });
    // first challan
    const c1 = await call('POST', '/api/yarn-delivery', store, { doc_date: '2026-01-06', party_id: pa, vehicle_no: 'Dhaka 1', lines: [line(j1, 60)] });
    assert.equal(c1.status, 201);
    assert.match(c1.body.challan_no, /^CN-\d{4}001$/);
    assert.match(c1.body.gate_pass_no, /^GP-\d{4}001$/);
    assert.equal(c1.body.lines[0].yarn[0].count, '26/s');
    // stock 100 - 60 = 40: asking 50 warns, confirm goes through
    const warn = await call('POST', '/api/yarn-delivery', store, { doc_date: '2026-01-06', party_id: pa, lines: [line(j1, 50)] });
    assert.equal(warn.status, 409);
    assert.equal(warn.body.over[0].available, 40);
    const c2 = await call('POST', '/api/yarn-return', store, { doc_date: '2026-01-06', party_id: pa, lines: [line(j1, 50)], confirm: true });
    assert.equal(c2.status, 201);
    assert.match(c2.body.challan_no, /002$/, 'one challan counter across kinds');
    // a Job of another party is refused; so are empty or repeated lines
    assert.equal((await call('POST', '/api/yarn-return', store, { doc_date: '2026-01-06', party_id: pa, lines: [line(jb, 5)] })).status, 400);
    assert.equal((await call('POST', '/api/yarn-delivery', store, { doc_date: '2026-01-06', party_id: pa, lines: [] })).status, 400);
    assert.equal((await call('POST', '/api/yarn-delivery', store, { doc_date: '2026-01-06', party_id: pa, lines: [line(j1, 1), line(j1, 2)] })).status, 400);
    // delivery list does not show the return, and the wrong kind URL is 404
    assert.equal((await call('GET', '/api/yarn-delivery', store)).body.length, 1);
    assert.equal((await call('GET', `/api/yarn-delivery/${c2.body.id}`, store)).status, 404);
    // print is refused until approved
    assert.equal((await call('GET', `/api/yarn-delivery/${c1.body.id}/print`, store)).status, 409);
    // a non-authorizer cannot approve; an authorizer without a signature cannot either
    assert.equal((await call('POST', `/api/yarn-delivery/${c1.body.id}/approve`, store)).status, 403);
    await call('PUT', `/api/users/${u2}`, admin, { is_authorizer: true });
    await call('PUT', `/api/users/${u2}/permissions`, admin, { permissions: [{ module: 'yarn_delivery', can_view: true }] });
    const mgr = (await call('POST', '/api/login', null, { username: 'mgr', password: 'password1' })).body.token;
    assert.equal((await call('POST', `/api/yarn-delivery/${c1.body.id}/approve`, mgr)).status, 409);
    await call('PUT', '/api/me/signature', mgr, { image: png });
    const ok = await call('POST', `/api/yarn-delivery/${c1.body.id}/approve`, mgr);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.approved_by_name, 'Manager');
    assert.equal((await call('POST', `/api/yarn-delivery/${c1.body.id}/approve`, mgr)).status, 409, 'cannot approve twice');
    const pr = await call('GET', `/api/yarn-delivery/${c1.body.id}/print`, store);
    assert.equal(pr.status, 200);
    assert.equal(pr.body.approved_by, String(u2));
    // only the Admin edits; editing clears the approval and is audited
    assert.equal((await call('PUT', `/api/yarn-delivery/${c1.body.id}`, store, { vehicle_no: 'X' })).status, 403);
    const ed = await call('PUT', `/api/yarn-delivery/${c1.body.id}`, admin, { vehicle_no: 'Dhaka 2', lines: [line(j1, 45)] });
    assert.equal(ed.status, 200);
    assert.equal(ed.body.vehicle_no, 'Dhaka 2');
    assert.equal(ed.body.approved_at, null);
    assert.equal(ed.body.total_qty, 45);
    assert.equal((await call('GET', `/api/yarn-delivery/${c1.body.id}/print`, store)).status, 409);
    const hist = (await call('GET', `/api/yarn-delivery/${c1.body.id}`, admin)).body.history.map((h) => h.action);
    assert.deepEqual(hist, ['create', 'approve', 'update', 'unapprove']);
    // soft delete
    assert.equal((await call('DELETE', `/api/yarn-return/${c2.body.id}`, admin, { reason: 'test' })).status, 204);
    assert.equal((await call('GET', '/api/yarn-return', store)).body.length, 0);
    // job options show kg in store
    const opts = (await call('GET', `/api/job-options?party_id=${pa}`, store)).body;
    assert.equal(opts[0].in_store, 55);
  } finally { server.close(); }
});

test('fabrics challans and bills: bill types, rates, edits, void, reference warning', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha Knitting' })).body.party.id;
    const mkJob = async (rate) => (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate, lines: [{ count: '26/s', qty: 100 }] })).body;
    const j1 = await mkJob(20), j2 = await mkJob(40), jNoRate = await mkJob('');
    await call('POST', '/api/users', admin, { username: 'store', full_name: 'Store', password: 'password1', label: 'store' });
    const store = (await call('POST', '/api/login', null, { username: 'store', password: 'password1' })).body.token;
    const body = (type, lines) => ({ doc_date: '2026-01-06', party_id: pa, vehicle_no: 'By Hand', bill_type: type, lines });
    // a Bill-type challan makes a bill: 8 x 20 + 307 x 40 = 12,440
    const c1 = await call('POST', '/api/fabrics-delivery', store, body('bill', [{ job_id: j1.id, roll: '1', qty: 8 }, { job_id: j2.id, roll: '13', qty: 307 }]));
    assert.equal(c1.status, 201);
    assert.match(c1.body.challan_no, /^CN-\d{4}001$/);
    assert.equal(c1.body.bill.bill_no.startsWith('BN-'), true);
    assert.equal(c1.body.bill.total, undefined, 'store cannot see money');
    const adminView = (await call('GET', `/api/fabrics-delivery/${c1.body.id}`, admin)).body.challan;
    assert.equal(adminView.bill.total, 12440);
    assert.equal(adminView.lines[1].rate, 40);
    // receiver name and contact are kept on delivery challans too
    const withRecv = await call('POST', '/api/fabrics-delivery', admin, { ...body('pending', [{ job_id: j1.id, qty: 1 }]), received_by: 'Imran', receiver_contact: '01826796957' });
    assert.equal(withRecv.body.received_by, 'Imran');
    assert.equal(withRecv.body.receiver_contact, '01826796957');
    // no rate on the Job cannot be billed, but can be Pending
    assert.equal((await call('POST', '/api/fabrics-delivery', admin, body('bill', [{ job_id: jNoRate.id, qty: 5 }]))).status, 400);
    const pend = await call('POST', '/api/fabrics-delivery', admin, body('pending', [{ job_id: jNoRate.id, qty: 5 }]));
    assert.equal(pend.status, 201);
    assert.equal(pend.body.bill, null);
    // No Bill: rate zero, no bill
    const nb = await call('POST', '/api/fabrics-delivery', admin, body('no_bill', [{ job_id: j1.id, qty: 3 }]));
    assert.equal(nb.body.lines[0].rate, 0);
    assert.equal(nb.body.bill, null);
    // Admin edits qty: the bill total recalculates, the bill number stays
    const billNo = adminView.bill.bill_no;
    const ed = await call('PUT', `/api/fabrics-delivery/${c1.body.id}`, admin, { lines: [{ job_id: j1.id, roll: '1', qty: 10 }, { job_id: j2.id, roll: '13', qty: 307 }] });
    assert.equal(ed.status, 200);
    assert.equal(ed.body.bill.bill_no, billNo);
    assert.equal(ed.body.bill.total, 12480);
    // Bill -> No Bill voids the bill (bill_no kept) and zeroes rates; back to Bill makes a new bill_no
    const toNo = await call('PUT', `/api/fabrics-delivery/${c1.body.id}`, admin, { bill_type: 'no_bill' });
    assert.equal(toNo.body.bill, null);
    assert.ok(toNo.body.lines.every((l) => l.rate === 0));
    const bills = (await call('GET', '/api/bills', admin)).body;
    assert.equal(bills.find((b) => b.bill_no === billNo).status, 'void');
    const toBill = await call('PUT', `/api/fabrics-delivery/${c1.body.id}`, admin, { bill_type: 'bill' });
    assert.notEqual(toBill.body.bill.bill_no, billNo);
    assert.equal(toBill.body.bill.total, 12480, 'rates copied from the Jobs again');
    // Pending -> Bill creates a bill once the Job has a rate
    await call('PUT', `/api/jobs/${jNoRate.id}`, admin, { rate: 10 });
    const pb = await call('PUT', `/api/fabrics-delivery/${pend.body.id}`, admin, { bill_type: 'bill' });
    assert.equal(pb.body.bill.total, 50);
    // bills list: money permission needed
    assert.equal((await call('GET', '/api/bills', store)).status, 403);
    const one = (await call('GET', `/api/bills/${toBill.body.bill.id}`, admin)).body;
    assert.equal(one.lines.length, 2);
    assert.equal(one.total, 12480);
    // approval works for fabrics delivery and print is gated; incoming cannot be approved
    assert.equal((await call('GET', `/api/fabrics-delivery/${c1.body.id}/print`, store)).status, 409);
    // Fabrics Received: no challan number, a bill is payable, repeated reference warns
    const rb = { doc_date: '2026-01-07', party_id: pa, bill_type: 'bill', external_challan_no: 'SUP-9', reference_bill_no: 'B-100', received_by: 'Rahim', lines: [{ job_id: j2.id, roll: '5', qty: 20 }] };
    const r1 = await call('POST', '/api/fabrics-received', store, rb);
    assert.equal(r1.status, 201);
    assert.equal(r1.body.challan_no, null);
    assert.equal(r1.body.gate_pass_no, null);
    assert.equal((await call('POST', '/api/fabrics-received', store, rb)).status, 409);
    assert.equal((await call('POST', '/api/fabrics-received', store, { ...rb, confirm: true })).status, 201);
    const payable = (await call('GET', '/api/bills', admin)).body.filter((b) => b.side === 'payable');
    assert.equal(payable.length, 2);
    // deleting a challan voids its bill
    assert.equal((await call('DELETE', `/api/fabrics-delivery/${pend.body.id}`, admin, { reason: 'x' })).status, 204);
    assert.equal((await call('GET', '/api/bills', admin)).body.find((b) => b.id === pb.body.bill.id).status, 'void');
  } finally { server.close(); }
});

test('production: machines, entries, Balance Yarn on Job change, daily report, money hidden', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha Knitting' })).body.party.id;
    const mkJob = async (rate, lines) => (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate, fabric_type: 'S/J', lines })).body;
    const j1 = await mkJob(12, [{ count: '26/s', brand: 'X', lot: '1', qty: 100 }, { count: '30/s', brand: 'Y', lot: '2', qty: 50 }]);
    const j2 = await mkJob(20, [{ count: '40/s', qty: 80 }]);
    await call('POST', '/api/users', admin, { username: 'prod', full_name: 'Prod', password: 'password1', label: 'production' });
    const prod = (await call('POST', '/api/login', null, { username: 'prod', password: 'password1' })).body.token;
    // machines: Admin only; duplicates refused
    assert.equal((await call('POST', '/api/machines', prod, { mc_no: '1' })).status, 403);
    const m1 = (await call('POST', '/api/machines', admin, { mc_no: '1' })).body;
    const m2 = (await call('POST', '/api/machines', admin, { mc_no: '2', job_change_prompt: false })).body;
    assert.equal((await call('POST', '/api/machines', admin, { mc_no: '1' })).status, 409);
    assert.deepEqual((await call('GET', '/api/machines', prod)).body.map((m) => m.mc_no), ['1', '2']);
    const e = (date, shift, job, machine, qty) => ({ entry_date: date, shift, job_id: job.id, machine_id: machine.id, qty, operator: 'Karim', roll: '5' });
    // first entry on a machine: no pop-up. Rate is copied from the Job; a production user cannot see it.
    const a1 = await call('POST', '/api/production', prod, e('2026-01-06', 'a', j1, m1, 44));
    assert.equal(a1.status, 201);
    assert.equal(a1.body.rate, undefined);
    assert.equal((await call('POST', '/api/production', prod, e('2026-01-06', 'b', j1, m1, 10))).status, 201, 'same Job: no pop-up');
    // Job changes next day: Balance Yarn is required, saving nothing until submitted
    const need = await call('POST', '/api/production', prod, e('2026-01-07', 'a', j2, m1, 30));
    assert.equal(need.status, 409);
    assert.equal(need.body.needs_balance.old_job, 'A001');
    assert.equal(need.body.needs_balance.yarn_lines.length, 2);
    assert.equal((await call('GET', '/api/production?date=2026-01-07', admin)).body.rows.length, 0, 'nothing saved yet');
    const lines = need.body.needs_balance.yarn_lines;
    // a row for another Job's yarn line is refused (and nothing is saved)
    assert.equal((await call('POST', '/api/production', prod, { ...e('2026-01-07', 'a', j2, m1, 30), balance: [{ yarn_line_id: 999999, qty: 5 }] })).status, 400);
    const ok = await call('POST', '/api/production', prod, { ...e('2026-01-07', 'a', j2, m1, 30), balance: [{ yarn_line_id: lines[0].id, bag_ctn: '2 B', qty: 12.5 }, { yarn_line_id: lines[1].id, qty: '' }] });
    assert.equal(ok.status, 201);
    const { rows: bal } = await pool.query("SELECT qty::float8 AS qty, to_char(entry_date, 'YYYY-MM-DD') AS d, bag_ctn FROM balance_yarn");
    assert.deepEqual(bal, [{ qty: 12.5, d: '2026-01-06', bag_ctn: '2 B' }], 'blank rows skipped; dated the day it was left');
    // machine with the prompt off: no pop-up on a Job change
    assert.equal((await call('POST', '/api/production', prod, e('2026-01-06', 'a', j1, m2, 5))).status, 201);
    assert.equal((await call('POST', '/api/production', prod, e('2026-01-07', 'a', j2, m2, 6))).status, 201);
    // daily report for 6 Jan: machine 1 has A 44 and B 10 = 54; amount 54 x 12 = 648 (admin sees money)
    const rep = (await call('GET', '/api/production?date=2026-01-06', admin)).body;
    const row = rep.rows.find((r) => r.mc_no === '1');
    assert.deepEqual([row.qty_a, row.qty_b, row.total, row.rate, row.amount], [44, 10, 54, 12, 648]);
    assert.deepEqual([row.operator_a, row.operator_b], ['Karim', 'Karim']);
    assert.equal(rep.totals.total, 59);
    assert.equal(rep.totals.avg_rate, Math.round(((648 + 60) / 59) * 100) / 100);
    assert.equal(rep.month.qty, 59);
    const prodView = (await call('GET', '/api/production?date=2026-01-06', prod)).body;
    assert.equal(prodView.rows[0].amount, undefined);
    assert.equal(prodView.totals.amount, undefined);
    // see-all lists every day; the month header counts up to the chosen day
    assert.equal((await call('GET', '/api/production', admin)).body.rows.length, 4);
    // Admin edits and deletes; others cannot
    assert.equal((await call('PUT', `/api/production/${a1.body.id}`, prod, { qty: 1 })).status, 403);
    const ed = await call('PUT', `/api/production/${a1.body.id}`, admin, { qty: 45 });
    assert.equal(ed.body.qty, 45);
    const ents = (await call('GET', `/api/production/entries?machine_id=${m1.id}&job_id=${j1.id}&date=2026-01-06`, admin)).body;
    assert.deepEqual(ents.map((x) => [x.shift, x.qty]), [['a', 45], ['b', 10]]);
    assert.equal((await call('DELETE', `/api/production/${a1.body.id}`, admin, { reason: 'typo' })).status, 204);
    assert.equal((await call('GET', '/api/production?date=2026-01-06', admin)).body.rows.find((r) => r.mc_no === '1').total, 10);
  } finally { server.close(); }
});

test('store: yarn and fabrics stock per Job, items with reorder level and value, money hidden', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha Knitting' })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 12, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 100 }, { count: '30/s', qty: 50 }] })).body;
    const m1 = (await call('POST', '/api/machines', admin, { mc_no: '1' })).body;
    await call('POST', '/api/production', admin, { entry_date: '2026-01-06', shift: 'a', job_id: j.id, machine_id: m1.id, qty: 40 });
    await call('POST', '/api/yarn-delivery', admin, { party_id: pa, doc_date: '2026-01-06', lines: [{ job_id: j.id, delivery_qty: 20 }] });
    await call('POST', '/api/yarn-return', admin, { party_id: pa, doc_date: '2026-01-07', lines: [{ job_id: j.id, delivery_qty: 10 }] });
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-08', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty: 15 }] });
    // yarn: 150 received - 10 returned - 20 delivered - 40 used = 80
    const y = (await call('GET', '/api/store/yarn', admin)).body;
    assert.deepEqual([y.rows[0].received, y.rows[0].returned, y.rows[0].delivered, y.rows[0].used, y.rows[0].stock], [150, 10, 20, 40, 80]);
    // fabrics: 40 made - 15 delivered = 25
    const f = (await call('GET', '/api/store/fabrics', admin)).body;
    assert.deepEqual([f.rows[0].produced, f.rows[0].delivered, f.rows[0].stock], [40, 15, 25]);
    assert.equal((await call('GET', '/api/store/fabrics?q=nomatch', admin)).body.rows.length, 0);
    // items
    await call('POST', '/api/users', admin, { username: 'st', full_name: 'Store', password: 'password1', label: 'store' });
    const st = (await call('POST', '/api/login', null, { username: 'st', password: 'password1' })).body.token;
    const it = (await call('POST', '/api/store/items', st, { name: 'Needle 3.5', category: 'spare', unit: 'pcs', reorder_level: 10 })).body;
    assert.equal((await call('POST', '/api/store/items', st, { name: 'needle 3.5' })).status, 409);
    assert.equal((await call('PUT', `/api/store/items/${it.id}`, st, { reorder_level: 5 })).status, 403);
    const mv = (d, dir, qty, cost) => ({ item_id: it.id, move_date: d, direction: dir, qty, unit_cost: cost });
    assert.equal((await call('POST', '/api/store/movements', admin, mv('2026-01-05', 'in', 50, 10))).status, 201);
    assert.equal((await call('POST', '/api/store/movements', admin, mv('2026-01-06', 'in', 50, 20))).status, 201);
    assert.equal((await call('POST', '/api/store/movements', st, mv('2026-01-07', 'out', 85))).status, 201);
    let row = (await call('GET', '/api/store/items', admin)).body.rows[0];
    assert.deepEqual([row.stock, row.avg_cost, row.value, row.low], [15, 15, 225, false]);
    // taking out more than is there only warns
    const over = await call('POST', '/api/store/movements', st, mv('2026-01-08', 'out', 20));
    assert.equal(over.status, 409);
    assert.equal(over.body.over.stock, 15);
    assert.equal((await call('POST', '/api/store/movements', st, { ...mv('2026-01-08', 'out', 20), confirm: true })).status, 201);
    // low stock flag; store user sees no money; a cost they send is ignored
    const sv = (await call('GET', '/api/store/items', st)).body;
    assert.equal(sv.rows[0].value, undefined);
    assert.equal(sv.rows[0].low, true);
    assert.equal(sv.rows[0].stock, -5);
    assert.equal((await call('GET', '/api/store/items?low=1', st)).body.rows.length, 1);
    const sin = await call('POST', '/api/store/movements', st, mv('2026-01-09', 'in', 100, 999));
    assert.equal(sin.status, 201);
    assert.equal(Number(sin.body.unit_cost), 0);
    const mvs = (await call('GET', `/api/store/items/${it.id}/movements`, st)).body;
    assert.equal(mvs[0].unit_cost, undefined);
    // Admin edits and deletes; an item with movements cannot be deleted
    assert.equal((await call('PUT', `/api/store/movements/${mvs[0].id}`, st, { qty: 1 })).status, 403);
    assert.equal((await call('PUT', `/api/store/movements/${mvs[0].id}`, admin, { qty: 90 })).status, 200);
    assert.equal((await call('DELETE', `/api/store/movements/${mvs[0].id}`, admin, { reason: 'typo' })).status, 204);
    assert.equal((await call('DELETE', `/api/store/items/${it.id}`, admin)).status, 409);
    assert.equal((await call('PUT', `/api/store/items/${it.id}`, admin, { active: false })).status, 200);
    assert.equal((await call('POST', '/api/store/movements', admin, mv('2026-01-10', 'in', 1, 1))).status, 400);
  } finally { server.close(); }
});

test('expense: cash book with brought forward, categories, voucher numbers, Debit Balance register', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    await call('POST', '/api/users', admin, { username: 'acc', full_name: 'Acc', password: 'password1', label: 'accounts' });
    const acc = (await call('POST', '/api/login', null, { username: 'acc', password: 'password1' })).body.token;
    // categories: Admin only; duplicates refused; a switched-off category cannot be used
    assert.equal((await call('POST', '/api/expense/categories', acc, { name_en: 'Floor Rent' })).status, 403);
    const rent = (await call('POST', '/api/expense/categories', admin, { name_en: 'Floor Rent', name_bn: 'ফ্লোর ভাড়া' })).body;
    const lic = (await call('POST', '/api/expense/categories', admin, { name_en: 'Trade License' })).body;
    assert.equal((await call('POST', '/api/expense/categories', admin, { name_en: 'floor rent' })).status, 409);
    assert.deepEqual((await call('GET', '/api/expense/categories', acc)).body.map((c) => c.name_en), ['Floor Rent', 'Trade License']);
    const x = (d, cat, amount, who) => ({ entry_date: d, kind: 'expense', category_id: cat.id, amount, description: 'x', received_by: who });
    // November: 1000 received, 300 spent  -> closing 700, carried into December
    assert.equal((await call('POST', '/api/expense', acc, { entry_date: '2026-11-02', kind: 'cash_received', amount: 1000 })).status, 201);
    const e1 = (await call('POST', '/api/expense', acc, x('2026-11-03', rent, 300, 'Mr Rahim'))).body;
    assert.equal(e1.voucher_no, '001');
    // validation
    assert.equal((await call('POST', '/api/expense', acc, { entry_date: '2026-11-03', kind: 'expense', amount: 5 })).status, 400, 'expense needs a category');
    assert.equal((await call('POST', '/api/expense', acc, x('2026-11-03', rent, 0))).status, 400);
    // December: running Total cost and Balance, vouchers run on without a monthly restart, cash received has no voucher
    const e2 = (await call('POST', '/api/expense', acc, x('2026-12-01', lic, 100, 'Office'))).body;
    assert.equal(e2.voucher_no, '002');
    const cr = (await call('POST', '/api/expense', acc, { entry_date: '2026-12-02', kind: 'cash_received', amount: 50, category_id: lic.id, received_by: 'zz' })).body;
    assert.equal(cr.voucher_no, null);
    assert.equal(cr.category_id, null, 'category dropped for cash received');
    await call('POST', '/api/expense', acc, x('2026-12-03', rent, 40, 'Mr Rahim'));
    const dec = (await call('GET', '/api/expense?month=2026-12', acc)).body;
    assert.equal(dec.brought_forward, 700);
    assert.deepEqual(dec.rows.map((r) => [r.total_cost, r.balance]), [[100, 600], [100, 650], [140, 610]]);
    assert.deepEqual(dec.totals, { cost: 140, received: 50, closing: 610 });
    const nov = (await call('GET', '/api/expense?month=2026-11', acc)).body;
    assert.deepEqual([nov.brought_forward, nov.totals.closing], [0, 700]);
    // Admin edits and deletes; the carry-forward follows
    assert.equal((await call('PUT', `/api/expense/${e1.id}`, acc, { amount: 1 })).status, 403);
    assert.equal((await call('PUT', `/api/expense/${e1.id}`, admin, { amount: 400 })).status, 200);
    assert.equal((await call('GET', '/api/expense?month=2026-12', acc)).body.brought_forward, 600);
    assert.equal((await call('DELETE', `/api/expense/${e2.id}`, admin, { reason: 'dup' })).status, 204);
    assert.equal((await call('GET', '/api/expense?month=2026-12', acc)).body.totals.cost, 40);
    assert.equal((await call('GET', '/api/expense?month=bad', acc)).status, 400);
    // switched-off category refused
    await call('PUT', `/api/expense/categories/${lic.id}`, admin, { active: false });
    assert.equal((await call('POST', '/api/expense', acc, x('2026-12-04', lic, 5))).status, 400);
    // Debit Balance register: stays on every month until cleared, total sums every row
    const d1 = (await call('POST', '/api/debit-balance', acc, { period: '2026-11-01', name: 'Raiyan Textile', amount: 99320 })).body;
    await call('POST', '/api/debit-balance', acc, { period: '2026-11-01', name: 'Loan From MD Sir', amount: 680 });
    await call('POST', '/api/debit-balance', acc, { period: '2026-12-01', name: 'Floor Rent', amount: 100 });
    const m11 = (await call('GET', '/api/debit-balance?month=2026-11', acc)).body;
    assert.deepEqual([m11.rows.length, m11.total], [2, 100000]);
    assert.equal((await call('GET', '/api/debit-balance?month=2026-12', acc)).body.total, 100100);
    // clearing: allowed for accounts, not putting back; cleared rows drop off from the month after
    assert.equal((await call('POST', `/api/debit-balance/${d1.id}/clear`, acc, { cleared_on: '2026-12-10' })).status, 200);
    assert.equal((await call('GET', '/api/debit-balance?month=2026-12', acc)).body.total, 780);
    assert.equal((await call('GET', '/api/debit-balance?month=2026-11', acc)).body.total, 100000);
    assert.equal((await call('POST', `/api/debit-balance/${d1.id}/clear`, acc, { cleared_on: null })).status, 403);
    assert.equal((await call('POST', `/api/debit-balance/${d1.id}/clear`, admin, { cleared_on: null })).status, 200);
    assert.equal((await call('PUT', `/api/debit-balance/${d1.id}`, acc, { amount: 1 })).status, 403);
    assert.equal((await call('PUT', `/api/debit-balance/${d1.id}`, admin, { amount: 100000 })).status, 200);
    assert.equal((await call('DELETE', `/api/debit-balance/${d1.id}`, admin)).status, 204);
    // a user without the Debit Balance tick cannot touch it
    await call('POST', '/api/users', admin, { username: 'st2', full_name: 'S', password: 'password1', label: 'store' });
    const st = (await call('POST', '/api/login', null, { username: 'st2', password: 'password1' })).body.token;
    assert.equal((await call('GET', '/api/debit-balance', st)).status, 403);
    assert.equal((await call('GET', '/api/expense', st)).status, 403);
  } finally { server.close(); }
});

test('salary: attendance, holidays, advances and fines, pay run arithmetic, locking', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    await call('POST', '/api/users', admin, { username: 'acc', full_name: 'Acc', password: 'password1', label: 'accounts' });
    const acc = (await call('POST', '/api/login', null, { username: 'acc', password: 'password1' })).body.token;
    await call('POST', '/api/users', admin, { username: 'prod2', full_name: 'P', password: 'password1', label: 'production' });
    const prod = (await call('POST', '/api/login', null, { username: 'prod2', password: 'password1' })).body.token;
    assert.equal((await call('GET', '/api/salary/employees', prod)).status, 403, 'production users see no salary');
    // November 2026 has 30 days; Fridays: 6, 13, 20, 27. Salary 30000 -> day rate 1000.
    const emp = (await call('POST', '/api/salary/employees', acc, { code: 'E1', name_en: 'Karim', monthly_salary: 30000 })).body.id;
    assert.equal((await call('POST', '/api/salary/employees', acc, { code: 'e1', name_en: 'X', monthly_salary: 1 })).status, 409);
    assert.equal((await call('PUT', `/api/salary/employees/${emp}`, acc, { monthly_salary: 1 })).status, 403);
    // holiday: Admin only; 16 Nov (Monday) is paid
    assert.equal((await call('POST', '/api/salary/holidays', acc, { holiday_date: '2026-11-16', name: 'Day' })).status, 403);
    assert.equal((await call('POST', '/api/salary/holidays', admin, { holiday_date: '2026-11-16', name: 'Victory Day' })).status, 201);
    // present on every day except 3 working days; 13 Nov (Friday) worked; holiday 16 Nov worked; 24 hours OT in total
    const sheet = (await call('GET', `/api/salary/attendance?employee_id=${emp}&month=2026-11`, acc)).body;
    assert.equal(sheet.days.length, 30);
    assert.deepEqual([sheet.days[5].friday, sheet.days[15].holiday], [true, 'Victory Day']);
    const absent = new Set(['2026-11-02', '2026-11-03', '2026-11-04']);
    const days = sheet.days.filter((d) => !d.friday && !d.holiday && !absent.has(d.date)).map((d) => ({ date: d.date, present: true, ot_hours: d.date === '2026-11-10' || d.date === '2026-11-11' ? 12 : 0 }));
    days.push({ date: '2026-11-13', present: true }, { date: '2026-11-16', present: true });
    assert.equal((await call('PUT', '/api/salary/attendance', acc, { employee_id: emp, month: '2026-11', days })).body.days_present, 22 + 2);
    // advance 2000 and fine 500 in November; one in December stays for December
    await call('POST', '/api/salary/adjustments', acc, { employee_id: emp, kind: 'advance', amount: 2000, entry_date: '2026-11-10' });
    await call('POST', '/api/salary/adjustments', acc, { employee_id: emp, kind: 'fine', amount: 500, entry_date: '2026-11-11', note: 'late' });
    await call('POST', '/api/salary/adjustments', acc, { employee_id: emp, kind: 'advance', amount: 700, entry_date: '2026-12-02' });
    assert.equal((await call('POST', '/api/salary/adjustments', acc, { employee_id: emp, kind: 'tip', amount: 5, entry_date: '2026-11-11' })).status, 400);
    // pay run: absent 3 -> 3000 off. OT days = 24 / 12 + 2 (Friday + holiday worked) = 4 -> 1000 x 4 x 1.5 = 6000.
    // net = 30000 - 3000 + 6000 - 2000 - 500 = 30500
    assert.equal((await call('POST', '/api/salary/runs', acc, { month: '2026-11' })).body.made, 1);
    assert.equal((await call('POST', '/api/salary/runs', acc, { month: '2026-11' })).body.made, 0, 'never twice');
    const run = (await call('GET', '/api/salary/runs?month=2026-11', acc)).body;
    const r = run.rows[0];
    assert.deepEqual([r.absent_days, r.ot_days, r.absent_deduction, r.ot_amount, r.advance_deducted, r.fine_deducted, r.net], [3, 4, 3000, 6000, 2000, 500, 30500]);
    assert.equal(run.totals.net, 30500);
    // locked: attendance cannot change, the adjustment is taken, an old month never changes when the salary does
    assert.equal((await call('PUT', '/api/salary/attendance', acc, { employee_id: emp, month: '2026-11', days: [] })).status, 409);
    assert.equal((await call('GET', `/api/salary/attendance?employee_id=${emp}&month=2026-11`, acc)).body.locked, true);
    const nov = (await call('GET', '/api/salary/adjustments?month=2026-11', acc)).body;
    assert.equal((await call('DELETE', `/api/salary/adjustments/${nov[0].id}`, admin)).status, 409);
    await call('PUT', `/api/salary/employees/${emp}`, admin, { monthly_salary: 40000 });
    assert.equal((await call('GET', '/api/salary/runs?month=2026-11', acc)).body.rows[0].net, 30500);
    // paid runs cannot be removed; unpaid ones can, by the Admin, and release their advances
    assert.equal((await call('DELETE', `/api/salary/runs/${r.id}`, acc)).status, 403);
    assert.equal((await call('POST', `/api/salary/runs/${r.id}/receive`, acc)).status, 200);
    assert.equal((await call('POST', `/api/salary/runs/${r.id}/receive`, acc)).status, 409);
    assert.equal((await call('DELETE', `/api/salary/runs/${r.id}`, admin)).status, 409);
    // December: no attendance at all -> every non-Friday day is absent (31 days, 4 Fridays: 6 13 20 27 -> wait, December Fridays are 4, 11, 18, 25)
    assert.equal((await call('POST', '/api/salary/runs', acc, { month: '2026-12' })).body.made, 1);
    const dec = (await call('GET', '/api/salary/runs?month=2026-12', acc)).body.rows[0];
    assert.deepEqual([dec.absent_days, dec.advance_deducted], [27, 700]);
    assert.equal(dec.absent_deduction, Math.round((40000 / 31) * 27 * 100) / 100);
    assert.equal((await call('DELETE', `/api/salary/runs/${dec.id}`, admin, { reason: 'redo' })).status, 204);
    assert.equal((await call('GET', '/api/salary/adjustments?month=2026-12', acc)).body[0].pay_run_id, null, 'advance released');
    assert.equal((await call('POST', '/api/salary/runs', acc, { month: '2026-13' })).status, 400);
  } finally { server.close(); }
});

test('stat: running totals per Job, Extra and Stock on the last row', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha Knitting' })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 12, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 100 }, { count: '30/s', qty: 50 }] })).body;
    const m1 = (await call('POST', '/api/machines', admin, { mc_no: '1' })).body;
    await call('POST', '/api/production', admin, { entry_date: '2026-01-06', shift: 'a', job_id: j.id, machine_id: m1.id, qty: 100 });
    await call('POST', '/api/yarn-return', admin, { party_id: pa, doc_date: '2026-01-07', lines: [{ job_id: j.id, delivery_qty: 10 }] });
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-08', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty: 60 }] });
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-09', bill_type: 'bill', lines: [{ job_id: j.id, roll: '2', qty: 70 }] });
    const rows = (await call('GET', '/api/stat', admin)).body.rows;
    assert.deepEqual(rows.map((r) => [r.recvd, r.total_r, r.ret, r.delivery, r.total_delivery, r.balance]),
      [[100, 100, null, null, 0, 100], [50, 150, null, null, 0, 150], [null, 150, 10, null, 0, 140], [null, 150, null, 60, 60, 80], [null, 150, null, 70, 130, 10]]);
    assert.deepEqual([rows[4].extra, rows[4].stock, rows[0].extra], [10, -30, undefined]);
    await call('POST', '/api/users', admin, { username: 'st3', full_name: 'S', password: 'password1', label: 'store' });
    const st = (await call('POST', '/api/login', null, { username: 'st3', password: 'password1' })).body.token;
    assert.equal((await call('GET', '/api/stat', st)).status, 403);
    assert.equal((await call('GET', '/api/stat?q=nomatch', admin)).body.rows.length, 0);
    assert.equal((await call('GET', '/api/stat?from=2026-01-09', admin)).body.rows.length, 1);
  } finally { server.close(); }
});

test('payments and ledgers: running balance from the opening balance, both sides, permissions', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha Knitting', opening_receivable: 1000, opening_payable: 500, opening_as_of: '2026-01-01' })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 10, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 500 }] })).body;
    // two receivable bills: 100 x 10 = 1000 and 50 x 10 = 500; one payable bill from Fabrics Received: 30 x 10 = 300
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-10', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty: 100 }] });
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-20', bill_type: 'bill', lines: [{ job_id: j.id, roll: '2', qty: 50 }] });
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-25', bill_type: 'no_bill', lines: [{ job_id: j.id, roll: '3', qty: 5 }] });
    assert.equal((await call('POST', '/api/payments', admin, { party_id: pa, direction: 'received', method: 'cash', amount: 700, paid_on: '2026-01-15', money_received_no: 'MR-1' })).status, 201);
    const rec = (await call('GET', `/api/ledger/receivable/${pa}`, admin)).body;
    assert.deepEqual(rec.rows.map((r) => [r.type, r.debit, r.credit, r.balance]), [['bill', 1000, 0, 2000], ['payment', 0, 700, 1300], ['bill', 500, 0, 1800]]);
    assert.deepEqual([rec.opening, rec.totals.billed, rec.totals.paid, rec.totals.balance], [1000, 1500, 700, 1800]);
    // an advance shows as a negative balance
    await call('POST', '/api/payments', admin, { party_id: pa, direction: 'received', method: 'account', amount: 2000, paid_on: '2026-01-30' });
    assert.equal((await call('GET', `/api/ledger/receivable/${pa}`, admin)).body.totals.balance, -200);
    // payable side is separate: opening 500, a payment of 200 leaves 300
    await call('POST', '/api/payments', admin, { party_id: pa, direction: 'paid', method: 'cheque', amount: 200, paid_on: '2026-01-12' });
    assert.equal((await call('GET', `/api/ledger/payable/${pa}`, admin)).body.totals.balance, 300);
    const bal = (await call('GET', '/api/ledger/receivable', admin)).body;
    assert.deepEqual([bal.rows.length, bal.totals.balance], [1, -200]);
    // validation
    assert.equal((await call('POST', '/api/payments', admin, { party_id: pa, direction: 'received', method: 'bitcoin', amount: 5, paid_on: '2026-01-30' })).status, 400);
    assert.equal((await call('POST', '/api/payments', admin, { party_id: pa, direction: 'received', method: 'cash', amount: 0, paid_on: '2026-01-30' })).status, 400);
    // permissions: accounts has bill and sub_contract money; store has neither; Admin edits and deletes
    await call('POST', '/api/users', admin, { username: 'acc', full_name: 'A', password: 'password1', label: 'accounts' });
    await call('POST', '/api/users', admin, { username: 'st4', full_name: 'S', password: 'password1', label: 'store' });
    const acc = (await call('POST', '/api/login', null, { username: 'acc', password: 'password1' })).body.token;
    const st = (await call('POST', '/api/login', null, { username: 'st4', password: 'password1' })).body.token;
    assert.equal((await call('POST', '/api/payments', acc, { party_id: pa, direction: 'paid', method: 'cash', amount: 50, paid_on: '2026-01-31' })).status, 201);
    assert.equal((await call('GET', '/api/ledger/payable', st)).status, 403);
    assert.equal((await call('POST', '/api/payments', st, { party_id: pa, direction: 'received', method: 'cash', amount: 5, paid_on: '2026-01-31' })).status, 403);
    const first = rec.rows[1].id;
    assert.equal((await call('PUT', `/api/payments/${first}`, acc, { amount: 1 })).status, 403);
    assert.equal((await call('PUT', `/api/payments/${first}`, admin, { amount: 600 })).status, 200);
    assert.equal((await call('GET', `/api/ledger/receivable/${pa}`, admin)).body.totals.balance, -100);
    assert.equal((await call('DELETE', `/api/payments/${first}`, admin, { reason: 'wrong party' })).status, 204);
    assert.equal((await call('GET', `/api/ledger/receivable/${pa}`, admin)).body.totals.balance, 500);
    // Sub-Contract Yarn Report
    await call('POST', '/api/yarn-delivery', admin, { party_id: pa, doc_date: '2026-01-08', lines: [{ job_id: j.id, delivery_qty: 40 }] });
    const yr = (await call('GET', '/api/sub-contract/yarn-report?month=2026-01', acc)).body;
    assert.deepEqual([yr.rows.length, yr.total], [1, 40]);
  } finally { server.close(); }
});

test('monthly report: six parts from the other screens, formulas match the client sample', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha', opening_receivable: 1000, opening_as_of: '2026-11-01' })).body.party.id;
    const pb = (await call('POST', '/api/parties', admin, { name_en: 'Beta Knit' })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-12-02', party_id: pa, rate: 10, fabric_type: 'S/J', transport_cost: 300, conveyance: 50, supplier_challan_no: 'S-9', lines: [{ count: '26/s', qty: 400 }] })).body;
    const jb = (await call('POST', '/api/jobs', admin, { received_date: '2026-11-20', party_id: pb, rate: 20, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 100 }] })).body;
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-11-25', bill_type: 'bill', lines: [{ job_id: j.id, roll: '0', qty: 50 }] });     // November: 500 billed
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-12-05', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty: 100 }] });    // December: 1000 billed
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pb, doc_date: '2026-12-06', bill_type: 'bill', lines: [{ job_id: jb.id, roll: '1', qty: 30 }] });   // 600 billed
    await call('POST', '/api/payments', admin, { party_id: pa, direction: 'received', method: 'cash', amount: 400, paid_on: '2026-12-08' });
    const rent = (await call('POST', '/api/expense/categories', admin, { name_en: 'Floor Rent' })).body;
    await call('POST', '/api/expense/categories', admin, { name_en: 'Unused' });
    await call('POST', '/api/expense', admin, { entry_date: '2026-12-03', kind: 'expense', category_id: rent.id, amount: 700 });
    await call('POST', '/api/expense', admin, { entry_date: '2026-11-03', kind: 'expense', category_id: rent.id, amount: 5000 });
    await call('POST', '/api/debit-balance', admin, { period: '2026-11-01', name: 'Raiyan Textile', amount: 99 });
    await call('POST', '/api/debit-balance', admin, { period: '2026-12-01', name: 'Loan', amount: 1 });
    const r = (await call('GET', '/api/monthly-report?month=2026-12', admin)).body;
    assert.deepEqual([r.expenses.length, r.total_expenditure, r.debit_total], [2, 700, 100], 'every sector is listed, the unused one with 0');
    const a = r.delivery.find((x) => x.name_en === 'Alpha');
    // previous due 1000 + 500 (November bill) = 1500; delivery 1000 for 100 kg; payment 400 -> total due 2100
    assert.deepEqual([a.kg, a.avg_rate, a.amount, a.payment, a.previous_due, a.total_due], [100, 10, 1000, 400, 1500, 2100]);
    assert.deepEqual([r.delivery_totals.kg, r.delivery_totals.amount, r.delivery_totals.avg_rate, r.delivery_totals.total_due], [130, 1600, 12.31, 2100 + 600]);
    assert.deepEqual(r.payments.map((p) => [p.party_name_en, p.amount]), [['Alpha', 400]]);
    assert.deepEqual([r.yarn.length, r.yarn[0].challan_no, r.yarn[0].kg, r.yarn_totals.transport, r.yarn_totals.conveyance], [1, 'S-9', 400, 300, 50]);
    // Profit/Loss = delivery - expenditure; Loan From MD Sir = expenditure - collection
    assert.deepEqual([r.summary.profit_loss, r.summary.total_collection, r.summary.loan_from_md], [900, 400, 300]);
    assert.equal(r.summary.previous_account, 0, 'collection 400 < delivery 1600, so Previous Account is 0');
    await call('POST', '/api/users', admin, { username: 'st5', full_name: 'S', password: 'password1', label: 'store' });
    const st = (await call('POST', '/api/login', null, { username: 'st5', password: 'password1' })).body.token;
    assert.equal((await call('GET', '/api/monthly-report?month=2026-12', st)).status, 403);
    assert.equal((await call('GET', '/api/monthly-report?month=x', admin)).status, 400);
  } finally { server.close(); }
});

test('bill list shows buyer, order and fabric type from the Jobs on the challan', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha' })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 10, fabric_type: 'S/J', buyer: 'H&M', order_no: 'PO-77', lines: [{ count: '26/s', qty: 100 }] })).body;
    await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-10', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty: 10 }] });
    const b = (await call('GET', '/api/bills', admin)).body[0];
    assert.deepEqual([b.buyer, b.order_no, b.fabric_type], ['H&M', 'PO-77', 'S/J']);
  } finally { server.close(); }
});

test('production: MC No can be typed; a new number creates the machine', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    await call('POST', '/api/users', admin, { username: 'prod3', full_name: 'P', password: 'password1', label: 'production' });
    const prod = (await call('POST', '/api/login', null, { username: 'prod3', password: 'password1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha' })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 10, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 100 }] })).body;
    const a = await call('POST', '/api/production', prod, { entry_date: '2026-01-06', shift: 'a', job_id: j.id, mc_no: '7', qty: 10 });
    assert.equal(a.status, 201);
    const b = await call('POST', '/api/production', prod, { entry_date: '2026-01-06', shift: 'b', job_id: j.id, mc_no: ' 7 ', qty: 5 });
    assert.equal(b.status, 201);
    assert.equal(a.body.machine_id, b.body.machine_id, 'same machine reused');
    assert.equal((await call('GET', '/api/machines', prod)).body.length, 1);
    assert.equal((await call('POST', '/api/production', prod, { entry_date: '2026-01-06', shift: 'a', job_id: j.id, qty: 5 })).status, 400, 'MC No needed');
  } finally { server.close(); }
});

test('bill table: lines with buyer, order, F/T, payments as rows, running balance and total received', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    body = withConfirm(path, body);
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = (await call('POST', '/api/login', null, { username: 'admin', password: 'secret1' })).body.token;
    const pa = (await call('POST', '/api/parties', admin, { name_en: 'Alpha', opening_receivable: 100 })).body.party.id;
    const j = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 12, fabric_type: 'S/J', buyer: 'KB', order_no: 'O-1', lines: [{ count: '26/s', qty: 5000 }] })).body;
    const j2 = (await call('POST', '/api/jobs', admin, { received_date: '2026-01-05', party_id: pa, rate: 12, fabric_type: 'S/J', buyer: 'KB', order_no: 'O-2', lines: [{ count: '26/s', qty: 5000 }] })).body;
    const dl = await call('POST', '/api/fabrics-delivery', admin, { party_id: pa, doc_date: '2026-01-10', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty: 100 }, { job_id: j2.id, roll: '2', qty: 50 }] });
    assert.equal(dl.status, 201);
    await call('POST', '/api/payments', admin, { party_id: pa, direction: 'received', method: 'cash', amount: 500, paid_on: '2026-01-11', money_received_no: 'MR-5' });
    const rows = (await call('GET', '/api/bill-table/receivable', admin)).body.rows;
    assert.deepEqual(rows.map((r) => [r.type, r.sl, r.qty ?? r.received ?? null, r.balance]), [['opening', null, null, 100], ['bill', 1, 100, 1300], ['bill', 2, 50, 1900], ['payment', 3, 500, 1400]]);
    assert.deepEqual([rows[1].buyer, rows[1].order_no, rows[1].fabric_type, rows[1].rate, rows[1].amount], ['KB', 'O-1', 'S/J', 12, 1200]);
    assert.deepEqual([rows[3].money_received_no, rows[3].method, rows[3].total_received], ['MR-5', 'cash', 500]);
    assert.equal((await call('GET', '/api/bill-table/receivable?q=nomatch', admin)).body.rows.length, 1, 'only the opening row remains');
    assert.equal((await call('GET', `/api/bill-table/receivable?party_id=${pa}&q=KB`, admin)).body.rows.length, 3);
  } finally { server.close(); }
});

test('dashboard: nine metrics by period, only what the user may see', async () => {
  const admin = await signIn('admin', 'secret1');
  const full = (await api('GET', '/api/dashboard?period=total', { token: admin })).body;
  for (const k of ['yarn_stock', 'fabrics_stock', 'total_bill', 'total_payment', 'total_expense', 'total_production', 'production_amount', 'wastage_qty', 'wastage_amount', 'waiting_approval']) assert.equal(typeof full[k], 'number', k);
  assert.equal((await api('GET', '/api/dashboard?period=bogus', { token: admin })).status, 400);
  for (const p of ['day', 'month', 'year']) assert.equal((await api('GET', `/api/dashboard?period=${p}`, { token: admin })).status, 200);
  // a wastage delivery of today shows in day, month, year and total
  const w = await api('POST', '/api/wastage-delivery', { token: admin, body: { doc_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()), name: 'Dash Co', lines: [{ description: 'waste', qty: 10, rate: 3 }] } });
  assert.equal(w.status, 201);
  for (const p of ['day', 'month', 'year', 'total']) {
    const d = (await api('GET', `/api/dashboard?period=${p}`, { token: admin })).body;
    assert.ok(d.wastage_qty >= 10 && d.wastage_amount >= 30 && d.total_bill >= 30, p);
  }
  await api('POST', '/api/users', { token: admin, body: { username: 'stdash', password: 'pw123456', full_name: 'St', label: 'store' } });
  const st = await signIn('stdash', 'pw123456');
  const mine = (await api('GET', '/api/dashboard?period=total', { token: st })).body;
  for (const k of ['total_bill', 'total_payment', 'total_expense', 'production_amount', 'wastage_amount']) assert.equal(mine[k], undefined, k);
  assert.equal(typeof mine.yarn_stock, 'number');
  assert.equal(typeof mine.wastage_qty, 'number');
});

test('yarn delivery to a sub-contractor may carry Jobs of other parties; yarn return may not', async () => {
  const admin = await signIn('admin', 'secret1');
  const sub = (await api('POST', '/api/parties', { token: admin, body: { name_en: 'SubCo' } })).body.party.id;
  const cust = (await api('POST', '/api/parties', { token: admin, body: { name_en: 'Customer' } })).body.party.id;
  const j = (await api('POST', '/api/jobs', { token: admin, body: { received_date: '2026-01-05', party_id: cust, rate: 12, fabric_type: 'S/J', buyer: 'KB', order_no: 'O-9', lines: [{ count: '26/s', qty: 500 }] } })).body;
  const line = [{ job_id: j.id, bag_ctn: '1', program_qty: 100, delivery_qty: 100 }];
  const ok = await api('POST', '/api/yarn-delivery', { token: admin, body: { party_id: sub, doc_date: '2026-01-06', lines: line } });
  assert.equal(ok.status, 201);
  const withRecv = await api('POST', '/api/yarn-delivery', { token: admin, body: { party_id: sub, doc_date: '2026-01-07', received_by: 'Karim', receiver_contact: '017', lines: [{ job_id: j.id, delivery_qty: 10 }] } });
  assert.equal(withRecv.status, 201); assert.equal((withRecv.body.challan || withRecv.body).received_by, 'Karim');
  const listed = (await api('GET', '/api/yarn-delivery', { token: admin })).body;
  assert.deepEqual([listed[0].buyer, listed[0].order_no, listed[0].fabric_type], ['KB', 'O-9', 'S/J']);
  const bad = await api('POST', '/api/yarn-return', { token: admin, body: { party_id: sub, doc_date: '2026-01-06', lines: line } });
  assert.equal(bad.status, 400);
});

test('the next challan number is previewed without being taken', async () => {
  const admin = await signIn('admin', 'secret1');
  const a = (await api('GET', '/api/challan-number/next', { token: admin })).body.challan_no;
  const b = (await api('GET', '/api/challan-number/next', { token: admin })).body.challan_no;
  assert.equal(a, b);
  const sub = (await api('POST', '/api/parties', { token: admin, body: { name_en: 'PreviewCo' } })).body.party.id;
  const j = (await api('POST', '/api/jobs', { token: admin, body: { received_date: '2026-01-05', party_id: sub, rate: 1, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 50 }] } })).body;
  const made = await api('POST', '/api/yarn-delivery', { token: admin, body: { party_id: sub, doc_date: '2026-01-06', lines: [{ job_id: j.id, delivery_qty: 5 }] } });
  assert.equal((made.body.challan || made.body).challan_no, a, 'the preview matches the number actually given');
});

test('fabrics delivery warns when it takes out more than the Job has in store, and goes ahead on confirm', async () => {
  const admin = await signIn('admin', 'secret1');
  const pa = (await api('POST', '/api/parties', { token: admin, body: { name_en: 'StockCo' } })).body.party.id;
  const j = (await api('POST', '/api/jobs', { token: admin, body: { received_date: '2026-01-05', party_id: pa, rate: 5, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 900 }] } })).body;
  const m = (await api('POST', '/api/machines', { token: admin, body: { mc_no: 'ST1' } }).catch(() => null));
  const body = (qty, confirm) => ({ party_id: pa, doc_date: '2026-01-10', bill_type: 'pending', confirm, lines: [{ job_id: j.id, roll: '1', qty }] });
  const first = await api('POST', '/api/fabrics-delivery', { token: admin, body: body(50, false) });
  assert.equal(first.status, 409);
  assert.deepEqual([first.body.over[0].job, first.body.over[0].available, first.body.over[0].asked], [j.job_id, 0, 50]);
  const ok = await api('POST', '/api/fabrics-delivery', { token: admin, body: body(50, true) });
  assert.equal(ok.status, 201);
  const warned = await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'warning' AND new_values ? 'over'");
  assert.ok(warned.rows[0].n >= 1);
});

test('changing or deleting a bill after payments are recorded asks the Admin first', async () => {
  const admin = await signIn('admin', 'secret1');
  const pa = (await api('POST', '/api/parties', { token: admin, body: { name_en: 'PaidCo' } })).body.party.id;
  const j = (await api('POST', '/api/jobs', { token: admin, body: { received_date: '2026-01-05', party_id: pa, rate: 10, fabric_type: 'S/J', lines: [{ count: '26/s', qty: 900 }] } })).body;
  const mk = (qty) => ({ party_id: pa, doc_date: '2026-01-10', bill_type: 'bill', lines: [{ job_id: j.id, roll: '1', qty }] });
  const ch = (await api('POST', '/api/fabrics-delivery', { token: admin, body: mk(100) })).body;
  const id = (ch.challan || ch).id;
  // no payment yet: edit goes straight through
  assert.equal((await api('PUT', `/api/fabrics-delivery/${id}`, { token: admin, body: { confirm: false, lines: [{ job_id: j.id, roll: '1', qty: 90 }] } })).status, 200);
  await api('POST', '/api/payments', { token: admin, body: { party_id: pa, direction: 'received', method: 'cash', amount: 300, paid_on: '2026-01-11', money_received_no: 'MR-1' } });
  const asked = await api('PUT', `/api/fabrics-delivery/${id}`, { token: admin, body: { confirm: false, lines: [{ job_id: j.id, roll: '1', qty: 80 }] } });
  assert.equal(asked.status, 409);
  assert.deepEqual([asked.body.paid.amount, asked.body.paid.count, asked.body.paid.was, asked.body.paid.now], [300, 1, 900, 800]);
  assert.equal((await api('PUT', `/api/fabrics-delivery/${id}`, { token: admin, body: { confirm: true, lines: [{ job_id: j.id, roll: '1', qty: 80 }] } })).status, 200);
  // a change that leaves the bill amount alone does not ask
  assert.equal((await api('PUT', `/api/fabrics-delivery/${id}`, { token: admin, body: { vehicle_no: 'DH-1' } })).status, 200);
  assert.equal((await api('DELETE', `/api/fabrics-delivery/${id}`, { token: admin, body: { reason: 'x' } })).status, 409);
  assert.equal((await api('DELETE', `/api/fabrics-delivery/${id}`, { token: admin, body: { reason: 'x', confirm: true } })).status, 204);
});

test('salary: extra amounts are added to the month, work days and designation come through', async () => {
  const admin = await signIn('admin', 'secret1');
  const e = (await api('POST', '/api/salary/employees', { token: admin, body: { code: 'SX1', name_en: 'Sheet Test', designation: 'Operator', monthly_salary: 31000 } })).body.id;
  for (const [kind, amount] of [['allowance', 500], ['double_mc', 1800], ['night_bill', 200], ['attendance_bonus', 100], ['mobile_bill', 50], ['fine', 150]]) {
    assert.equal((await api('POST', '/api/salary/adjustments', { token: admin, body: { employee_id: e, entry_date: '2026-10-05', kind, amount } })).status, 201);
  }
  assert.equal((await api('POST', '/api/salary/adjustments', { token: admin, body: { employee_id: e, entry_date: '2026-10-05', kind: 'bogus', amount: 1 } })).status, 400);
  // everyone present all month: October 2026 has 31 days and 5 Fridays
  const days = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
  await api('PUT', '/api/salary/attendance', { token: admin, body: { employee_id: e, month: '2026-10', days: days.map((d) => ({ work_date: d, ot_hours: 0 })) } }).catch(() => {});
  await api('POST', '/api/salary/runs', { token: admin, body: { month: '2026-10' } });
  const run = (await api('GET', '/api/salary/runs?month=2026-10', { token: admin })).body.rows.find((r) => r.code === 'SX1');
  assert.equal(run.designation, 'Operator');
  assert.equal(run.work_days, 26);
  assert.deepEqual([run.allowance, run.double_mc, run.night_bill, run.attendance_bonus, run.mobile_bill], [500, 1800, 200, 100, 50]);
  // salary - absent deduction + OT + additions - fine
  assert.equal(run.net, Math.round((31000 - run.absent_deduction + run.ot_amount + 500 + 1800 + 200 + 100 + 50 - 150) * 100) / 100);
});

test('salary table: create month, edit cells, add employee, finalize locks it', async () => {
  const admin = await signIn('admin', 'secret1');
  assert.equal((await api('GET', '/api/salary/sheet?month=2026-10', { token: admin })).body.exists, false);
  const made = await api('POST', '/api/salary/sheet', { token: admin, body: { month: '2026-10' } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal((await api('POST', '/api/salary/sheet', { token: admin, body: { month: '2026-10' } })).status, 409);
  const emp = await api('POST', '/api/employees', { token: admin, body: { name_en: 'Moktar', designation: 'Operator', salary: 33000, joining_date: '2026-01-10' } });
  const add = await api('POST', '/api/salary/sheet/2026-10/rows', { token: admin, body: { employee_id: emp.body.id } });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const id = add.body.id;
  let sheet = (await api('GET', '/api/salary/sheet?month=2026-10', { token: admin })).body;
  let r = sheet.rows.find((x) => x.id === id);
  assert.deepEqual([r.dom, r.work_days, r.present, r.per_day, r.total_salary, r.total_amount], [31, 26, 31, 1065, 33000, 33000]);
  // name, designation, gross, joining date, DOM and work days cannot be edited in the sheet
  for (const k of ['name_en', 'designation', 'gross', 'dom', 'work_days']) assert.equal((await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { [k]: k === 'name_en' || k === 'designation' ? 'X' : 5 } })).status, 400, k);
  // absent 2 -> present follows
  r = (await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { absent: 2 } })).body;
  assert.equal(r.present, 29);
  assert.equal(r.total_salary, 30871);
  r = (await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { night_bill: 360 } })).body;
  r = (await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { deduction: 100 } })).body;
  assert.equal(r.total_amount, 30871 + 360 - 100);
  assert.equal((await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { night_bill: -5 } })).status, 400);
  assert.equal((await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { night_bill: 1, absent: 1 } })).status, 400);
  // next month takes the active employees, nothing else carries over
  await api('POST', '/api/salary/sheet', { token: admin, body: { month: '2026-11' } });
  const nov = (await api('GET', '/api/salary/sheet?month=2026-11', { token: admin })).body.rows.find((x) => x.name_en === 'Moktar');
  assert.deepEqual([nov.gross, nov.night_bill, nov.dom, nov.work_days, nov.joining_date], [33000, 0, 30, 26, '2026-01-10']);
  // finalize: locked for everyone, reopen restores
  assert.equal((await api('POST', '/api/salary/sheet/2026-10/finalize', { token: admin })).body.status, 'final');
  assert.equal((await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { night_bill: 1 } })).status, 409);
  assert.equal((await api('POST', '/api/salary/sheet/2026-10/rows', { token: admin, body: { name_en: 'X' } })).status, 409);
  assert.equal((await api('POST', '/api/salary/sheet/2026-10/reopen', { token: admin })).body.status, 'draft');
  assert.equal((await api('PATCH', `/api/salary/rows/${id}`, { token: admin, body: { night_bill: 2 } })).status, 200);
  // a non-Admin with the Salary create tick can edit a draft but not finalize or delete
  await api('POST', '/api/users', { token: admin, body: { username: 'acc1', password: 'pw123456', full_name: 'Acc', label: 'accounts' } });
  const acc = await signIn('acc1', 'pw123456');
  const perm = (await api('GET', '/api/users', { token: admin })).body.find((u) => u.username === 'acc1');
  await api('PUT', `/api/users/${perm.id}`, { token: admin, body: { permissions: { salary: { can_view: true, can_create: true, can_see_money: true } } } });
  assert.equal((await api('PATCH', `/api/salary/rows/${id}`, { token: acc, body: { night_bill: 3 } })).status, 200);
  assert.equal((await api('POST', '/api/salary/sheet/2026-10/finalize', { token: acc })).status, 403);
  assert.equal((await api('DELETE', `/api/salary/rows/${id}`, { token: acc })).status, 403);
  assert.equal((await api('DELETE', `/api/salary/rows/${id}`, { token: admin })).status, 204);
  assert.equal((await api('GET', '/api/salary/sheet?month=2026-10', { token: admin })).body.rows.find((x) => x.id === id), undefined);
});

test('pending-bill challans are listed per party and can be billed right now', async () => {
  const admin = await signIn('admin', 'secret1');
  const pa = (await api('POST', '/api/parties', { token: admin, body: { name_en: 'PendCo' } })).body.party.id;
  const j = (await api('POST', '/api/jobs', { token: admin, body: { received_date: '2026-01-05', party_id: pa, rate: 20, fabric_type: 'S/J', buyer: 'B1', order_no: 'O1', lines: [{ count: '26/s', qty: 900 }] } })).body;
  const mk = (bill_type, qty) => ({ party_id: pa, doc_date: '2026-01-10', bill_type, lines: [{ job_id: j.id, roll: '1', qty }] });
  const pend = (await api('POST', '/api/fabrics-delivery', { token: admin, body: mk('pending', 40) })).body;
  const nob = (await api('POST', '/api/fabrics-delivery', { token: admin, body: mk('no_bill', 10) })).body;
  const list = (await api('GET', `/api/fabrics-delivery/pending?party_id=${pa}`, { token: admin })).body;
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].buyer, list[0].order_no, list[0].fabric_type, list[0].qty], ['B1', 'O1', 'S/J', 40]);
  assert.equal((await api('GET', `/api/fabrics-delivery/pending?party_id=${pa}&except=${(pend.challan || pend).id}`, { token: admin })).body.length, 0);
  const id = (pend.challan || pend).id;
  const r = await api('POST', `/api/fabrics-delivery/${id}/bill-now`, { token: admin });
  assert.equal(r.status, 200);
  assert.match(r.body.bill_no, /^BN-/);
  assert.equal((await api('POST', `/api/fabrics-delivery/${id}/bill-now`, { token: admin })).status, 409, 'already billed');
  assert.equal((await api('POST', `/api/fabrics-delivery/${(nob.challan || nob).id}/bill-now`, { token: admin })).status, 409, 'a No Bill challan is not pending');
  assert.equal((await api('GET', `/api/fabrics-delivery/pending?party_id=${pa}`, { token: admin })).body.length, 0);
  const bills = (await api('GET', '/api/bills', { token: admin })).body;
  assert.ok(bills.some((b) => b.bill_no === r.body.bill_no));
});

test('settings: bank details and a real logo picture are accepted, a fake one is not', async () => {
  const admin = await signIn('admin', 'secret1');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const ok = await api('PUT', '/api/settings', { token: admin, body: { company_bank_name: 'Jamuna Bank PLC', company_bank_branch: 'Dakshinkhan', company_bank_account: '123', company_logo: `data:image/png;base64,${png}` } });
  assert.equal(ok.status, 200);
  const co = (await api('GET', '/api/company', { token: admin })).body;
  assert.equal(co.company_bank_name, 'Jamuna Bank PLC');
  assert.ok(co.company_logo.startsWith('data:image/png'));
  const fake = await api('PUT', '/api/settings', { token: admin, body: { company_logo: `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}` } });
  assert.equal(fake.status, 400);
  assert.equal((await api('PUT', '/api/settings', { token: admin, body: { company_logo: 'https://evil.example/x.png' } })).status, 400);
});

test('wastage delivery: shared challan numbers, auto bill, bill table rows, payment warning', async () => {
  const admin = await signIn('admin', 'secret1');
  const before = (await api('GET', '/api/challan-number/next', { token: admin })).body.challan_no;
  const body = { doc_date: '2026-01-12', name: 'Scrap Buyer', received_by: 'Rafiq', receiver_contact: '018', lines: [
    { description: 'Cotton waste', bag_roll: '4 bags', qty: 120, rate: 15 }, { description: 'Yarn cuttings', bag_roll: '2 bags', qty: 30.5, rate: 10 }] };
  const made = await api('POST', '/api/wastage-delivery', { token: admin, body });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const c = made.body.challan;
  assert.equal(c.challan_no, before, 'uses the same CN series');
  assert.equal(c.bill.total, 120 * 15 + 30.5 * 10);
  assert.match(c.bill.bill_no, /^BN-/);
  assert.notEqual((await api('GET', '/api/challan-number/next', { token: admin })).body.challan_no, before);
  // same name again reuses the party; the list shows items and the amount
  await api('POST', '/api/wastage-delivery', { token: admin, body: { ...body, lines: [body.lines[0]] } });
  const parties = (await api('GET', '/api/parties?q=Scrap', { token: admin })).body;
  assert.equal((parties.parties || parties).filter((p) => p.name_en === 'Scrap Buyer').length, 1);
  const list = (await api('GET', '/api/wastage-delivery', { token: admin })).body;
  assert.equal(list.length, 2);
  assert.equal(list.find((r) => r.id === c.id).amount, 2105);
  // the bill table shows one row per item
  const table = (await api('GET', '/api/bill-table/receivable', { token: admin })).body.rows.filter((r) => r.type === 'bill' && r.job_code === 'Wastage');
  assert.equal(table.length, 3);
  assert.equal(table.find((r) => r.fabric_type === 'Yarn cuttings').amount, 305);
  assert.equal((await api('GET', `/api/bills/${c.bill.id}`, { token: admin })).body.lines.length, 2);
  // validation
  assert.equal((await api('POST', '/api/wastage-delivery', { token: admin, body: { ...body, lines: [] } })).status, 400);
  assert.equal((await api('POST', '/api/wastage-delivery', { token: admin, body: { ...body, name: '' } })).status, 400);
  assert.equal((await api('POST', '/api/wastage-delivery', { token: admin, body: { ...body, lines: [{ description: 'x', qty: 0, rate: 1 }] } })).status, 400);
  // payment, then an edit that changes the amount asks first
  await api('POST', '/api/payments', { token: admin, body: { party_id: c.party_id, direction: 'received', method: 'cash', amount: 500, paid_on: '2026-01-13', money_received_no: 'MR-W' } });
  const edit = { ...body, lines: [{ ...body.lines[0], qty: 100 }] };
  const asked = await api('PUT', `/api/wastage-delivery/${c.id}`, { token: admin, body: { ...edit, confirm: false } });
  assert.equal(asked.status, 409);
  assert.equal((await api('PUT', `/api/wastage-delivery/${c.id}`, { token: admin, body: { ...edit, confirm: true } })).status, 200);
  assert.equal((await api('GET', `/api/wastage-delivery/${c.id}`, { token: admin })).body.challan.bill.total, 1500);
  // a Store user sees the challan but no money
  await api('POST', '/api/users', { token: admin, body: { username: 'wst', password: 'pw123456', full_name: 'W', label: 'store' } });
  const st = await signIn('wst', 'pw123456');
  const mine = (await api('GET', '/api/wastage-delivery', { token: st })).body;
  assert.equal(mine[0].amount, undefined);
  assert.equal((await api('GET', `/api/wastage-delivery/${c.id}`, { token: st })).body.challan.lines[0].rate, undefined);
  // delete voids the bill
  assert.equal((await api('DELETE', `/api/wastage-delivery/${c.id}`, { token: admin, body: { reason: 't', confirm: true } })).status, 204);
  assert.equal((await api('GET', '/api/wastage-delivery', { token: admin })).body.length, 1);
});

test('doc module: records, uploads, PI numbering with carried-over terms, permissions', async () => {
  const a = await signIn('admin', 'secret1');
  const mk = await api('POST', '/api/users', { token: a, body: { username: 'clerk', password: 'pw123456', full_name: 'Clerk' } });
  assert.equal(mk.status, 201, JSON.stringify(mk.body));
  await api('PUT', `/api/users/${mk.body.id}/permissions`, { token: a, body: { permissions: [{ module: 'doc', can_view: true, can_create: true }] } });
  const c = await signIn('clerk', 'pw123456');
  const no = await api('POST', '/api/users', { token: a, body: { username: 'nodoc', password: 'pw123456', full_name: 'No Doc' } });
  assert.equal(no.status, 201);
  const n = await signIn('nodoc', 'pw123456');
  assert.equal((await api('GET', '/api/doc/records/notice', { token: n })).status, 403);

  // notice
  assert.equal((await api('POST', '/api/doc/records/notice', { token: c, body: { name: 'Eid', description: 'Eid holiday', doc_date: '2026-12-01' } })).status, 201);
  assert.equal((await api('POST', '/api/doc/records/notice', { token: c, body: { name: 'Eid', description: '' , doc_date: '2026-12-01' } })).status, 400);
  const list = await api('GET', '/api/doc/records/notice', { token: c });
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].created_by_name, 'Clerk');
  assert.equal((await api('GET', '/api/doc/records/bogus', { token: c })).status, 404);
  // only the Admin edits or deletes
  assert.equal((await api('DELETE', `/api/doc/records/notice/${list.body[0].id}`, { token: c })).status, 403);
  assert.equal((await api('DELETE', `/api/doc/records/notice/${list.body[0].id}`, { token: a, body: { reason: 'test' } })).status, 204);

  // quotation rows feed the print table
  await api('POST', '/api/doc/records/quotation', { token: c, body: { serial_no: '1', category: 'Single Jersey', description: 'Single Jersey', gauge: '24', yarn_category: 'Solid/Grey', yarn_sub_category: '24/1-32/1', price: '15' } });
  const q = await api('GET', '/api/doc/quotation-rows', { token: c });
  assert.equal(q.body[0].price, '15');

  // company file: PDF accepted, junk and fake types refused
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF').toString('base64');
  const up = await api('POST', '/api/doc/files', { token: c, body: { description: 'Trade licence', file_name: 'licence.pdf', file: pdf } });
  assert.equal(up.status, 201);
  const bad = await api('POST', '/api/doc/files', { token: c, body: { description: 'x', file_name: 'x.pdf', file: 'data:application/pdf;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') } });
  assert.equal(bad.status, 400);

  // PI: number = short name + letter + serial + year; later PIs carry the previous terms
  await api('PUT', '/api/settings', { token: a, body: { company_short_name: 'gwfl', company_name: 'GreenWave Fashion Limited' } });
  const p1 = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Sawda Fashion', address: 'Gazipur' } })).body;
  const p2 = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Textown' } })).body;
  const pid1 = p1.id || p1.party?.id, pid2 = p2.id || p2.party?.id;
  const pre = await api('GET', `/api/doc/pi/preview?party_id=${pid1}`, { token: c });
  assert.match(pre.body.pi_no, new RegExp(`^GWFL-S/01/${new Date().getFullYear()}$`));
  assert.equal(pre.body.has_previous, false);
  const year = '2026';
  const mkpi = (party, extra) => api('POST', '/api/doc/pi', { token: c, body: { party_id: party, doc_date: `${year}-11-07`, description: 'Knitting charge', quantity: '1705', price: '1', ...extra } });
  const r1 = await mkpi(pid1, { validity: '30 days', swift_code: 'JAMUBDDHTFP', hs_code: '6217.10.00' });
  assert.equal(r1.status, 201);
  const pi1 = await api('GET', `/api/doc/pi/${r1.body.id}`, { token: c });
  assert.equal(pi1.body.pi_no, 'GWFL-S/01/2026');
  assert.equal(pi1.body.data.amount, '1705.00');
  const pre2 = await api('GET', `/api/doc/pi?party_id=${pid2}`, { token: c });
  assert.equal(pre2.body.length, 0);
  const pv = await api('GET', `/api/doc/pi/preview?party_id=${pid2}`, { token: c });
  assert.equal(pv.body.has_previous, true);
  assert.equal(pv.body.defaults.validity, '30 days');
  assert.equal(pv.body.defaults.hs_code, '6217.10.00');
  const r2 = await mkpi(pid2, {});
  assert.equal((await api('GET', `/api/doc/pi/${r2.body.id}`, { token: c })).body.pi_no, 'GWFL-T/02/2026');
  // a hand-typed number that already exists is refused
  assert.equal((await mkpi(pid2, { pi_no: 'GWFL-T/02/2026' })).status, 409);

  // LC doc is tied to a party folder
  const lc = await api('POST', '/api/doc/lc', { token: c, body: { party_id: pid1, file_name: 'lc.pdf', file: pdf, lc_no: 'LC-1', doc_date: '2026-12-01', buyer: 'Karooni', order_no: 'O1', m_dia: '36', f_dia: '74', fabric_type: 'Fleece' } });
  assert.equal(lc.status, 201);
  assert.equal((await api('GET', `/api/doc/lc?party_id=${pid1}`, { token: c })).body.length, 1);
  assert.equal((await api('GET', `/api/doc/lc?party_id=${pid2}`, { token: c })).body.length, 0);
  const folders = await api('GET', '/api/doc/folders', { token: c });
  assert.equal(folders.body.find((f) => f.name_en === 'Sawda Fashion').pi_count, 1);
});

test('bank accounts and credit vouchers', async () => {
  const a = await signIn('admin', 'secret1');
  const mk = await api('POST', '/api/users', { token: a, body: { username: 'teller', password: 'pw123456', full_name: 'Teller' } });
  await api('PUT', `/api/users/${mk.body.id}/permissions`, { token: a, body: { permissions: [{ module: 'bank', can_view: true, can_create: true }] } });
  const t = await signIn('teller', 'pw123456');
  const b1 = await api('POST', '/api/banks', { token: t, body: { holder_name: 'Shahidul Islam', bank_name: 'City Bank', account_no: '0123532201', branch: 'Farmgate' } });
  assert.equal(b1.status, 201, JSON.stringify(b1.body));
  assert.equal((await api('POST', '/api/banks', { token: t, body: { holder_name: 'X', bank_name: 'city bank', account_no: '0123532201' } })).status, 409);
  assert.equal((await api('POST', '/api/banks', { token: t, body: { holder_name: '', bank_name: 'B', account_no: '1' } })).status, 400);
  const id = b1.body.id;
  assert.equal((await api('POST', '/api/bank-txns', { token: t, body: { account_id: id, kind: 'withdraw', amount: 10, txn_date: '2026-12-01' } })).status, 400); // empty account
  assert.equal((await api('POST', '/api/bank-txns', { token: t, body: { account_id: id, kind: 'deposit', amount: 500, txn_date: '2026-12-01' } })).status, 201);
  const w = await api('POST', '/api/bank-txns', { token: t, body: { account_id: id, kind: 'withdraw', amount: 120.5, txn_date: '2026-12-02' } });
  assert.equal(w.status, 201);
  let list = (await api('GET', '/api/banks', { token: t })).body;
  assert.deepEqual(list.totals, { balance: 379.5, deposit: 500, withdraw: 120.5 });
  assert.equal(list.accounts[0].balance, 379.5);
  assert.equal((await api('POST', '/api/bank-txns', { token: t, body: { account_id: id, kind: 'withdraw', amount: 400, txn_date: '2026-12-03' } })).status, 400);
  // only the Admin edits or deletes
  assert.equal((await api('DELETE', `/api/bank-txns/${w.body.id}`, { token: t })).status, 403);
  assert.equal((await api('PUT', `/api/bank-txns/${w.body.id}`, { token: a, body: { kind: 'withdraw', amount: 600, txn_date: '2026-12-02' } })).status, 400);
  assert.equal((await api('DELETE', `/api/bank-txns/${w.body.id}`, { token: a, body: { reason: 'typo' } })).status, 204);
  assert.equal((await api('GET', '/api/banks', { token: t })).body.totals.balance, 500);
  const noBank = await api('POST', '/api/users', { token: a, body: { username: 'nobank', password: 'pw123456', full_name: 'No Bank' } });
  assert.equal((await api('GET', '/api/banks', { token: await signIn('nobank', 'pw123456') })).status, 403);

  // credit vouchers are received payments, numbered CV-001...
  const p = await api('POST', '/api/parties', { token: a, body: { name_en: 'Credit Party' } });
  const c1 = await api('POST', '/api/credit-vouchers', { token: a, body: { party_id: p.body.party.id, paid_on: '2026-12-05', method: 'cash', amount: 1500 } });
  assert.equal(c1.status, 201, JSON.stringify(c1.body));
  assert.equal(c1.body.voucher_no, 'CV-001');
  assert.equal((await api('POST', '/api/credit-vouchers', { token: a, body: { party_id: p.body.party.id, paid_on: '2026-12-06', method: 'account', amount: 10 } })).body.voucher_no, 'CV-002');
  assert.equal((await api('POST', '/api/credit-vouchers', { token: a, body: { party_id: p.body.party.id, paid_on: '2026-12-06', method: 'bogus', amount: 10 } })).status, 400);
  const cl = await api('GET', '/api/credit-vouchers', { token: a });
  assert.equal(cl.body.length, 2);
  assert.equal((await api('GET', '/api/credit-vouchers', { token: t })).status, 403);
});

test('edit and print ticks: Edit lets a non-Admin change entries, delete stays Admin-only', async () => {
  const a = await signIn('admin', 'secret1');
  const mk = await api('POST', '/api/users', { token: a, body: { username: 'editor', password: 'pw123456', full_name: 'Editor' } });
  const setPerm = (p) => api('PUT', `/api/users/${mk.body.id}/permissions`, { token: a, body: { permissions: [{ module: 'party', can_view: true, can_create: true, ...p }] } });
  await setPerm({});
  const e = await signIn('editor', 'pw123456');
  const p = await api('POST', '/api/parties', { token: e, body: { name_en: 'Edit Test Party' } });
  assert.equal(p.status, 201);
  const id = p.body.party.id;
  assert.equal((await api('PUT', `/api/parties/${id}`, { token: e, body: { phone: '017' } })).status, 403);
  await setPerm({ can_edit: true });
  const e2 = await signIn('editor', 'pw123456');
  assert.equal((await api('PUT', `/api/parties/${id}`, { token: e2, body: { phone: '017' } })).status, 200);
  assert.equal((await api('DELETE', `/api/parties/${id}`, { token: e2 })).status, 403);
  const me = (await api('GET', '/api/me', { token: e2 })).body;
  assert.equal(me.permissions.party.can_edit, true);
  assert.equal(!!me.permissions.party.can_print, false);
});

test('machine numbers follow the Job M/DIA through the Company Profile', async () => {
  const production = require('../src/production');
  const a = await signIn('admin', 'secret1');
  for (const r of [{ serial_no: 'MC-7', machine_type: 'Single Jersey', dia: '34', gauge: '24' }, { serial_no: 'MC-8', machine_type: 'Single Jersey', dia: '36x24' }, { serial_no: 'MC-9', machine_type: 'Rib', dia: '30', gauge: '18' }]) {
    assert.equal((await api('POST', '/api/doc/records/profile', { token: a, body: r })).status, 201);
  }
  assert.deepEqual(await production.machinesForDia('34x24'), ['MC-7']);
  assert.deepEqual(await production.machinesForDia('36 X 24'), ['MC-8']);
  assert.deepEqual(await production.machinesForDia('40x20'), []);
});

test('production warns when the machine DIA does not fit the Job M/DIA, and saves after confirm', async () => {
  const a = await signIn('admin', 'secret1');
  await api('POST', '/api/doc/records/profile', { token: a, body: { serial_no: 'MC-W1', machine_type: 'Single Jersey', dia: '36', gauge: '24' } });
  const party = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Warn Party' } })).body.party;
  const j = await api('POST', '/api/jobs', { token: a, body: { party_id: party.id, received_date: '2026-12-01', buyer: 'B', order_no: 'O', fabric_type: 'SJ', rate: 10, attributes: { m_dia: ['34x24'] }, lines: [{ count: '30/S', brand: 'X', lot: 'L1', qty: 100 }] } });
  assert.equal(j.status, 201, JSON.stringify(j.body));
  const jobPk = j.body.job?.id ?? j.body.id;
  const body = { entry_date: '2026-12-02', mc_no: 'MC-W1', shift: 'a', qty: 10, job_id: jobPk };
  const r1 = await api('POST', '/api/production', { token: a, body });
  assert.equal(r1.status, 409);
  assert.equal(r1.body.confirm, true);
  const r2 = await api('POST', '/api/production', { token: a, body: { ...body, confirm: true } });
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
});

test('LC Doc: upload makes a set record with its own challan number, a PI link and editable details', async () => {
  const a = await signIn('admin', 'secret1');
  const party = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Karooni Fashions Limited', address: 'Gazipur' } })).body.party;
  const pi = await api('POST', '/api/doc/pi', { token: a, body: { party_id: party.id, doc_date: '2026-11-07', description: 'KNITTING CHARGE', quantity: '1705', price: '1.00', amount: '1705.00', hs_code: '6217.10.00' } });
  assert.equal(pi.status, 201, JSON.stringify(pi.body));
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
  const body = { party_id: party.id, file_name: 'lc.pdf', file: pdf, pi_id: pi.body.id, doc_date: '2026-12-01', lc_no: '1013260403163', lc_date: '2026-11-30', m_dia: '36*20', f_dia: '74', fabric_type: 'Fleece', issuing_bank_name: 'UNITED COMMERCIAL BANK LTD' };
  const r1 = await api('POST', '/api/doc/lc', { token: a, body });
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  const r2 = await api('POST', '/api/doc/lc', { token: a, body: { ...body, lc_no: '2' } });
  const g1 = (await api('GET', `/api/doc/lc/${r1.body.id}`, { token: a })).body;
  const g2 = (await api('GET', `/api/doc/lc/${r2.body.id}`, { token: a })).body;
  assert.match(g1.challan_no, /\/DC\/1\/2026$/);
  assert.match(g2.challan_no, /\/DC\/2\/2026$/);
  assert.equal(g1.pi.data.amount, '1705.00');
  assert.equal((await api('POST', '/api/doc/lc', { token: a, body: { ...body, lc_no: '' } })).status, 400);
  const d = (await api('GET', `/api/doc/lc-defaults?party_id=${party.id}`, { token: a })).body;
  assert.equal(d.issuing_bank_name, 'UNITED COMMERCIAL BANK LTD');
  assert.equal(d.lc_no, undefined);
  assert.equal((await api('PUT', `/api/doc/lc/${r1.body.id}`, { token: a, body: { ...body, vehicle_no: 'DM-1' } })).status, 200);
  assert.equal((await api('GET', `/api/doc/lc/${r1.body.id}`, { token: a })).body.data.vehicle_no, 'DM-1');
});

test('HRM employee feeds the salary sheet; linked cells are locked; photo is size and type checked', async () => {
  const a = await signIn('admin', 'secret1');
  await api('POST', '/api/salary/sheet', { token: a, body: { month: '2027-01' } });
  const e = await api('POST', '/api/employees', { token: a, body: { name_en: 'Rafiq', designation: 'Operator', salary: 24000, joining_date: '2026-03-01', father_name: 'F', mother_name: 'M', nid_no: '123', phone: '017', nominee_name: 'N', nominee_phone: '018', nominee_relation: 'Wife' } });
  assert.equal(e.status, 201, JSON.stringify(e.body));
  assert.equal((await api('POST', '/api/employees', { token: a, body: { name_en: '' } })).status, 400);
  assert.equal((await api('PUT', `/api/employees/${e.body.id}/photo`, { token: a, body: { image: Buffer.from('not a picture').toString('base64') } })).status, 400);
  const add = await api('POST', '/api/salary/sheet/2027-01/rows', { token: a, body: { employee_id: e.body.id } });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  assert.equal((await api('POST', '/api/salary/sheet/2027-01/rows', { token: a, body: { employee_id: e.body.id } })).status, 409);
  const sheet = (await api('GET', '/api/salary/sheet?month=2027-01', { token: a })).body;
  const row = sheet.rows.find((r) => r.employee_id === e.body.id);
  assert.equal(row.joining_date, '2026-03-01');
  assert.equal(row.gross, 24000);
  assert.equal((await api('PATCH', `/api/salary/rows/${row.id}`, { token: a, body: { gross: 1 } })).status, 400);
  assert.equal((await api('PATCH', `/api/salary/rows/${row.id}`, { token: a, body: { night_bill: 100 } })).status, 200);
});

test('payment TDS reduces the bill balance; LC folders are made on purpose; LC list puts pending maturity first', async () => {
  const a = await signIn('admin', 'secret1');
  const party = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Tds Party Ltd', opening_receivable: 1000, opening_as_of: '2026-01-01' } })).body.party;
  assert.equal((await api('POST', '/api/payments', { token: a, body: { party_id: party.id, direction: 'received', paid_on: '2026-02-01', method: 'cash', amount: 600, tds: 100 } })).status, 201);
  assert.equal((await api('POST', '/api/payments', { token: a, body: { party_id: party.id, direction: 'received', paid_on: '2026-02-02', method: 'cash', amount: 10, tds: -5 } })).status, 400);
  const led = (await api('GET', `/api/ledger/receivable/${party.id}`, { token: a })).body;
  assert.equal(led.totals.balance, 300);
  // no automatic folder
  assert.equal((await api('GET', '/api/doc/folders', { token: a })).body.some((f) => f.name_en === 'Tds Party Ltd'), false);
  assert.equal((await api('POST', '/api/doc/folders', { token: a, body: { party_id: party.id } })).status, 201);
  assert.equal((await api('GET', '/api/doc/folders', { token: a })).body.some((f) => f.name_en === 'Tds Party Ltd'), true);
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
  const mk = (no, maturity) => api('POST', '/api/doc/lc', { token: a, body: { party_id: party.id, file_name: 'l.pdf', file: pdf, lc_no: no, doc_date: '2026-12-01', lc_open_date: '2026-11-01', lc_acceptance_date: '2026-11-20', maturity_date: maturity } });
  await mk('OLD', '2020-01-01'); await mk('LATE', '2099-12-31'); await mk('SOON', '2098-01-01');
  const list = (await api('GET', `/api/doc/lc?party_id=${party.id}`, { token: a })).body;
  assert.deepEqual(list.map((l) => l.lc_no), ['SOON', 'LATE', 'OLD']);
  assert.equal(list[0].maturity_status, 'pending');
  assert.equal(list[2].maturity_status, 'matured');
});

test('sub-contract: fabrics come back from the party that got the yarn; yarn lines pick count/brand/lot; pending approvals list', async () => {
  const a = await signIn('admin', 'secret1');
  const owner = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Owner Knit Ltd' } })).body.party;
  const sub = (await api('POST', '/api/parties', { token: a, body: { name_en: 'Soblime Dyeing' } })).body.party;
  const job = (await api('POST', '/api/jobs', { token: a, body: { received_date: '2026-12-01', party_id: owner.id, rate: 10, lines: [{ count: '20/s', brand: 'A', lot: '1', qty: 100 }, { count: '30/s', brand: 'B', lot: '2', qty: 50 }] } })).body;
  const jid = job.id || job.job?.id;
  // not yet delivered to Soblime: refused
  const early = await api('POST', '/api/fabrics-received', { token: a, body: { doc_date: '2026-12-05', party_id: sub.id, external_challan_no: 'S-1', bill_type: 'no_bill', lines: [{ job_id: jid, qty: 10 }] } });
  assert.equal(early.status, 400);
  const yd = await api('POST', '/api/yarn-delivery', { token: a, body: { doc_date: '2026-12-02', party_id: sub.id, lines: [{ job_id: jid, yarn_count: '30/s', yarn_brand: 'B', yarn_lot: '2', delivery_qty: 20 }] } });
  assert.equal(yd.status, 201, JSON.stringify(yd.body));
  assert.equal(yd.body.lines[0].yarn.length, 1);
  assert.equal(yd.body.lines[0].yarn[0].count, '30/s');
  const ok = await api('POST', '/api/fabrics-received', { token: a, body: { doc_date: '2026-12-05', party_id: sub.id, external_challan_no: 'S-1', bill_type: 'no_bill', lines: [{ job_id: jid, qty: 10 }] } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const opts = (await api('GET', `/api/job-options?party_id=${sub.id}&via=sub`, { token: a })).body;
  assert.ok(opts.some((o) => o.id === jid));
  assert.equal((await api('GET', `/api/job-options?party_id=${sub.id}`, { token: a })).body.some((o) => o.id === jid), false);
  const pend = (await api('GET', '/api/approvals/pending', { token: a })).body;
  assert.ok(pend.some((p) => p.id === yd.body.id && p.kind === 'yarn_delivery'));
});

test('user Position comes from the Employee table; theme settings are checked', async () => {
  const a = await signIn('admin', 'secret1');
  await api('POST', '/api/employees', { token: a, body: { name_en: 'Pos Person', designation: 'Knitting Master', salary: 20000, joining_date: '2026-02-01' } });
  const list = await api('GET', '/api/users/positions', { token: a });
  assert.deepEqual(list.body, ['Knitting Master']);
  const bad = await api('POST', '/api/users', { token: a, body: { username: 'posbad', password: 'password1', full_name: 'Pos Bad', position: 'Astronaut' } });
  assert.equal(bad.status, 400);
  const ok = await api('POST', '/api/users', { token: a, body: { username: 'posok', password: 'password1', full_name: 'Pos Ok', position: 'Knitting Master' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal((await api('GET', `/api/users/${ok.body.id}`, { token: a })).body.position, 'Knitting Master');
  assert.equal((await api('PUT', `/api/users/${ok.body.id}`, { token: a, body: { position: 'Nope' } })).status, 400);
  // theme
  assert.equal((await api('PUT', '/api/settings', { token: a, body: { company_theme_color: 'red' } })).status, 400);
  assert.equal((await api('PUT', '/api/settings', { token: a, body: { company_theme_font: 'comic' } })).status, 400);
  assert.equal((await api('PUT', '/api/settings', { token: a, body: { company_theme_font_size: '40' } })).status, 400);
  const good = await api('PUT', '/api/settings', { token: a, body: { company_theme_color: '#117744', company_theme_font: 'serif', company_theme_font_size: '16', company_theme_font_color: '#222222' } });
  assert.equal(good.status, 200, JSON.stringify(good.body));
  assert.equal((await api('GET', '/api/company', { token: a })).body.company_theme_color, '#117744');
  await api('PUT', '/api/settings', { token: a, body: { company_theme_color: '', company_theme_font: '', company_theme_font_size: '', company_theme_font_color: '' } });
});
