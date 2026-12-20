// Audit rows are written with the same client as the change, so a rolled-back save leaves no audit row.

async function writeAudit(client, { userId, table, rowId, action, oldValues = null, newValues = null, reason = null }) {
  await client.query(
    `INSERT INTO audit_log (user_id, table_name, row_id, action, old_values, new_values, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [userId ?? null, table, rowId, action, oldValues, newValues, reason]
  );
}

// Only the fields that changed, for the View screen's struck-through old value.
function diff(before, after) {
  const oldValues = {};
  const newValues = {};
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      oldValues[key] = before[key];
      newValues[key] = after[key];
    }
  }
  return { oldValues, newValues, changed: Object.keys(newValues).length > 0 };
}

module.exports = { writeAudit, diff };
