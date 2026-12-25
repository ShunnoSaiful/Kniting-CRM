const { pool } = require('./db');
const httpError = (status, message) => Object.assign(new Error(message), { status });

async function listBills({ q, limit = 5000, offset = 0 } = {}) {
  const params = [];
  let where = '1=1';
  if (q) { params.push(q); where += ` AND (b.bill_no ILIKE '%' || $1 || '%' OR c.challan_no ILIKE '%' || $1 || '%' OR p.name_en ILIKE '%' || $1 || '%' OR p.name_bn ILIKE '%' || $1 || '%')`; }
  params.push(Math.min(Number(limit) || 5000, 5000), Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT b.id, b.bill_no, b.side, b.status, b.void_reason, to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date, c.challan_no, c.kind, p.name_en AS party_name_en, t.total::float8 AS total,
            (SELECT string_agg(DISTINCT j.buyer, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.buyer IS NOT NULL) AS buyer,
            (SELECT string_agg(DISTINCT j.order_no, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.order_no IS NOT NULL) AS order_no,
            (SELECT string_agg(DISTINCT j.fabric_type, ', ') FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = c.id AND j.fabric_type IS NOT NULL) AS fabric_type
       FROM bill b JOIN challan c ON c.id = b.challan_id JOIN party p ON p.id = b.party_id JOIN bill_total t ON t.bill_id = b.id
      WHERE ${where} ORDER BY b.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows;
}

async function getBill(id) {
  const { rows: [b] } = await pool.query(
    `SELECT b.id, b.bill_no, b.side, b.status, b.void_reason, c.id AS challan_id, c.challan_no, c.external_challan_no, c.kind, c.vehicle_no, c.remarks, c.received_by, c.receiver_contact,
            to_char(c.doc_date, 'YYYY-MM-DD') AS doc_date, to_char(b.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS bill_date, p.name_en AS party_name_en, p.address AS party_address, p.phone AS party_phone, t.total::float8 AS total
       FROM bill b JOIN challan c ON c.id = b.challan_id JOIN party p ON p.id = b.party_id JOIN bill_total t ON t.bill_id = b.id WHERE b.id = $1`, [id]);
  if (!b) throw httpError(404, 'bill not found');
  const { rows: lines } = await pool.query(
    `SELECT j.job_id AS job_code, j.buyer, j.order_no, j.fabric_type, m.qty::float8 AS qty, m.rate::float8 AS rate, round(m.rate * m.qty, 2)::float8 AS amount
       FROM fabrics_movement m JOIN job j ON j.id = m.job_id WHERE m.challan_id = $1 ORDER BY m.position`, [b.challan_id]);
  const { rows: waste } = await pool.query(
    `SELECT 'Wastage' AS job_code, NULL AS buyer, NULL AS order_no, w.description AS fabric_type, w.qty::float8 AS qty, w.rate::float8 AS rate, round(w.rate * w.qty, 2)::float8 AS amount
       FROM wastage_line w WHERE w.challan_id = $1 ORDER BY w.position`, [b.challan_id]);
  return { ...b, lines: [...lines, ...waste] };
}

module.exports = { listBills, getBill };
