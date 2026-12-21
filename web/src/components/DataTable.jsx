import { PrintGate } from '../lib/perm.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import Icon from './Icon.jsx';
import { Inp, DateField } from './Inputs.jsx';
import { Children, cloneElement, isValidElement } from 'react';
import { useI18n } from '../i18n.jsx';

// Plain text of a cell, also when the column renders JSX (used by the filter and the sort).
const flat = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(flat).join(' ') : typeof v === 'object' ? flat(v.props?.children) : String(v));
// "1,234.50" sorts as a number; everything else sorts as text with numbers inside compared by value.
const textOrNumber = (a, b, id) => {
  const x = a.getValue(id), y = b.getValue(id);
  const nx = Number(x.replace(/,/g, '')), ny = Number(y.replace(/,/g, ''));
  return x !== '' && y !== '' && !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y, undefined, { numeric: true });
};

const BN = '০১২৩৪৫৬৭৮৯';
const toNum = (v) => { const n = Number(String(v).replace(/[০-৯]/g, (d) => BN.indexOf(d)).replace(/[,৳\s]|kg/gi, '')); return Number.isNaN(n) ? null : n; };
// Dates in cells: 2026-12-15, 15/12/2026 or 15-12-2026 -> 2026-12-15
const toIso = (v) => {
  const x = String(v).replace(/[০-৯]/g, (d) => BN.indexOf(d)).trim();
  let m = x.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = x.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};
// Money rates, averages and counts of things are not worth adding up.
const NO_TOTAL = /rate|price|avg|percent|_no$|^no$|serial|\bid$|balance|stock/i;
const ICONS = [[/edit|বদল|সম্পাদ/i, 'edit'], [/delete|মুছ/i, 'trash'], [/print|প্রিন্ট/i, 'printer'], [/view|দেখ/i, 'eye'], [/approv|অনুমোদ/i, 'check'], [/clear|পরিশোধ/i, 'check']];
// Row action buttons get a small icon in front of the words.
function withIcons(node) {
  return Children.map(node, (el) => {
    if (!isValidElement(el)) return el;
    if (el.type === 'button') {
      const txt = flat(el.props.children);
      const hit = ICONS.find(([re]) => re.test(txt));
      return cloneElement(el, { title: txt, className: `${el.props.className || ''} with-ic` }, <Icon name={hit ? hit[1] : 'dot'} size={15} />, <span>{el.props.children}</span>);
    }
    return el.props?.children ? cloneElement(el, {}, withIcons(el.props.children)) : el;
  });
}

