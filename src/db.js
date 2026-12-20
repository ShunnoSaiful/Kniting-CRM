const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://yfms:yfms@localhost:5432/yfms',
  max: 20,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

// Runs fn(client) inside one transaction. Anything fn writes, including its audit rows, commits or
// rolls back together.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
module.exports = { pool, tx };
try {
  const u = new URL(process.env.DATABASE_URL || '');
  console.log('DB host:', u.hostname, '| port:', u.port, '| user:', u.username, '| db:', u.pathname);
} catch (e) {
  console.log('DATABASE_URL is not a valid URL, starts with:', (process.env.DATABASE_URL || '').slice(0, 15));
}
