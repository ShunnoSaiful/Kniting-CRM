// On phones, plain tables (not the DataTable, which does its own cards) become one card per row.
// A table is eligible when it has one header row and every body row has one cell per header.
function prepare(table) {
  if (table.closest('.dt') || table.classList.contains('lines') || table.classList.contains('no-cards') || table.closest('.modal, .print-only, .doc, .mantine-Popover-dropdown')) return;
  const heads = [...table.querySelectorAll('thead tr:last-child th')];
  const rows = [...table.querySelectorAll('tbody tr')];
  const ok = heads.length > 1 && table.querySelectorAll('thead tr').length === 1 && rows.length > 0 && rows.every((r) => r.children.length === heads.length && ![...r.children].some((c) => c.colSpan > 1));
  if (!ok) { table.classList.remove('cards'); return; }
  const labels = heads.map((h) => h.textContent.trim());
  for (const r of rows) [...r.children].forEach((c, i) => { if (c.getAttribute('data-label') == null) c.setAttribute('data-label', labels[i] || ''); });
  table.classList.add('cards');
}

export function watchTables(root = document.body) {
  let t = 0;
  const run = () => { t = 0; root.querySelectorAll('table').forEach(prepare); };
  const mo = new MutationObserver(() => { if (!t) t = window.setTimeout(run, 120); });
  mo.observe(root, { childList: true, subtree: true });
  run();
  return () => mo.disconnect();
}
