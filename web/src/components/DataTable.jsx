import { useEffect, useState } from 'react';
import { useI18n } from '../i18n.jsx';

// columns: [{ key, label, num?, render?(row) }]. Money columns pass num so they right-align.
// rowActions(row) returns the buttons for the Actions column (View, Edit, Delete, Print).
export default function DataTable({ columns, rows, rowActions, empty, rowClass, pageSize = 50 }) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => { if (page > pages - 1) setPage(0); }, [rows.length, pages]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = rows.slice(page * pageSize, page * pageSize + pageSize);
  const cols = columns.filter(Boolean);
  return (
    <>
    <table>
      <thead>
        <tr>
          {cols.map((c) => <th key={c.key} className={c.num ? 'num' : undefined}>{c.label}</th>)}
          {rowActions && <th>{t('actions')}</th>}
        </tr>
      </thead>
      <tbody>
        {shown.map((r) => (
          <tr key={r.id} className={rowClass ? rowClass(r) : undefined}>
            {cols.map((c) => <td key={c.key} className={c.num ? 'num' : undefined}>{c.render ? c.render(r) : r[c.key]}</td>)}
            {rowActions && <td className="actions">{rowActions(r)}</td>}
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={cols.length + (rowActions ? 1 : 0)} className="muted">{empty ?? t('noRows')}</td></tr>}
      </tbody>
    </table>
    {rows.length > pageSize && (
      <div className="pager">
        <span>{page * pageSize + 1}–{Math.min(rows.length, (page + 1) * pageSize)} / {rows.length}</span>
        <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage(0)}>«</button>
        <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
        <span>{page + 1} / {pages}</span>
        <button type="button" className="secondary" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>›</button>
        <button type="button" className="secondary" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)}>»</button>
      </div>
    )}
    </>
  );
}
