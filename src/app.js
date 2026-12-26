const express = require('express');
const auth = require('./auth');
const party = require('./party');
const users = require('./users');
const settings = require('./settings');
const job = require('./job');
const challan = require('./challan');
const fabrics = require('./fabrics');
const bill = require('./bill');
const production = require('./production');
const store = require('./store');
const expense = require('./expense');
const salary = require('./salary');
const wastage = require('./wastage');
const docs = require('./docs');
const stat = require('./stat');
const payment = require('./payment');
const extras = require('./extras');
const monthly = require('./monthly');
const mailer = require('./mailer');
const { authenticate, requirePermission, requireEdit, requireAdmin } = require('./permissions');

// Wraps an async handler so a thrown error reaches the error handler below.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createApp() {
  const app = express();
  app.use((req, res, next) => (req.path === '/api/me/signature' || req.path === '/api/settings' || /^\/api\/employees\/\d+\/photo$/.test(req.path) || (req.method === 'POST' && (req.path === '/api/doc/files' || req.path === '/api/doc/lc')) ? next() : express.json()(req, res, next)));

  app.post('/api/login', wrap(async (req, res) => {
    const result = await auth.login(req.body.username, req.body.password);
    if (!result) return res.status(401).json({ error: 'wrong username or password' });
    res.json(result);
  }));

  app.get('/api/challan-number/next', authenticate, wrap(async (req, res) => res.json({ challan_no: await require('./numbering').peekChallanNo(require('./db').pool) })));
  app.get('/api/dashboard', authenticate, wrap(async (req, res) => res.json(await require('./dashboard').dashboard(req.user, req.query.period || 'month'))));
  app.get('/api/me', authenticate, (req, res) => res.json(req.user));

  // Users and per-module ticks: Admin only.
  app.post('/api/users', authenticate, requireAdmin, wrap(async (req, res) => {
    res.status(201).json(await auth.createUser(req.user, req.body));
  }));
  app.put('/api/users/:id/permissions', authenticate, requireAdmin, wrap(async (req, res) => {
    await auth.setPermissions(req.user, Number(req.params.id), req.body.permissions || []);
    res.json({ ok: true });
  }));

  app.get('/api/users/positions', authenticate, requireAdmin, wrap(async (req, res) => res.json(await users.positions())));
  app.get('/api/users', authenticate, requireAdmin, wrap(async (req, res) => res.json(await users.listUsers())));
  app.get('/api/users/:id', authenticate, requireAdmin, wrap(async (req, res) => res.json(await users.getUser(Number(req.params.id)))));
  app.put('/api/users/:id', authenticate, requireAdmin, wrap(async (req, res) => res.json(await users.updateUser(req.user, Number(req.params.id), req.body))));
  app.put('/api/users/:id/password', authenticate, requireAdmin, wrap(async (req, res) => {
    await users.setPassword(req.user, Number(req.params.id), req.body.password);
    res.json({ ok: true });
  }));
  app.post('/api/password/forgot', wrap(async (req, res) => {
    await users.requestReset(req.body.email, process.env.PUBLIC_URL || req.get('origin') || 'http://localhost:5173');
    res.json({ ok: true });
  }));
  app.post('/api/password/reset', wrap(async (req, res) => {
    await users.resetPassword(req.body.token, req.body.password);
    res.json({ ok: true });
  }));

  // Challans waiting for approval (for the bell). Only kinds the person may view.
  app.get('/api/approvals/pending', authenticate, wrap(async (req, res) => {
    const kinds = ['yarn_delivery', 'yarn_return', 'fabrics_delivery', 'wastage_delivery'].filter((k) => req.user.is_admin || req.user.permissions[k]?.can_view);
    if (!kinds.length) return res.json([]);
    const { rows } = await require('./db').pool.query(
      `SELECT c.id, c.kind, c.challan_no, p.name_en AS party FROM challan c JOIN party p ON p.id = c.party_id
        WHERE c.deleted_at IS NULL AND c.approved_at IS NULL AND c.kind = ANY($1) ORDER BY c.entered_at DESC LIMIT 30`, [kinds]);
    res.json(rows);
  }));
  // Authorizers and signatures. The Admin names authorizers (PUT /api/users/:id with is_authorizer); each authorizer
  // uploads their own picture. Pictures are sent as base64 in JSON and served only to signed-in users.
  app.get('/api/authorizers', authenticate, wrap(async (req, res) => res.json(await users.listAuthorizers())));
  app.put('/api/me/signature', authenticate, express.json({ limit: '400kb' }), wrap(async (req, res) => {
    await users.setSignature(req.user, req.body.image);
    res.json({ ok: true });
  }));
  app.delete('/api/users/:id/signature', authenticate, wrap(async (req, res) => {
    await users.removeSignature(req.user, Number(req.params.id));
    res.status(204).end();
  }));
  app.get('/api/users/:id/signature', authenticate, wrap(async (req, res) => {
    const sig = await users.getSignature(Number(req.params.id));
    if (!sig) return res.status(404).json({ error: 'no signature' });
    res.set('Content-Type', sig.mime).set('Cache-Control', 'private, max-age=60').set('X-Content-Type-Options', 'nosniff').send(sig.data);
  }));

  // Settings: Admin only, except the company header which any signed-in user can read (for printing).
  // Trash: Admin only. List, restore, delete for good.
  const trash = require('./trash');
  app.get('/api/trash', authenticate, requireAdmin, wrap(async (req, res) => res.json({ types: Object.entries(trash.TABLES).map(([k, v]) => ({ key: k, title: v.title })), rows: await trash.list(req.query) })));
  app.post('/api/trash/:type/:id/restore', authenticate, requireAdmin, wrap(async (req, res) => { await trash.restore(req.user, req.params.type, Number(req.params.id)); res.json({ ok: true }); }));
  app.delete('/api/trash/:type/:id', authenticate, requireAdmin, wrap(async (req, res) => { await trash.purge(req.user, req.params.type, Number(req.params.id)); res.json({ ok: true }); }));
  app.get('/api/settings', authenticate, requireAdmin, wrap(async (req, res) => res.json(await settings.getPublic())));
  app.put('/api/settings', authenticate, requireAdmin, express.json({ limit: '1mb' }), wrap(async (req, res) => res.json(await settings.update(req.user, req.body))));
  // Installable app: the manifest and icon are public (like the login page) and follow the company logo.
  const logoParts = (v) => { const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(v || ''); return m ? { type: m[1], buf: Buffer.from(m[2], 'base64') } : null; };
  app.get('/manifest.webmanifest', wrap(async (req, res) => {
    const c = await settings.getCompany();
    const logo = logoParts(c.company_app_logo) || logoParts(c.company_logo);
    const name = c.company_app_name || c.company_short_name || 'Byteslash';
    const icons = logo
      ? [192, 512].map((n) => ({ src: '/app-icon', sizes: `${n}x${n}`, type: logo.type, purpose: 'any' }))
      : [...[192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })), { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }];
    res.type('application/manifest+json').json({ name, short_name: name.slice(0, 12), start_url: '/', scope: '/', display: 'standalone', background_color: '#ffffff', theme_color: c.company_theme_color || '#0b6fdc', icons });
  }));
  app.get('/app-icon', wrap(async (req, res) => {
    const c = await settings.getCompany();
    const logo = logoParts(c.company_app_logo) || logoParts(c.company_logo);
    if (!logo) return res.redirect('/icon-512.png');
    res.set('Cache-Control', 'no-cache').type(logo.type).send(logo.buf);
  }));
  // Public branding (colours, layout, app logo/name) so the look is right before sign-in and on first paint.
  app.get('/api/branding', wrap(async (req, res) => {
    const c = await settings.getCompany();
    const keys = ['company_theme_color', 'company_theme_font_color', 'company_theme_font', 'company_theme_font_size', 'company_ui_layout', 'company_ui_topbar', 'company_ui_sidebar', 'company_ui_side_w', 'company_ui_table_pad', 'company_ui_table_font', 'company_ui_table_colw', 'company_ui_actions', 'company_app_logo', 'company_app_name', 'company_app_show_name'];
    res.set('Cache-Control', 'no-cache').json(Object.fromEntries(keys.map((k) => [k, c[k] || ''])));
  }));
  app.get('/api/company', authenticate, wrap(async (req, res) => res.json(await settings.getCompany())));
  app.post('/api/settings/test-email', authenticate, requireAdmin, wrap(async (req, res) => {
    const to = req.body.to;
    if (!to || !/^[^\s@]+@[^\s@]+$/.test(to)) return res.status(400).json({ error: 'enter a valid email address' });
    try {
      const r = await mailer.sendMail({ to, subject: 'Test email', text: 'This is a test email from the Yarn & Fabrics system. Mail is set up correctly.' });
      res.json(r);
    } catch (e) {
      res.status(502).json({ error: 'could not send: ' + e.message });
    }
  }));

  // Yarn Received creates Jobs. Rate and the two cost fields are money, so they are hidden from users who may not see it.
  const seesMoney = (u) => !!(u.is_admin || (u.permissions.yarn_received && u.permissions.yarn_received.can_see_money));
  app.get('/api/jobs', authenticate, requirePermission('yarn_received', 'view'), wrap(async (req, res) => {
    res.json(await job.listJobs(req.query, { canSeeMoney: seesMoney(req.user) }));
  }));
  app.post('/api/jobs', authenticate, requirePermission('yarn_received', 'create'), wrap(async (req, res) => {
    res.status(201).json(await job.createJob(req.user, req.body, { canSeeMoney: seesMoney(req.user) }));
  }));
  app.get('/api/jobs/:id', authenticate, requirePermission('yarn_received', 'view'), wrap(async (req, res) => {
    const id = Number(req.params.id);
    const money = seesMoney(req.user);
    let history = await job.jobHistory(id);
    if (!money) { // the change history must not reveal money fields either
      const strip = (o) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => !['rate', 'transport_cost', 'conveyance'].includes(k))) : o);
      history = history.map((h) => ({ ...h, old_values: strip(h.old_values), new_values: strip(h.new_values) }));
    }
    res.json({ job: await job.getJob(id, { canSeeMoney: money }), history });
  }));
  app.put('/api/jobs/:id', authenticate, requireEdit('yarn_received'), wrap(async (req, res) => res.json(await job.updateJob(req.user, Number(req.params.id), req.body))));
  app.delete('/api/jobs/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await job.deleteJob(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));

  // Yarn Delivery and Yarn Return challans. Same tables and rules; only the kind differs.
  app.get('/api/job-options', authenticate, wrap(async (req, res) => {
    const may = req.user.is_admin || Object.values(req.user.permissions).some((p) => p.can_create);
    if (!may) return res.status(403).json({ error: 'no access' });
    const rateOk = req.user.is_admin || ['fabrics_delivery', 'fabrics_received', 'bill', 'production'].some((m) => req.user.permissions[m] && req.user.permissions[m].can_see_money);
    res.json(await challan.jobOptions(req.query, { canSeeRate: rateOk }));
  }));
  for (const kind of ['yarn_delivery', 'yarn_return']) {
    const base = '/api/' + kind.replace('_', '-');
    const kindOf = (req, res, next) => { req.kind = kind; next(); };
    app.get(base, authenticate, requirePermission(kind, 'view'), wrap(async (req, res) => res.json(await challan.listChallans(kind, req.query))));
    app.post(base, authenticate, requirePermission(kind, 'create'), wrap(async (req, res) => {
      const { confirm, ...input } = req.body || {};
      res.status(201).json(await challan.createYarnChallan(req.user, kind, input, { confirm: !!confirm }));
    }));
    app.get(base + '/:id', authenticate, requirePermission(kind, 'view'), kindOf, wrap(async (req, res) => {
      const id = Number(req.params.id);
      const c = await challan.getChallan(id);
      if (c.kind !== kind) return res.status(404).json({ error: 'challan not found' });
      res.json({ challan: c, history: await challan.challanHistory(id) });
    }));
    // Approval: authorizers only. Printing data is refused until approved.
    app.post(base + '/:id/approve', authenticate, wrap(async (req, res) => res.json(await challan.approveChallan(req.user, Number(req.params.id), req.body?.mode))));
    app.get(base + '/:id/print', authenticate, requirePermission(kind, 'print'), wrap(async (req, res) => {
      const c = await challan.getChallan(Number(req.params.id));
      if (c.kind !== kind) return res.status(404).json({ error: 'challan not found' });
      if (!c.approved_at) return res.status(409).json({ error: 'this challan has not been approved yet, so it cannot be printed' });
      res.json(c);
    }));
    app.put(base + '/:id', authenticate, requireEdit(kind), wrap(async (req, res) => {
      const { confirm, ...input } = req.body || {};
      res.json(await challan.updateYarnChallan(req.user, Number(req.params.id), input, { confirm: !!confirm }));
    }));
    app.delete(base + '/:id', authenticate, requireAdmin, wrap(async (req, res) => {
      await challan.deleteChallan(req.user, Number(req.params.id), req.body && req.body.reason);
      res.status(204).end();
    }));
  }

  // Pending-bill helpers for Fabrics Delivery (the pending list route must come before '/:id').
  app.get('/api/fabrics-delivery/pending', authenticate, requirePermission('fabrics_delivery', 'view'), wrap(async (req, res) =>
    res.json(await fabrics.pendingForParty(Number(req.query.party_id), Number(req.query.except) || 0))));
  app.post('/api/fabrics-delivery/:id/bill-now', authenticate, requirePermission('fabrics_delivery', 'create'), wrap(async (req, res) =>
    res.json(await fabrics.billNow(req.user, Number(req.params.id)))));

  // Fabrics Delivery (outgoing, numbered, approved, may carry a bill) and Fabrics Received (incoming, no challan number).
  for (const kind of ['fabrics_delivery', 'fabrics_received']) {
    const base = '/api/' + kind.replace('_', '-');
    const money = (u) => !!(u.is_admin || (u.permissions[kind] && u.permissions[kind].can_see_money));
    app.get(base, authenticate, requirePermission(kind, 'view'), wrap(async (req, res) => res.json(await fabrics.listFabricsChallans(kind, req.query))));
    app.post(base, authenticate, requirePermission(kind, 'create'), wrap(async (req, res) => {
      const { confirm, ...input } = req.body || {};
      const made = await fabrics.createFabricsChallan(req.user, kind, input, { confirm: !!confirm });
      res.status(201).json(await fabrics.getFabricsChallan(made.id, { canSeeMoney: money(req.user) }));
    }));
    app.get(base + '/:id', authenticate, requirePermission(kind, 'view'), wrap(async (req, res) => {
      const id = Number(req.params.id);
      const c = await fabrics.getFabricsChallan(id, { canSeeMoney: money(req.user) });
      if (c.kind !== kind) return res.status(404).json({ error: 'challan not found' });
      let history = await challan.challanHistory(id);
      if (!money(req.user)) history = history.map((h) => ({ ...h, old_values: undefined, new_values: undefined }));
      res.json({ challan: c, history });
    }));
    if (kind === 'fabrics_delivery') {
      app.post(base + '/:id/approve', authenticate, wrap(async (req, res) => {
        const id = Number(req.params.id);
        await challan.approveChallan(req.user, id, req.body?.mode);
        res.json(await fabrics.getFabricsChallan(id, { canSeeMoney: money(req.user) }));
      }));
      app.get(base + '/:id/print', authenticate, requirePermission(kind, 'print'), wrap(async (req, res) => {
        const c = await fabrics.getFabricsChallan(Number(req.params.id), { canSeeMoney: false });
        if (c.kind !== kind) return res.status(404).json({ error: 'challan not found' });
        if (!c.approved_at) return res.status(409).json({ error: 'this challan has not been approved yet, so it cannot be printed' });
        res.json(c);
      }));
    }
    app.put(base + '/:id', authenticate, requireEdit(kind), wrap(async (req, res) => {
      const { confirm, ...input } = req.body || {};
      res.json(await fabrics.updateFabricsChallan(req.user, Number(req.params.id), input, { confirm: !!confirm }));
    }));
    app.delete(base + '/:id', authenticate, requireAdmin, wrap(async (req, res) => {
      await fabrics.deleteFabricsChallan(req.user, Number(req.params.id), req.body && req.body.reason, { confirm: !!(req.body && req.body.confirm) });
      res.status(204).end();
    }));
  }

  // Doc module: company profile, price quotation, notice, company documents, LC documents and proforma invoices.
  // One permission ("doc"): view to read, create to add. Editing and removing stays with the Admin.
  {
    const dv = requirePermission('doc', 'view'), dc = requirePermission('doc', 'create');
    const big = express.json({ limit: '14mb' });
    const serve = (res, f) => res.set('Content-Type', f.mime).set('Content-Disposition', 'inline').set('Cache-Control', 'private, max-age=60').set('X-Content-Type-Options', 'nosniff').set('Content-Security-Policy', "sandbox").send(f.content);
    app.get('/api/doc/records/:section', authenticate, dv, wrap(async (req, res) => res.json(await docs.listRecords(req.params.section))));
    app.get('/api/doc/records/:section/:id', authenticate, dv, wrap(async (req, res) => res.json(await docs.getRecord(req.params.section, Number(req.params.id)))));
    app.post('/api/doc/records/:section', authenticate, dc, wrap(async (req, res) => res.status(201).json({ id: await docs.createRecord(req.user, req.params.section, req.body || {}) })));
    app.put('/api/doc/records/:section/:id', authenticate, requireEdit('doc'), wrap(async (req, res) => { await docs.updateRecord(req.user, req.params.section, Number(req.params.id), req.body || {}); res.json({ ok: true }); }));
    app.delete('/api/doc/records/:section/:id', authenticate, requireAdmin, wrap(async (req, res) => { await docs.deleteRecord(req.user, req.params.section, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));
    app.get('/api/doc/quotation-rows', authenticate, dv, wrap(async (req, res) => res.json(await docs.quotationRows())));

    app.get('/api/doc/files', authenticate, dv, wrap(async (req, res) => res.json(await docs.listFiles())));
    app.post('/api/doc/files', authenticate, dc, big, wrap(async (req, res) => res.status(201).json({ id: await docs.addFile(req.user, req.body || {}) })));
    app.get('/api/doc/files/:id/content', authenticate, dv, wrap(async (req, res) => serve(res, await docs.getFile(Number(req.params.id)))));
    app.delete('/api/doc/files/:id', authenticate, requireAdmin, wrap(async (req, res) => { await docs.deleteFile(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));

    app.post('/api/doc/folders', authenticate, requirePermission('doc', 'create'), wrap(async (req, res) => { await docs.createFolder(req.user, Number((req.body || {}).party_id)); res.status(201).json({ ok: true }); }));
    app.get('/api/doc/folders', authenticate, dv, wrap(async (req, res) => res.json(await docs.folders())));
    app.get('/api/doc/pi', authenticate, dv, wrap(async (req, res) => res.json(await docs.listPi(Number(req.query.party_id)))));
    app.get('/api/doc/pi/preview', authenticate, dv, wrap(async (req, res) => res.json(await docs.piPreview(Number(req.query.party_id)))));
    app.post('/api/doc/pi', authenticate, dc, wrap(async (req, res) => res.status(201).json({ id: await docs.createPi(req.user, Number(req.body.party_id), req.body) })));
    app.get('/api/doc/pi/:id', authenticate, dv, wrap(async (req, res) => res.json(await docs.getPi(Number(req.params.id)))));
    app.put('/api/doc/pi/:id', authenticate, requireEdit('doc'), wrap(async (req, res) => { await docs.updatePi(req.user, Number(req.params.id), req.body || {}); res.json({ ok: true }); }));
    app.delete('/api/doc/pi/:id', authenticate, requireAdmin, wrap(async (req, res) => { await docs.deletePi(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));

    app.get('/api/doc/lc-defaults', authenticate, dv, wrap(async (req, res) => res.json(await docs.lcDefaults(Number(req.query.party_id)))));
    app.get('/api/doc/lc/:id', authenticate, dv, wrap(async (req, res) => res.json(await docs.getLc(Number(req.params.id), await settings.getCompany()))));
    app.get('/api/doc/lc/:id/docx', authenticate, requirePermission('doc', 'print'), wrap(async (req, res) => {
      const lc = await docs.getLc(Number(req.params.id), await settings.getCompany());
      const buf = await require('./lcdocx').lcToDocx(lc.pages || []);
      const name = String(lc.lc_no || lc.id).replace(/[^A-Za-z0-9._-]/g, '_');
      res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': `attachment; filename="LC-${name}.docx"`, 'X-Content-Type-Options': 'nosniff' });
      res.send(buf);
    }));
    app.put('/api/doc/lc/:id', authenticate, requireEdit('doc'), wrap(async (req, res) => { await docs.updateLc(req.user, Number(req.params.id), req.body || {}); res.json(await docs.getLc(Number(req.params.id))); }));
    app.get('/api/doc/lc', authenticate, dv, wrap(async (req, res) => res.json(await docs.listLc(Number(req.query.party_id)))));
    app.post('/api/doc/lc', authenticate, dc, big, wrap(async (req, res) => res.status(201).json({ id: await docs.addLc(req.user, Number(req.body.party_id), req.body) })));
    app.get('/api/doc/lc/:id/content', authenticate, dv, wrap(async (req, res) => serve(res, await docs.getLcFile(Number(req.params.id)))));
    app.delete('/api/doc/lc/:id', authenticate, requireAdmin, wrap(async (req, res) => { await docs.deleteLc(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));
  }

  // Wastage Delivery: numbered like the other challans, billed on the spot.
  {
    const wv = requirePermission('wastage_delivery', 'view'), wc = requirePermission('wastage_delivery', 'create');
    const wMoney = (u) => !!(u.is_admin || (u.permissions.wastage_delivery && u.permissions.wastage_delivery.can_see_money));
    app.get('/api/wastage-delivery', authenticate, wv, wrap(async (req, res) => res.json(await wastage.listWastage(req.query, { canSeeMoney: wMoney(req.user) }))));
    app.post('/api/wastage-delivery', authenticate, wc, wrap(async (req, res) => {
      const body = { ...(req.body || {}) };
      if (!wMoney(req.user)) body.lines = (body.lines || []).map((l) => ({ ...l, rate: undefined })); // rates need the money tick
      const id = await wastage.createWastage(req.user, body);
      res.status(201).json({ challan: await wastage.getWastage(id, { canSeeMoney: wMoney(req.user) }) });
    }));
    app.get('/api/wastage-delivery/:id', authenticate, wv, wrap(async (req, res) => res.json({ challan: await wastage.getWastage(Number(req.params.id), { canSeeMoney: wMoney(req.user) }), history: await challan.challanHistory(Number(req.params.id)) })));
    app.post('/api/wastage-delivery/:id/approve', authenticate, wrap(async (req, res) => { await challan.approveChallan(req.user, Number(req.params.id), req.body?.mode); res.json({ challan: await wastage.getWastage(Number(req.params.id), { canSeeMoney: wMoney(req.user) }) }); }));
    app.get('/api/wastage-delivery/:id/print', authenticate, requirePermission('wastage_delivery', 'print'), wrap(async (req, res) => {
      const c = await wastage.getWastage(Number(req.params.id), { canSeeMoney: false });
      if (!c.approved_at) return res.status(409).json({ error: 'this challan has not been approved yet, so it cannot be printed' });
      res.json(c);
    }));
    app.put('/api/wastage-delivery/:id', authenticate, requireEdit('wastage_delivery'), wrap(async (req, res) => {
      const { confirm, ...input } = req.body || {};
      await wastage.updateWastage(req.user, Number(req.params.id), input, { confirm: !!confirm });
      res.json({ challan: await wastage.getWastage(Number(req.params.id), { canSeeMoney: true }) });
    }));
    app.delete('/api/wastage-delivery/:id', authenticate, requireAdmin, wrap(async (req, res) => {
      await wastage.deleteWastage(req.user, Number(req.params.id), req.body && req.body.reason, { confirm: !!(req.body && req.body.confirm) });
      res.status(204).end();
    }));
  }

  // Bills: read-only here, they are made by the fabrics challans. Money module, so money access is required.
  app.get('/api/bills', authenticate, requirePermission('bill', 'view'), requirePermission('bill', 'money'), wrap(async (req, res) => res.json(await bill.listBills(req.query))));
  app.get('/api/bills/:id', authenticate, requirePermission('bill', 'view'), requirePermission('bill', 'money'), wrap(async (req, res) => res.json(await bill.getBill(Number(req.params.id)))));

  // Production: machines (Admin keeps them), shift entries, and the daily report.
  const prodMoney = (u) => !!(u.is_admin || (u.permissions.production && u.permissions.production.can_see_money));
  app.get('/api/production/job/:id', authenticate, requirePermission('production', 'view'), wrap(async (req, res) => res.json(await job.getJob(Number(req.params.id), { canSeeMoney: false }))));
  app.get('/api/machines/profile', authenticate, requirePermission('production', 'view'), wrap(async (req, res) => res.json((await production.profileMachines()).map((d) => ({ serial_no: d.serial_no, dia: d.dia || '', gauge: d.gauge || '' })))));
  app.get('/api/machines/by-job/:jobId', authenticate, requirePermission('production', 'view'), wrap(async (req, res) => res.json(await production.machinesForJob(Number(req.params.jobId)))));
  app.get('/api/machines', authenticate, wrap(async (req, res) => {
    const may = req.user.is_admin || Object.values(req.user.permissions).some((p) => p.can_view || p.can_create);
    if (!may) return res.status(403).json({ error: 'no access' });
    res.json(await production.listMachines({ includeInactive: !!req.user.is_admin && req.query.all === '1' }));
  }));
  app.post('/api/machines', authenticate, requireAdmin, wrap(async (req, res) => res.status(201).json(await production.saveMachine(req.user, null, req.body || {}))));
  app.put('/api/machines/:id', authenticate, requireAdmin, wrap(async (req, res) => res.json(await production.saveMachine(req.user, Number(req.params.id), req.body || {}))));
  app.get('/api/production', authenticate, requirePermission('production', 'view'), wrap(async (req, res) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? req.query.date : null;
    res.json(await production.dailyReport({ date, canSeeMoney: prodMoney(req.user) }));
  }));
  app.get('/api/production/entries', authenticate, requirePermission('production', 'view'), wrap(async (req, res) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? req.query.date : null;
    res.json(await production.entriesFor({ machineId: Number(req.query.machine_id), jobId: Number(req.query.job_id), date, canSeeMoney: prodMoney(req.user) }));
  }));
  app.post('/api/production', authenticate, requirePermission('production', 'create'), wrap(async (req, res) => {
    const made = await production.createEntry(req.user, req.body || {});
    res.status(201).json(await production.getEntry(made.id, { canSeeMoney: prodMoney(req.user) }));
  }));
  app.put('/api/production/:id', authenticate, requireEdit('production'), wrap(async (req, res) => res.json(await production.updateEntry(req.user, Number(req.params.id), req.body || {}))));
  app.delete('/api/production/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await production.deleteEntry(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));


  // Store: yarn and fabrics stock per Job (worked out from the other screens), plus consumables and spares.
  const storeMoney = (u) => !!(u.is_admin || (u.permissions.store && u.permissions.store.can_see_money));
  app.get('/api/store/yarn', authenticate, requirePermission('store', 'view'), wrap(async (req, res) => res.json(await store.yarnStock({ q: req.query.q, onlyInStock: req.query.in_stock === '1' }))));
  app.get('/api/store/fabrics', authenticate, requirePermission('store', 'view'), wrap(async (req, res) => res.json(await store.fabricsStock({ q: req.query.q, onlyInStock: req.query.in_stock === '1' }))));
  app.get('/api/store/items', authenticate, requirePermission('store', 'view'), wrap(async (req, res) =>
    res.json(await store.listItems({ q: req.query.q, lowOnly: req.query.low === '1', canSeeMoney: storeMoney(req.user) }))));
  app.post('/api/store/items', authenticate, requirePermission('store', 'create'), wrap(async (req, res) => res.status(201).json(await store.saveItem(req.user, null, req.body || {}))));
  app.put('/api/store/items/:id', authenticate, requireEdit('store'), wrap(async (req, res) => res.json(await store.saveItem(req.user, Number(req.params.id), req.body || {}))));
  app.delete('/api/store/items/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await store.deleteItem(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));
  app.get('/api/store/items/:id/movements', authenticate, requirePermission('store', 'view'), wrap(async (req, res) =>
    res.json(await store.listMovements(Number(req.params.id), { canSeeMoney: storeMoney(req.user) }))));
  app.post('/api/store/movements', authenticate, requirePermission('store', 'create'), wrap(async (req, res) =>
    res.status(201).json(await store.addMovement(req.user, req.body || {}, { canSeeMoney: storeMoney(req.user) }))));
  app.put('/api/store/movements/:id', authenticate, requireEdit('store'), wrap(async (req, res) => res.json(await store.updateMovement(req.user, Number(req.params.id), req.body || {}))));
  app.delete('/api/store/movements/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await store.deleteMovement(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));


  // Expense: the monthly cash book, categories (Admin keeps them), and the Debit Balance register.
  const dhakaMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()).slice(0, 7);
  app.get('/api/expense/categories', authenticate, wrap(async (req, res) => {
    const may = req.user.is_admin || (req.user.permissions.expense && (req.user.permissions.expense.can_view || req.user.permissions.expense.can_create));
    if (!may) return res.status(403).json({ error: 'no access to expense' });
    res.json(await expense.listCategories({ includeInactive: !!req.user.is_admin && req.query.all === '1' }));
  }));
  app.post('/api/expense/categories', authenticate, requireAdmin, wrap(async (req, res) => res.status(201).json(await expense.saveCategory(req.user, null, req.body || {}))));
  app.put('/api/expense/categories/:id', authenticate, requireAdmin, wrap(async (req, res) => res.json(await expense.saveCategory(req.user, Number(req.params.id), req.body || {}))));
  app.get('/api/expense', authenticate, requirePermission('expense', 'view'), wrap(async (req, res) => res.json(await expense.cashBook(req.query.month || dhakaMonth()))));
  app.get('/api/expense/:id', authenticate, requirePermission('expense', 'view'), wrap(async (req, res) => res.json(await expense.getEntry(Number(req.params.id)))));
  app.post('/api/expense', authenticate, requirePermission('expense', 'create'), wrap(async (req, res) => {
    const made = await expense.addEntry(req.user, req.body || {});
    res.status(201).json(await expense.getEntry(made.id));
  }));
  app.put('/api/expense/:id', authenticate, requireEdit('expense'), wrap(async (req, res) => { await expense.updateEntry(req.user, Number(req.params.id), req.body || {}); res.json(await expense.getEntry(Number(req.params.id))); }));
  app.delete('/api/expense/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await expense.deleteEntry(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));
  app.get('/api/debit-balance', authenticate, requirePermission('debit_balance', 'view'), wrap(async (req, res) => res.json(await expense.debitBalance(req.query.month || dhakaMonth()))));
  app.post('/api/debit-balance', authenticate, requirePermission('debit_balance', 'create'), wrap(async (req, res) => res.status(201).json(await expense.addDebit(req.user, req.body || {}))));
  app.post('/api/debit-balance/:id/clear', authenticate, requirePermission('debit_balance', 'create'), wrap(async (req, res) =>
    res.json(await expense.setCleared(req.user, Number(req.params.id), (req.body && req.body.cleared_on) === null ? null : (req.body && req.body.cleared_on) || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date())))));
  app.put('/api/debit-balance/:id', authenticate, requireEdit('debit_balance'), wrap(async (req, res) => res.json(await expense.updateDebit(req.user, Number(req.params.id), req.body || {}))));
  app.delete('/api/debit-balance/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await expense.deleteDebit(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));


  // Salary: employees, hand-entered attendance, advances and fines, paid holidays (Admin), and the monthly pay run.
  const sv = requirePermission('salary', 'view'); const sc = requirePermission('salary', 'create');
  app.get('/api/salary/employees', authenticate, sv, wrap(async (req, res) => res.json(await salary.listEmployees({ includeInactive: req.query.all === '1' }))));
  app.post('/api/salary/employees', authenticate, sc, wrap(async (req, res) => res.status(201).json({ id: await salary.saveEmployee(req.user, null, req.body || {}) })));
  app.put('/api/salary/employees/:id', authenticate, requireAdmin, wrap(async (req, res) => res.json({ id: await salary.saveEmployee(req.user, Number(req.params.id), req.body || {}) })));
  app.get('/api/salary/holidays', authenticate, sv, wrap(async (req, res) => res.json(await salary.listHolidays(Number(req.query.year) || null))));
  app.post('/api/salary/holidays', authenticate, requireAdmin, wrap(async (req, res) => { await salary.addHoliday(req.user, req.body || {}); res.status(201).json({ ok: true }); }));
  app.delete('/api/salary/holidays/:date', authenticate, requireAdmin, wrap(async (req, res) => { await salary.deleteHoliday(req.user, req.params.date); res.status(204).end(); }));
  app.get('/api/salary/attendance', authenticate, sv, wrap(async (req, res) => res.json(await salary.attendanceSheet(Number(req.query.employee_id), req.query.month))));
  app.put('/api/salary/attendance', authenticate, sc, wrap(async (req, res) => res.json(await salary.saveAttendance(req.user, req.body || {}))));
  app.get('/api/salary/adjustments', authenticate, sv, wrap(async (req, res) => res.json(await salary.listAdjustments(req.query.month))));
  app.post('/api/salary/adjustments', authenticate, sc, wrap(async (req, res) => res.status(201).json({ id: await salary.addAdjustment(req.user, req.body || {}) })));
  app.delete('/api/salary/adjustments/:id', authenticate, requireAdmin, wrap(async (req, res) => { await salary.deleteAdjustment(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));
  // HRM: Employee profiles (the salary sheet takes its people from here).
  const employee = require('./employee');
  const ev = requirePermission('employee', 'view'); const ec = requirePermission('employee', 'create');
  app.get('/api/employees', authenticate, wrap(async (req, res) => {
    if (!(req.user.is_admin || req.user.permissions.employee?.can_view || req.user.permissions.salary?.can_view)) return res.status(403).json({ error: 'no view access to employee' });
    res.json(await employee.list({ all: req.query.all === '1' }));
  }));
  app.get('/api/employees/:id', authenticate, ev, wrap(async (req, res) => res.json(await employee.get(Number(req.params.id)))));
  app.post('/api/employees', authenticate, ec, wrap(async (req, res) => res.status(201).json({ id: await employee.save(req.user, null, req.body || {}) })));
  app.put('/api/employees/:id', authenticate, requireEdit('employee'), wrap(async (req, res) => res.json({ id: await employee.save(req.user, Number(req.params.id), req.body || {}) })));
  app.delete('/api/employees/:id', authenticate, requireAdmin, wrap(async (req, res) => { await employee.remove(req.user, Number(req.params.id)); res.status(204).end(); }));
  app.put('/api/employees/:id/photo', authenticate, requireEdit('employee'), express.json({ limit: '400kb' }), wrap(async (req, res) => { await employee.setPhoto(req.user, Number(req.params.id), req.body.image); res.json({ ok: true }); }));
  app.get('/api/employees/:id/photo', authenticate, ev, wrap(async (req, res) => {
    const ph = await employee.getPhoto(Number(req.params.id));
    if (!ph) return res.status(404).json({ error: 'no photo' });
    res.set('Content-Type', ph.mime).set('Cache-Control', 'private, max-age=60').set('X-Content-Type-Options', 'nosniff').send(ph.data);
  }));
  const sheet = require('./salarysheet');
  app.get('/api/salary/sheet', authenticate, sv, wrap(async (req, res) => res.json(await sheet.getSheet(req.query.month))));
  app.post('/api/salary/sheet', authenticate, sc, wrap(async (req, res) => res.status(201).json(await sheet.createSheet(req.user, (req.body || {}).month))));
  app.post('/api/salary/sheet/:month/rows', authenticate, sc, wrap(async (req, res) => res.status(201).json({ id: await sheet.addRow(req.user, req.params.month, req.body || {}) })));
  app.patch('/api/salary/rows/:id', authenticate, sc, wrap(async (req, res) => res.json(await sheet.updateCell(req.user, Number(req.params.id), req.body || {}))));
  app.delete('/api/salary/rows/:id', authenticate, requireAdmin, wrap(async (req, res) => { await sheet.deleteRow(req.user, Number(req.params.id)); res.status(204).end(); }));
  app.post('/api/salary/sheet/:month/finalize', authenticate, requireAdmin, wrap(async (req, res) => res.json(await sheet.setStatus(req.user, req.params.month, 'final'))));
  app.post('/api/salary/sheet/:month/reopen', authenticate, requireAdmin, wrap(async (req, res) => res.json(await sheet.setStatus(req.user, req.params.month, 'draft'))));
  app.get('/api/salary/runs', authenticate, sv, wrap(async (req, res) => res.json(await salary.listRuns(req.query.month))));
  app.post('/api/salary/runs', authenticate, sc, wrap(async (req, res) => res.status(201).json(await salary.makeRuns(req.user, (req.body || {}).month))));
  app.post('/api/salary/runs/:id/receive', authenticate, sc, wrap(async (req, res) => { await salary.receiveRun(req.user, Number(req.params.id)); res.json({ ok: true }); }));
  app.delete('/api/salary/runs/:id', authenticate, requireAdmin, wrap(async (req, res) => { await salary.deleteRun(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));


  // Stat: yarn in, returns and fabrics delivered by Job, computed from the other screens.
  app.get('/api/stat', authenticate, requirePermission('stat', 'view'), wrap(async (req, res) => res.json(await stat.statReport(req.query))));


  // Payments and party ledgers. Receivable side lives on the Bill page, payable side on Sub-Contract.
  const ledgerPerm = { receivable: 'bill', payable: 'sub_contract' };
  const sideOf = (req, res, next) => {
    const m = ledgerPerm[req.params.side];
    if (!m) return res.status(404).json({ error: 'unknown ledger' });
    if (req.user.is_admin) return next();
    const p = req.user.permissions[m];
    if (p && p.can_view && p.can_see_money) return next();
    res.status(403).json({ error: `no access to ${m} ledger` });
  };
  app.get('/api/bill-table/:side', authenticate, sideOf, wrap(async (req, res) => res.json(await payment.billTable(req.params.side, { partyId: req.query.party_id, q: req.query.q }))));
  app.get('/api/ledger/:side', authenticate, sideOf, wrap(async (req, res) => res.json(await payment.balances(req.params.side))));
  app.get('/api/ledger/:side/:partyId', authenticate, sideOf, wrap(async (req, res) => res.json(await payment.ledger(req.params.side, Number(req.params.partyId)))));
  app.post('/api/payments', authenticate, wrap(async (req, res) => {
    const body = req.body || {};
    const m = { received: 'bill', paid: 'sub_contract' }[body.direction];
    if (!m) return res.status(400).json({ error: 'direction must be received or paid' });
    const p = req.user.permissions[m];
    if (!req.user.is_admin && !(p && p.can_create && p.can_see_money)) return res.status(403).json({ error: `no create access to ${m}` });
    res.status(201).json({ id: await payment.addPayment(req.user, body) });
  }));
  app.put('/api/payments/:id', authenticate, requireEdit('bill'), wrap(async (req, res) => res.json({ id: await payment.updatePayment(req.user, Number(req.params.id), req.body || {}) })));
  app.delete('/api/payments/:id', authenticate, requireAdmin, wrap(async (req, res) => { await payment.deletePayment(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));
  // Bank accounts (module `bank`) and the Credit Voucher list (money received; needs the Bill tick with money).
  const billMoney = (req, res, next) => (req.user.is_admin || (req.user.permissions.bill && req.user.permissions.bill.can_view && req.user.permissions.bill.can_see_money) ? next() : res.status(403).json({ error: 'no access to credit vouchers' }));
  app.get('/api/banks', authenticate, requirePermission('bank', 'view'), wrap(async (req, res) => res.json(await extras.listBanks())));
  app.post('/api/banks', authenticate, requirePermission('bank', 'create'), wrap(async (req, res) => res.status(201).json({ id: await extras.addBank(req.user, req.body || {}) })));
  app.put('/api/banks/:id', authenticate, requireEdit('bank'), wrap(async (req, res) => res.json({ id: await extras.updateBank(req.user, Number(req.params.id), req.body || {}) })));
  app.delete('/api/banks/:id', authenticate, requireAdmin, wrap(async (req, res) => { await extras.deleteBank(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));
  app.get('/api/bank-txns', authenticate, requirePermission('bank', 'view'), wrap(async (req, res) => res.json(await extras.listTxns(req.query.account_id ? Number(req.query.account_id) : null))));
  app.post('/api/bank-txns', authenticate, requirePermission('bank', 'create'), wrap(async (req, res) => res.status(201).json({ id: await extras.addTxn(req.user, req.body || {}) })));
  app.put('/api/bank-txns/:id', authenticate, requireEdit('bank'), wrap(async (req, res) => res.json({ id: await extras.updateTxn(req.user, Number(req.params.id), req.body || {}) })));
  app.delete('/api/bank-txns/:id', authenticate, requireAdmin, wrap(async (req, res) => { await extras.deleteTxn(req.user, Number(req.params.id), req.body && req.body.reason); res.status(204).end(); }));
  app.get('/api/credit-vouchers', authenticate, billMoney, wrap(async (req, res) => res.json(await extras.listCredits())));
  app.post('/api/credit-vouchers', authenticate, wrap(async (req, res) => {
    const p = req.user.permissions.bill;
    if (!req.user.is_admin && !(p && p.can_create && p.can_see_money)) return res.status(403).json({ error: 'no create access to credit vouchers' });
    res.status(201).json(await extras.addCredit(req.user, req.body || {}));
  }));
  app.get('/api/sub-contract/yarn-report', authenticate, requirePermission('sub_contract', 'view'), wrap(async (req, res) => res.json(await payment.yarnReport(req.query.month))));


  // Monthly Report: money throughout, so it needs the Monthly Report view and money ticks.
  app.get('/api/monthly-report', authenticate, requirePermission('monthly_report', 'view'), requirePermission('monthly_report', 'money'), wrap(async (req, res) => res.json(await monthly.monthlyReport(req.query.month))));

  // Party master. Anyone with create access can add; only an Admin edits or deletes.
  // A short list of party names for the drop-downs on the entry forms, so a Store user can pick a party
  // without having access to the Party screen (and without seeing opening balances).
  app.get('/api/parties/options', authenticate, wrap(async (req, res) => {
    const may = req.user.is_admin || Object.values(req.user.permissions).some((p) => p.can_create);
    if (!may) return res.status(403).json({ error: 'no access' });
    const rows = await party.listParties({ q: req.query.q, limit: 20 });
    res.json(rows.map(({ id, name_en, name_bn }) => ({ id, name_en, name_bn })));
  }));
  app.get('/api/parties', authenticate, requirePermission('party', 'view'), wrap(async (req, res) => {
    const { q, limit, offset } = req.query;
    const rows = await party.listParties({ q, limit, offset });
    // Opening balances are money: hidden from users who may not see money.
    const money = req.user.is_admin || (req.user.permissions.party && req.user.permissions.party.can_see_money);
    res.json(money ? rows : rows.map(({ opening_receivable, opening_payable, opening_as_of, ...rest }) => rest));
  }));
  app.post('/api/parties', authenticate, requirePermission('party', 'create'), wrap(async (req, res) => {
    const { confirm, ...body } = req.body;
    res.status(201).json(await party.createParty(req.user, body, { confirm: confirm === true }));
  }));
  app.get('/api/parties/:id', authenticate, requirePermission('party', 'view'), wrap(async (req, res) => {
    res.json({ party: await party.getParty(Number(req.params.id)), history: await party.partyHistory(Number(req.params.id)) });
  }));
  app.put('/api/parties/:id', authenticate, requireEdit('party'), wrap(async (req, res) => {
    const { confirm, ...body } = req.body;
    res.json(await party.updateParty(req.user, Number(req.params.id), body, { confirm: confirm === true }));
  }));
  app.delete('/api/parties/:id', authenticate, requireAdmin, wrap(async (req, res) => {
    await party.deleteParty(req.user, Number(req.params.id), req.body && req.body.reason);
    res.status(204).end();
  }));

  // In production the built web app (web/dist) is served from the same address as the API.
  const dist = require('path').join(__dirname, '..', 'web', 'dist');
  if (require('fs').existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(require('path').join(dist, 'index.html')));
  }

  app.use((err, req, res, next) => {
    if (err.status) {
      const { status, message, ...rest } = err;
      return res.status(status).json({ error: message, ...rest });
    }
    console.error(err);
    res.status(500).json({ error: 'server error' });
  });
  return app;
}

module.exports = { createApp };