// columns: [{ key, label, num?, render?(row) }]. Money columns pass num so they right-align.
// rowActions(row) returns the buttons for the Actions column (View, Edit, Delete, Print).
// Built on TanStack Table: sorting, per-column filter, column chooser and paging all come from it.
export default function DataTable({ columns, rows, rowActions, empty, rowClass, pageSize = 50 }) {
  const { t } = useI18n();
  const allCols = columns.filter(Boolean);
  const latest = useRef(allCols);
  latest.current = allCols;
  const sig = allCols.map((c) => `${c.key}:${typeof c.label === 'string' ? c.label : ''}`).join('|');
  const defs = useMemo(() => latest.current.map((c) => ({
    id: c.key,
    header: c.label,
    accessorFn: (r) => { const col = latest.current.find((x) => x.key === c.key) || c; return flat(col.render ? col.render(r) : r[c.key]).trim(); },
    cell: ({ row }) => { const col = latest.current.find((x) => x.key === c.key) || c; return col.render ? col.render(row.original) : row.original[c.key]; },
    sortingFn: textOrNumber,
    filterFn: 'includesString',
    meta: { num: !!c.num },
  })), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sorting, setSorting] = useState([]);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [columnFilters, setColumnFilters] = useState([]);
  const [columnVisibility, setColumnVisibility] = useState({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
  const dateKey = useMemo(() => {
    for (const c of latest.current) {
      for (const r of rows.slice(0, 20)) { const v = flat(c.render ? c.render(r) : r[c.key]).trim(); if (v && toIso(v)) return c.key; }
    }
    return null;
  }, [rows, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    if (!dateKey || (!from && !to)) return rows;
    const col = latest.current.find((x) => x.key === dateKey);
    return rows.filter((r) => { const d = toIso(flat(col.render ? col.render(r) : r[dateKey])); return d && (!from || d >= from) && (!to || d <= to); });
  }, [rows, dateKey, from, to]);
  const table = useReactTable({
    data: shown, columns: defs, state: { sorting, globalFilter: search, columnFilters, columnVisibility, pagination },
    onSortingChange: setSorting, onGlobalFilterChange: setSearch, globalFilterFn: 'includesString', onColumnFiltersChange: setColumnFilters, onColumnVisibilityChange: setColumnVisibility, onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(), getPaginationRowModel: getPaginationRowModel(),
    getRowId: (r, i) => String(r.id ?? i), autoResetPageIndex: false,
  });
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
  const total = table.getFilteredRowModel().rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pagination.pageIndex, pages - 1);
  useEffect(() => { if (pagination.pageIndex > pages - 1) setPagination((p) => ({ ...p, pageIndex: 0 })); }, [pages, pagination.pageIndex]);
  const goto = (i) => setPagination((p) => ({ ...p, pageIndex: i }));
  const exportCsv = () => {
    const lines = [...tbl.current.querySelectorAll('tr')].map((tr) => [...tr.children].filter((c) => !c.classList.contains('actions') && c.tagName !== 'TH' || (c.tagName === 'TH' && c.textContent !== t('actions')))
      .map((c) => `"${c.innerText.replace(/\s+/g, ' ').trim().replace(/"/g, '""')}"`).join(','));
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'list.csv'; a.click(); URL.revokeObjectURL(url);
  };
  const visible = table.getVisibleLeafColumns();
  const listId = useMemo(() => `dt-${Math.random().toString(36).slice(2, 8)}`, []);
  const suggestions = useMemo(() => {
    const set = new Set();
    for (const r of rows) {
      for (const c of latest.current) {
        if (c.num) continue;
        const v = flat(c.render ? c.render(r) : r[c.key]).trim();
        if (v && v.length <= 40 && !toIso(v)) set.add(v);
        if (set.size >= 400) return [...set];
      }
    }
    return [...set];
  }, [rows, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = useMemo(() => visible.map((c, i) => {
    const colDef = latest.current.find((x) => x.key === c.id);
    if (!colDef?.num || NO_TOTAL.test(c.id)) return i === 0 ? null : undefined;
    let sum = 0, any = false;
    for (const r of table.getFilteredRowModel().rows) { const n = toNum(r.getValue(c.id)); if (n != null) { sum += n; any = true; } }
    return any ? Math.round(sum * 1000) / 1000 : undefined;
  }), [visible, table.getFilteredRowModel().rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasTotals = totals.some((v) => typeof v === 'number');
  const activeFilters = columnFilters.filter((f) => f.value).length;
  return (
    <>
    <div className="tbl-tools no-print">
      <Inp className="t-search" size="xs" list={listId} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('tbSearch')} aria-label={t('tbSearch')} />
      <datalist id={listId}>{suggestions.map((v) => <option key={v} value={v} />)}</datalist>
      {dateKey && <><DateField size="xs" label={t('tbFrom')} value={from} onChange={(e) => setFrom(e.target.value)} /><DateField size="xs" label={t('tbTo')} value={to} onChange={(e) => setTo(e.target.value)} />{(from || to) && <button type="button" className="t-text" onClick={() => { setFrom(''); setTo(''); }}>{t('tbClear')}</button>}</>}
      <span className="grow" />
      <div className="tool-wrap">
        <button type="button" className={`t-text${activeFilters ? ' on' : ''}`} onClick={() => setPanel(panel === 'filter' ? null : 'filter')}>{t('tbFilter')}{activeFilters ? ` (${activeFilters})` : ''}</button>
        {panel === 'filter' && (
          <div className="tool-panel" onMouseLeave={() => setPanel(null)}>
            {table.getAllLeafColumns().map((c) => (
              <Inp key={c.id} label={typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id} size="xs" value={c.getFilterValue() ?? ''} onChange={(e) => c.setFilterValue(e.target.value || undefined)} />
            ))}
            <button type="button" className="secondary" onClick={() => setColumnFilters([])}>{t('tbClear')}</button>
          </div>
        )}
      </div>
      <div className="tool-wrap">
        <button type="button" className="t-text" onClick={() => setPanel(panel === 'cols' ? null : 'cols')}>{t('tbColumns')}</button>
        {panel === 'cols' && (
          <div className="tool-panel" onMouseLeave={() => setPanel(null)}>
            {table.getAllLeafColumns().map((c) => (
              <label key={c.id} className="chk"><input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />{c.columnDef.header}</label>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="t-csv" title="CSV" aria-label="CSV" onClick={exportCsv}><Icon name="csv" size={16} /></button>
      <PrintGate><button type="button" className="t-print" title={t('print')} aria-label={t('print')} onClick={() => window.print()}><Icon name="printer" size={16} /></button></PrintGate>
    </div>
    <table ref={tbl}>
      <thead>
        {table.getHeaderGroups().map((hg) => (
          <tr key={hg.id}>
            {hg.headers.map((h) => {
              const s = h.column.getIsSorted();
              return (
                <th key={h.id} className={`sortable${h.column.columnDef.meta?.num ? ' num' : ''}`} onClick={h.column.getToggleSortingHandler()}>
                  {flexRender(h.column.columnDef.header, h.getContext())}<i className="sort-ar">{s === 'asc' ? '▲' : s === 'desc' ? '▼' : '↕'}</i>
                </th>
              );
            })}
            {rowActions && <th>{t('actions')}</th>}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => {
          const r = row.original;
          return (
            <tr key={row.id} className={rowClass ? rowClass(r) : undefined}>
              {row.getVisibleCells().map((cell) => <td key={cell.id} className={cell.column.columnDef.meta?.num ? 'num' : undefined}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
              {rowActions && <td className="actions">
                <button type="button" className="kebab" aria-label={t('actions')} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu(menu?.id === row.id ? null : { id: row.id, x: Math.max(8, b.right - 160), y: b.bottom + 4 }); }}>⋮</button>
                {menu?.id === row.id && <div className="kebab-menu" style={{ left: menu.x, top: menu.y }} onClick={() => setMenu(null)}>{withIcons(rowActions(r))}</div>}
              </td>}
            </tr>
          );
        })}
        {!total && <tr><td colSpan={visible.length + (rowActions ? 1 : 0)} className="muted">{empty ?? t('noRows')}</td></tr>}
      </tbody>
      {hasTotals && total > 0 && (
        <tfoot>
          <tr className="total-row">
            {visible.map((c, i) => <td key={c.id} className={c.columnDef.meta?.num ? 'num' : undefined}>{i === 0 ? t('total') : typeof totals[i] === 'number' ? totals[i].toLocaleString('en-US', { maximumFractionDigits: 3 }) : ''}</td>)}
            {rowActions && <td />}
          </tr>
        </tfoot>
      )}
    </table>
    {total > pageSize && (
      <div className="pager">
        <span>{page * pageSize + 1}–{Math.min(total, (page + 1) * pageSize)} / {total}</span>
        <button type="button" className="secondary" disabled={page === 0} onClick={() => goto(0)}>«</button>
        <button type="button" className="secondary" disabled={page === 0} onClick={() => goto(page - 1)}>‹</button>
        <span>{page + 1} / {pages}</span>
        <button type="button" className="secondary" disabled={page >= pages - 1} onClick={() => goto(page + 1)}>›</button>
        <button type="button" className="secondary" disabled={page >= pages - 1} onClick={() => goto(pages - 1)}>»</button>
      </div>
    )}
    </>
  );
}
