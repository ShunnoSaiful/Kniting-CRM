import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useI18n } from '../i18n.jsx';

// Plain text of a cell, also when the column renders JSX (used by the filter and the sort).
const flat = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(flat).join(' ') : typeof v === 'object' ? flat(v.props?.children) : String(v));
const cellText = (c, r) => flat(c.render ? c.render(r) : r[c.key]).trim();
// columns: [{ key, label, num?, render?(row) }]. Money columns pass num so they right-align.
// rowActions(row) returns the buttons for the Actions column (View, Edit, Delete, Print).
export default function DataTable({ columns, rows, rowActions, empty, rowClass, pageSize = 50 }) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  const [hidden, setHidden] = useState(() => new Set());
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState(null); // { key, dir }
  const [panel, setPanel] = useState(null); // 'cols' | 'filter'
  const [menu, setMenu] = useState(null); // { id, x, y } of the open ⋮ menu
  const tbl = useRef(null);
  useEffect(() => {
    if (!menu) return undefined;
    const off = (e) => { if (!e.target.closest?.('.kebab-menu, .kebab')) setMenu(null); };
    const close = () => setMenu(null);
    document.addEventListener('mousedown', off); window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', off); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [menu]);
  const exportCsv = () => {
    const lines = [...tbl.current.querySelectorAll('tr')].map((tr) => [...tr.children].filter((c) => !c.classList.contains('actions') && c.tagName !== 'TH' || (c.tagName === 'TH' && c.textContent !== t('actions')))
      .map((c) => `"${c.innerText.replace(/\s+/g, ' ').trim().replace(/"/g, '""')}"`).join(','));
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'list.csv'; a.click(); URL.revokeObjectURL(url);
  };
  const allCols = columns.filter(Boolean);
  const cols = allCols.filter((c) => !hidden.has(c.key));
  const active = Object.entries(filters).filter(([, v]) => v);
  let list = rows;
  if (active.length) list = list.filter((r) => active.every(([k, v]) => cellText(allCols.find((c) => c.key === k), r).toLowerCase().includes(v.toLowerCase())));
  if (sort) {
    const col = allCols.find((c) => c.key === sort.key);
    const keyed = list.map((r) => [r, cellText(col, r)]);
    keyed.sort(([, x], [, y]) => {
      const nx = Number(x.replace(/,/g, '')), ny = Number(y.replace(/,/g, ''));
      const c = x !== '' && y !== '' && !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y, undefined, { numeric: true });
      return sort.dir === 'desc' ? -c : c;
    });
    list = keyed.map(([r]) => r);
  }
  const pages = Math.max(1, Math.ceil(list.length / pageSize));
  useEffect(() => { if (page > pages - 1) setPage(0); }, [list.length, pages]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = list.slice(page * pageSize, page * pageSize + pageSize);
  const toggleSort = (k) => setSort((s0) => (s0?.key !== k ? { key: k, dir: 'asc' } : s0.dir === 'asc' ? { key: k, dir: 'desc' } : null));
  return (
    <>
    <div className="tbl-tools no-print">
      <span className="grow" />
      <div className="tool-wrap">
        <button type="button" className={`t-text${active.length ? ' on' : ''}`} onClick={() => setPanel(panel === 'filter' ? null : 'filter')}>{t('tbFilter')}{active.length ? ` (${active.length})` : ''}</button>
        {panel === 'filter' && (
          <div className="tool-panel" onMouseLeave={() => setPanel(null)}>
            {allCols.filter((c) => !c.num || true).map((c) => (
              <label key={c.key}>{c.label}<input value={filters[c.key] || ''} onChange={(e) => { setFilters({ ...filters, [c.key]: e.target.value }); setPage(0); }} /></label>
            ))}
            <button type="button" className="secondary" onClick={() => setFilters({})}>{t('tbClear')}</button>
          </div>
        )}
      </div>
      <div className="tool-wrap">
        <button type="button" className="t-text" onClick={() => setPanel(panel === 'cols' ? null : 'cols')}>{t('tbColumns')}</button>
        {panel === 'cols' && (
          <div className="tool-panel" onMouseLeave={() => setPanel(null)}>
            {allCols.map((c) => (
              <label key={c.key} className="chk"><input type="checkbox" checked={!hidden.has(c.key)} onChange={() => setHidden((h) => { const n = new Set(h); if (n.has(c.key)) n.delete(c.key); else n.add(c.key); return n; })} />{c.label}</label>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="t-csv" title="CSV" aria-label="CSV" onClick={exportCsv}><Icon name="csv" size={16} /></button>
      <button type="button" className="t-print" title={t('print')} aria-label={t('print')} onClick={() => window.print()}><Icon name="printer" size={16} /></button>
    </div>
    <table ref={tbl}>
      <thead>
        <tr>
          {cols.map((c) => <th key={c.key} className={`sortable${c.num ? ' num' : ''}`} onClick={() => toggleSort(c.key)}>{c.label}<i className="sort-ar">{sort?.key === c.key ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</i></th>)}
          {rowActions && <th>{t('actions')}</th>}
        </tr>
      </thead>
      <tbody>
        {shown.map((r) => (
          <tr key={r.id} className={rowClass ? rowClass(r) : undefined}>
            {cols.map((c) => <td key={c.key} className={c.num ? 'num' : undefined}>{c.render ? c.render(r) : r[c.key]}</td>)}
            {rowActions && <td className="actions">
              <button type="button" className="kebab" aria-label={t('actions')} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu(menu?.id === r.id ? null : { id: r.id, x: Math.max(8, b.right - 160), y: b.bottom + 4 }); }}>⋮</button>
              {menu?.id === r.id && <div className="kebab-menu" style={{ left: menu.x, top: menu.y }} onClick={() => setMenu(null)}>{rowActions(r)}</div>}
            </td>}
          </tr>
        ))}
        {!list.length && <tr><td colSpan={cols.length + (rowActions ? 1 : 0)} className="muted">{empty ?? t('noRows')}</td></tr>}
      </tbody>
    </table>
    {list.length > pageSize && (
      <div className="pager">
        <span>{page * pageSize + 1}–{Math.min(list.length, (page + 1) * pageSize)} / {list.length}</span>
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
