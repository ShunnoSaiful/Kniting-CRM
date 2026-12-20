const { pool } = require('./db');

const round3 = (n) => Math.round(n * 1000) / 1000;

// Stat: every Yarn Received line, Yarn Return and Fabrics Delivery by Job in date order, with running totals.
// Nothing is stored; it reads the latest figures. Balance = Total R - returns so far - Total Delivery (kg against kg, as the client's sample).
// Extra and Stock go on a Job's last row: Extra = the closing Balance; Stock = fabrics produced + received back - delivered.
async function statReport({ q, job, party, buyer, order, program, from, to } = {}) {
  const params = [];
  let where = 'j.deleted_at IS NULL';
  const like = (v) => { params.push(`%${String(v).trim()}%`); return `$${params.length}`; };
  if (q) { const n = like(q); where += ` AND (j.job_id ILIKE ${n} OR p.name_en ILIKE ${n} OR p.name_bn ILIKE ${n} OR j.buyer ILIKE ${n} OR j.order_no ILIKE ${n} OR j.program_no ILIKE ${n})`; }
  if (job) where += ` AND j.job_id ILIKE ${like(job)}`;
  if (party) { const n = like(party); where += ` AND (p.name_en ILIKE ${n} OR p.name_bn ILIKE ${n})`; }
  if (buyer) where += ` AND j.buyer ILIKE ${like(buyer)}`;
  if (order) where += ` AND j.order_no ILIKE ${like(order)}`;
  if (program) where += ` AND j.program_no ILIKE ${like(program)}`;
  const jobs = (await pool.query(
    `SELECT j.id, j.job_id AS job_code, p.name_en AS party_name_en, p.name_bn AS party_name_bn, j.buyer, j.order_no, j.program_no, j.fabric_type,
            (SELECT string_agg(a.value, ', ' ORDER BY a.position) FROM job_attribute a WHERE a.job_id = j.id AND a.kind = 'm_dia') AS m_dia,
            (SELECT string_agg(a.value, ', ' ORDER BY a.position) FROM job_attribute a WHERE a.job_id = j.id AND a.kind = 'f_dia') AS f_dia,
            (SELECT string_agg(a.value, ', ' ORDER BY a.position) FROM job_attribute a WHERE a.job_id = j.id AND a.kind = 'f_gsm') AS gsm,
            (SELECT string_agg(a.value, ', ' ORDER BY a.position) FROM job_attribute a WHERE a.job_id = j.id AND a.kind = 'sl') AS sl,
            (SELECT string_agg(a.value, ', ' ORDER BY a.position) FROM job_attribute a WHERE a.job_id = j.id AND a.kind = 'color') AS color,
            j.supplier_challan_no
       FROM job j JOIN party p ON p.id = j.party_id WHERE ${where} ORDER BY j.job_seq`, params)).rows;
  if (!jobs.length) return { rows: [] };
  const ids = jobs.map((j) => j.id);
  const [recv, ret, del, made] = await Promise.all([
    pool.query(`SELECT l.job_id, to_char(j.received_date, 'YYYY-MM-DD') AS d, l.position AS pos, l.qty::float8 AS qty, l.count, l.brand, l.lot, l.bag_ctn, j.supplier_challan_no AS ch FROM job_yarn_line l JOIN job j ON j.id = l.job_id WHERE l.job_id = ANY($1)`, [ids]),
    pool.query(`SELECT m.job_id, to_char(c.doc_date, 'YYYY-MM-DD') AS d, m.id AS pos, m.delivery_qty::float8 AS qty, m.bag_ctn, c.challan_no AS ch FROM yarn_movement m JOIN challan c ON c.id = m.challan_id WHERE c.kind = 'yarn_return' AND c.deleted_at IS NULL AND m.job_id = ANY($1)`, [ids]),
    pool.query(`SELECT m.job_id, to_char(c.doc_date, 'YYYY-MM-DD') AS d, c.kind, m.id AS pos, m.qty::float8 AS qty, m.roll, coalesce(c.challan_no, c.external_challan_no) AS ch FROM fabrics_movement m JOIN challan c ON c.id = m.challan_id WHERE c.deleted_at IS NULL AND m.job_id = ANY($1)`, [ids]),
    pool.query(`SELECT job_id, sum(qty)::float8 AS qty FROM production_entry WHERE deleted_at IS NULL AND job_id = ANY($1) GROUP BY job_id`, [ids]),
  ]);
  const produced = new Map(made.rows.map((r) => [r.job_id, r.qty]));
  const ev = new Map(ids.map((id) => [id, []]));
  for (const r of recv.rows) ev.get(r.job_id).push({ d: r.d, order: 0, pos: r.pos, recvd: r.qty, ch: r.ch, count_brand: [r.count, r.brand].filter(Boolean).join(' '), lot: r.lot, bag: r.bag_ctn });
  for (const r of ret.rows) ev.get(r.job_id).push({ d: r.d, order: 1, pos: r.pos, ret: r.qty, ch: r.ch, bag: r.bag_ctn });
  for (const r of del.rows) if (r.kind === 'fabrics_delivery') ev.get(r.job_id).push({ d: r.d, order: 2, pos: r.pos, delivery: r.qty, ch: r.ch, bag: r.roll }); else ev.get(r.job_id).push({ d: r.d, order: 3, pos: r.pos, fabrics_in: r.qty });
  const rows = [];
  for (const job of jobs) {
    const list = ev.get(job.id).sort((a, b) => a.d.localeCompare(b.d) || a.order - b.order || a.pos - b.pos);
    let totalR = 0, totalRet = 0, totalDel = 0, fabricsIn = 0;
    const jobRows = list.map((e) => {
      totalR = round3(totalR + (e.recvd || 0)); totalRet = round3(totalRet + (e.ret || 0)); totalDel = round3(totalDel + (e.delivery || 0)); fabricsIn = round3(fabricsIn + (e.fabrics_in || 0));
      return { job_pk: job.id, job_code: job.job_code, party_name_en: job.party_name_en, party_name_bn: job.party_name_bn, date: e.d, ch_no: e.ch || null,
        buyer: job.buyer, order_no: job.order_no, count_brand: e.count_brand || null, lot: e.lot || null, fabric_type: job.fabric_type, m_dia: job.m_dia, f_dia: job.f_dia, gsm: job.gsm, sl: job.sl, color: job.color, bag_roll: e.bag || null,
        recvd: e.recvd ?? null, total_r: totalR, ret: e.ret ?? null, delivery: e.delivery ?? null, total_delivery: totalDel, balance: round3(totalR - totalRet - totalDel) };
    }).filter((r) => r.recvd !== null || r.ret !== null || r.delivery !== null || false);
    if (jobRows.length) {
      const last = jobRows[jobRows.length - 1];
      last.extra = last.balance;
      last.stock = round3((produced.get(job.id) || 0) + fabricsIn - totalDel);
    }
    rows.push(...jobRows);
  }
  const keep = rows.filter((r) => (!from || r.date >= from) && (!to || r.date <= to));
  // The Extra and Stock figures belong to the Job's last row, wherever the date filter cuts.
  const lastOf = new Map(); for (const r of rows) lastOf.set(r.job_pk, r);
  for (const r of keep) if (!r.extra && lastOf.get(r.job_pk) !== r) { delete r.extra; delete r.stock; }
  return { rows: keep };
}

module.exports = { statReport };
