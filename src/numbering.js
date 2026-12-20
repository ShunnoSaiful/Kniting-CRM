// Job, Challan and Bill numbers come from one locked counter table.
// Challan and Bill serials restart every month. The month is the day the record was first entered,
// in Bangladesh time (Asia/Dhaka), whatever time zone the server runs in.

const dhakaParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  year: '2-digit',
  month: '2-digit',
});

// 'YYMM' for a date, in Asia/Dhaka.
function monthPeriod(date = new Date()) {
  const parts = Object.fromEntries(dhakaParts.formatToParts(date).map((p) => [p.type, p.value]));
  return parts.year + parts.month;
}

// Takes the next serial for a series and period. The upsert locks the counter row until the caller's
// transaction ends, so parallel saves queue up and each gets a different number.
async function nextSerial(client, series, period) {
  const { rows } = await client.query(
    `INSERT INTO counter (series, period, last_value) VALUES ($1, $2, 1)
     ON CONFLICT (series, period) DO UPDATE SET last_value = counter.last_value + 1
     RETURNING last_value`,
    [series, period]
  );
  return rows[0].last_value;
}

// A001 .. A999, B001 .. Z999, then AA001, like spreadsheet column letters.
function formatJobId(n) {
  let letterIndex = Math.floor((n - 1) / 999); // 0 = A
  const serial = ((n - 1) % 999) + 1;
  let letters = '';
  letterIndex += 1;
  while (letterIndex > 0) {
    const rem = (letterIndex - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    letterIndex = Math.floor((letterIndex - 1) / 26);
  }
  return letters + String(serial).padStart(3, '0');
}

// Serials are three digits and widen past 999 instead of wrapping.
const pad = (n) => String(n).padStart(3, '0');

async function nextJobId(client) {
  return formatJobId(await nextSerial(client, 'job', ''));
}

async function nextChallanNo(client, enteredAt = new Date()) {
  const period = monthPeriod(enteredAt);
  return `CN-${period}${pad(await nextSerial(client, 'challan', period))}`;
}

// What the next challan number will be, without taking it. Only a preview: someone else may save first.
async function peekChallanNo(client, at = new Date()) {
  const period = monthPeriod(at);
  const { rows } = await client.query(`SELECT last_value FROM counter WHERE series = 'challan' AND period = $1`, [period]);
  return `CN-${period}${pad((rows[0] ? rows[0].last_value : 0) + 1)}`;
}

async function nextBillId(client, enteredAt = new Date()) {
  const period = monthPeriod(enteredAt);
  return `BN-${period}${pad(await nextSerial(client, 'bill', period))}`;
}

// One Gate Pass per challan, same monthly style: GP-YYMM###.
async function nextGatePassNo(client, enteredAt = new Date()) {
  const period = monthPeriod(enteredAt);
  return `GP-${period}${pad(await nextSerial(client, 'gatepass', period))}`;
}

// Debit Voucher numbers run 001, 002, 003 ... without ever restarting (widening past 999).
async function nextVoucherNo(client) {
  return pad(await nextSerial(client, 'voucher', ''));
}

module.exports = { nextGatePassNo, nextVoucherNo, monthPeriod, nextSerial, formatJobId, nextJobId, nextChallanNo, peekChallanNo, nextBillId };
