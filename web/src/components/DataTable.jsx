import { PrintGate } from '../lib/perm.jsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import Icon from './Icon.jsx';
import { Inp, DateField } from './Inputs.jsx';
import { Children, cloneElement, isValidElement } from 'react';
import { useMediaQuery } from '@mantine/hooks';
import { useI18n } from '../i18n.jsx';
import { queryClient } from '../queryClient.js';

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


const DENSITY = ['compact', 'normal', 'comfortable'];
const loadJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// Small drop-down that closes when you click outside it.
function Pop({ button, children, cls = '', align = 'left' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className={`dt-pop ${cls}`} ref={ref}>
      {button(open, () => setOpen(!open))}
      {open && <div className={`dt-menu ${align}`}>{typeof children === 'function' ? children(() => setOpen(false)) : children}</div>}
    </div>
  );
}

// columns: [{ key, label, num?, render?(row) }]. Money columns pass num so they right-align.
// rowActions(row) returns the buttons for the Actions column (View, Edit, Delete, Print).
// quick: [{ key, label, test(row) }] adds "All 77 | Active 27 ..." chips with counts above the table.
// Built on TanStack Table: sorting, per-column filter, column chooser, selection and paging come from it.
export default function DataTable({ columns, rows, rowActions, empty, rowClass, pageSize = 25, quick, id: tableId }) {
  const { t } = useI18n();
  const phone = useMediaQuery('(max-width: 760px)');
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
  const storeKey = `dt:${tableId || window.location.pathname}`;
  const [sorting, setSorting] = useState([]);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [columnFilters, setColumnFilters] = useState([]);
  const [columnVisibility, setColumnVisibility] = useState({});
  const [rowSelection, setRowSelection] = useState({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
  const [quickKey, setQuickKey] = useState('all');
  const [density, setDensity] = useState(() => loadJson('dt:density', 'normal'));
  const [full, setFull] = useState(false);
  const [views, setViews] = useState(() => loadJson(`${storeKey}:views`, []));
  const [viewName, setViewName] = useState('');
  const [stamp, setStamp] = useState(() => new Date());
  const searchRef = useRef(null);
  const dateKey = useMemo(() => {
    for (const c of latest.current) {
      for (const r of rows.slice(0, 20)) { const v = flat(c.render ? c.render(r) : r[c.key]).trim(); if (v && toIso(v)) return c.key; }
    }
    return null;
  }, [rows, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const quickCounts = useMemo(() => (quick || []).map((q) => rows.filter(q.test).length), [rows, quick]);
  const shown = useMemo(() => {
    let out = rows;
    const q = quick?.find((x) => x.key === quickKey);
    if (q) out = out.filter(q.test);
    if (dateKey && (from || to)) {
      const col = latest.current.find((x) => x.key === dateKey);
      out = out.filter((r) => { const d = toIso(flat(col.render ? col.render(r) : r[dateKey])); return d && (!from || d >= from) && (!to || d <= to); });
    }
    return out;
  }, [rows, dateKey, from, to, quick, quickKey]);
  const table = useReactTable({
    data: shown, columns: defs, state: { sorting, globalFilter: search, columnFilters, columnVisibility, pagination, rowSelection },
    onSortingChange: setSorting, onGlobalFilterChange: setSearch, globalFilterFn: 'includesString', onColumnFiltersChange: setColumnFilters, onColumnVisibilityChange: setColumnVisibility, onPaginationChange: setPagination, onRowSelectionChange: setRowSelection,
    enableRowSelection: true,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(), getPaginationRowModel: getPaginationRowModel(),
    getRowId: (r, i) => String(r.id ?? i), autoResetPageIndex: false,
  });
  const [menu, setMenu] = useState(null); // { id, x, y } of the open ⋮ menu (rows with many actions)
  const tbl = useRef(null);
  useEffect(() => {
    if (!menu) return undefined;
    const off = (e) => { if (!e.target.closest?.('.kebab-menu, .kebab')) setMenu(null); };
    const close = () => setMenu(null);
    document.addEventListener('mousedown', off); window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', off); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [menu]);
  // Ctrl/⌘ + K jumps to the search box; Esc leaves full screen.
  useEffect(() => {
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === 'Escape' && full) setFull(false);
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [full]);
  const size = pagination.pageSize;
  const total = table.getFilteredRowModel().rows.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pagination.pageIndex, pages - 1);
  useEffect(() => { if (pagination.pageIndex > pages - 1) setPagination((p) => ({ ...p, pageIndex: 0 })); }, [pages, pagination.pageIndex]);
  const goto = (i) => setPagination((p) => ({ ...p, pageIndex: i }));
  const pageRows = table.getRowModel().rows;
  const chosen = Object.keys(rowSelection).length;

  const exportCsv = (onlyChosen) => {
    const cols = table.getVisibleLeafColumns();
    const src = onlyChosen ? table.getSelectedRowModel().rows : table.getFilteredRowModel().rows;
    const esc = (v) => `"${String(v ?? '').replace(/\s+/g, ' ').trim().replace(/"/g, '""')}"`;
    const lines = [cols.map((c) => esc(typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id)).join(','), ...src.map((r) => cols.map((c) => esc(r.getValue(c.id))).join(','))];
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
  const label = (c) => (typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id);
  const activeFilters = columnFilters.filter((f) => f.value).length;
  const anyActive = !!(search || from || to || activeFilters);
  const clearAll = () => { setSearch(''); setFrom(''); setTo(''); setColumnFilters([]); setSorting([]); setQuickKey('all'); goto(0); };
  const refresh = () => { queryClient.invalidateQueries(); setStamp(new Date()); };
  const hhmm = stamp.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' });

  // views: the search, filters, sort, columns, quick chip and date range under a name, kept in this browser
  const saveView = () => {
    const name = viewName.trim(); if (!name) return;
    const next = [...views.filter((v) => v.name !== name), { name, search, from, to, columnFilters, sorting, columnVisibility, quickKey, density }];
    setViews(next); saveJson(`${storeKey}:views`, next); setViewName('');
  };
  const applyView = (v) => { setSearch(v.search || ''); setFrom(v.from || ''); setTo(v.to || ''); setColumnFilters(v.columnFilters || []); setSorting(v.sorting || []); setColumnVisibility(v.columnVisibility || {}); setQuickKey(v.quickKey || 'all'); if (v.density) setDensity(v.density); goto(0); };
  const dropView = (name) => { const next = views.filter((v) => v.name !== name); setViews(next); saveJson(`${storeKey}:views`, next); };
  const setDens = (d) => { setDensity(d); saveJson('dt:density', d); };

  // Export menu lives in the page title row, next to the Add button.
  const [slot, setSlot] = useState(null);
  useLayoutEffect(() => { setSlot(document.getElementById('head-export')); }, []);
  const exportMenu = slot && createPortal(
    <Pop cls="dt-export" align="right" button={(open, toggle) => <button type="button" className="secondary with-caret" onClick={toggle} aria-expanded={open}><Icon name="csv" size={16} />{t('tbExport')}<Icon name="chevron" size={12} /></button>}>
      {(close) => (
        <>
          <button type="button" onClick={() => { exportCsv(false); close(); }}><Icon name="csv" size={15} />CSV ({total})</button>
          {chosen > 0 && <button type="button" onClick={() => { exportCsv(true); close(); }}><Icon name="csv" size={15} />CSV — {t('tbSelected')} ({chosen})</button>}
          <PrintGate><button type="button" onClick={() => { window.print(); close(); }}><Icon name="printer" size={15} />{t('print')}</button></PrintGate>
        </>
      )}
    </Pop>, slot);

  const numbered = (() => {
    const out = []; const near = new Set([0, pages - 1, page - 1, page, page + 1].filter((n) => n >= 0 && n < pages));
    let last = -1; [...near].sort((a, b) => a - b).forEach((n) => { if (n - last > 1) out.push('…' + n); out.push(n); last = n; });
    return out;
  })();
  const rowActs = (r) => (rowActions ? Children.toArray(withIcons(rowActions(r))) : []);

  const sortPop = (
        <Pop cls="dt-sort" align="right" button={(open, toggle) => <button type="button" className="t-text on-line" onClick={toggle}><Icon name="sort" size={15} />{t('tbSort')}{sorting[0] ? `: ${label(table.getColumn(sorting[0].id) || { columnDef: {}, id: sorting[0].id })}` : ''}<Icon name="chevron" size={12} /></button>}>
            {(close) => (
              <>
                <div className="dt-menu-h">{t('tbSortBy')}</div>
                {table.getAllLeafColumns().filter((c) => c.getIsVisible()).map((c) => {
                  const cur = sorting[0]?.id === c.id ? (sorting[0].desc ? 'desc' : 'asc') : '';
                  return <button key={c.id} type="button" className={cur ? 'on' : ''} onClick={() => { setSorting([{ id: c.id, desc: cur === 'asc' }]); close(); }}>{label(c)}<i>{cur === 'asc' ? '↑' : cur === 'desc' ? '↓' : ''}</i></button>;
                })}
                {sorting.length > 0 && <button type="button" onClick={() => { setSorting([]); close(); }}>{t('tbClear')}</button>}
              </>
            )}
          </Pop>
  );
  return (
    <div className={`dt${full ? ' full' : ''}`} data-density={density}>
      {exportMenu}
      <div className="tbl-tools no-print">
        <div className="dt-search">
          <Icon name="search" size={16} />
          <input ref={searchRef} list={listId} value={search} onChange={(e) => { setSearch(e.target.value); goto(0); }} placeholder={t('tbSearch')} aria-label={t('tbSearch')} />
          <kbd>Ctrl K</kbd>
        </div>
        <datalist id={listId}>{suggestions.map((v) => <option key={v} value={v} />)}</datalist>
        <Pop cls="dt-views" button={(open, toggle) => <button type="button" className="t-text" onClick={toggle}><Icon name="bookmark" size={15} />{t('tbViews')}<Icon name="chevron" size={12} /></button>}>
          <div className="dt-menu-h">{t('tbViews')}</div>
          {views.length === 0 && <div className="dt-none">{t('tbNoViews')}</div>}
          {views.map((v) => (
            <div key={v.name} className="dt-view"><button type="button" onClick={() => applyView(v)}>{v.name}</button><button type="button" className="x" aria-label={t('delete')} onClick={() => dropView(v.name)}>×</button></div>
          ))}
          <div className="dt-save">
            <input value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder={t('tbViewName')} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveView(); } }} />
            <button type="button" onClick={saveView} disabled={!viewName.trim()}>{t('save')}</button>
          </div>
        </Pop>
        <Pop cls="dt-filters" button={(open, toggle) => <button type="button" className={`t-text${activeFilters ? ' on' : ''}`} onClick={toggle}><Icon name="filter" size={15} />{t('tbFilter')}{activeFilters ? <b className="dt-badge">{activeFilters}</b> : null}<Icon name="chevron" size={12} /></button>}>
          <div className="dt-menu-h">{t('tbFilter')}</div>
          <div className="dt-filter-grid">
            {dateKey && <><DateField size="xs" label={t('tbFrom')} value={from} onChange={(e) => { setFrom(e.target.value); goto(0); }} /><DateField size="xs" label={t('tbTo')} value={to} onChange={(e) => { setTo(e.target.value); goto(0); }} /></>}
            {table.getAllLeafColumns().map((c) => (
              <Inp key={c.id} label={label(c)} size="xs" value={c.getFilterValue() ?? ''} onChange={(e) => { c.setFilterValue(e.target.value || undefined); goto(0); }} />
            ))}
          </div>
          <button type="button" className="secondary" onClick={clearAll}>{t('tbClear')}</button>
        </Pop>
        <Pop cls="dt-cols" button={(open, toggle) => <button type="button" className="t-text" onClick={toggle}><Icon name="columns" size={15} />{t('tbColumns')}<Icon name="chevron" size={12} /></button>}>
          <div className="dt-menu-h">{t('tbColumns')}</div>
          {table.getAllLeafColumns().map((c) => (
            <label key={c.id} className="chk"><input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />{label(c)}</label>
          ))}
        </Pop>
        {phone && sortPop}
        <span className="grow" />
        <div className="dt-seg" role="group" aria-label={t('tbDensity')}>
          {DENSITY.map((d, n) => <button key={d} type="button" className={density === d ? 'on' : ''} title={t(`tbD_${d}`)} aria-label={t(`tbD_${d}`)} aria-pressed={density === d} onClick={() => setDens(d)}><i className={`dens dens-${n}`} /></button>)}
        </div>
        <button type="button" className="t-csv" title={t('tbRefresh')} aria-label={t('tbRefresh')} onClick={refresh}><Icon name="refresh" size={16} /></button>
        <button type="button" className="t-csv" title={t('tbFullscreen')} aria-label={t('tbFullscreen')} onClick={() => setFull(!full)}><Icon name={full ? 'shrink' : 'expand'} size={16} /></button>
      </div>

      {(quick?.length > 0 || sorting.length >= 0) && (
        <div className="dt-quick no-print">
          {quick?.length > 0 && <span className="dt-quick-l">{t('tbQuick')}</span>}
          {quick?.length > 0 && [{ key: 'all', label: t('tbAll') }, ...quick].map((q, i) => (
            <button key={q.key} type="button" className={`chip${quickKey === q.key ? ' on' : ''}`} onClick={() => { setQuickKey(q.key); goto(0); }}>{q.label}<b>{i === 0 ? rows.length : quickCounts[i - 1]}</b></button>
          ))}
          <span className="grow" />
          {!phone && sortPop}
        </div>
      )}

      {anyActive && (
        <div className="dt-chips no-print">
          {search && <span className="fchip">{t('tbSearch').replace('...', '')}: {search}<button type="button" aria-label={t('tbClear')} onClick={() => setSearch('')}>×</button></span>}
          {(from || to) && <span className="fchip">{dateKey ? '' : ''}{t('tbFrom')} {from || '…'} → {to || '…'}<button type="button" aria-label={t('tbClear')} onClick={() => { setFrom(''); setTo(''); }}>×</button></span>}
          {columnFilters.filter((f) => f.value).map((f) => <span key={f.id} className="fchip">{label(table.getColumn(f.id) || { columnDef: {}, id: f.id })}: {String(f.value)}<button type="button" aria-label={t('tbClear')} onClick={() => setColumnFilters(columnFilters.filter((x) => x.id !== f.id))}>×</button></span>)}
          <button type="button" className="link" onClick={clearAll}>{t('tbClearAll')}</button>
        </div>
      )}

      {chosen > 0 && (
        <div className="dt-bulk no-print">
          <strong>{chosen} {t('tbSelected')}</strong>
          <button type="button" className="secondary" onClick={() => exportCsv(true)}><Icon name="csv" size={15} />CSV</button>
          <button type="button" className="link" onClick={() => setRowSelection({})}>{t('tbClear')}</button>
        </div>
      )}

      <div className="dt-scroll">
        <table ref={tbl}>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                <th className="sel no-print"><input type="checkbox" aria-label={t('tbSelectAll')} checked={table.getIsAllPageRowsSelected()} ref={(el) => { if (el) el.indeterminate = table.getIsSomePageRowsSelected(); }} onChange={table.getToggleAllPageRowsSelectedHandler()} /></th>
                {hg.headers.map((h) => {
                  const s = h.column.getIsSorted();
                  return (
                    <th key={h.id} className={`sortable${h.column.columnDef.meta?.num ? ' num' : ''}`} onClick={h.column.getToggleSortingHandler()}>
                      {flexRender(h.column.columnDef.header, h.getContext())}<i className="sort-ar">{s === 'asc' ? '▲' : s === 'desc' ? '▼' : '↕'}</i>
                    </th>
                  );
                })}
                {rowActions && <th className="actions-h">{t('actions')}</th>}
              </tr>
            ))}
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const r = row.original;
              const acts = rowActs(r);
              const inline = acts.length > 0 && acts.length <= 5;
              return (
                <tr key={row.id} className={`${rowClass ? rowClass(r) || '' : ''}${row.getIsSelected() ? ' picked' : ''}`}>
                  <td className="sel no-print" data-label=""><input type="checkbox" aria-label={t('tbSelectRow')} checked={row.getIsSelected()} onChange={row.getToggleSelectedHandler()} /></td>
                  {row.getVisibleCells().map((cell) => <td key={cell.id} data-label={label(cell.column)} className={cell.column.columnDef.meta?.num ? 'num' : undefined}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
                  {rowActions && (
                    <td className="actions" data-label="">
                      {inline ? <div className="row-acts">{acts}</div> : acts.length > 0 && (
                        <>
                          <button type="button" className="kebab" aria-label={t('actions')} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu(menu?.id === row.id ? null : { id: row.id, x: Math.max(8, Math.min(window.innerWidth - 176, b.right - 168)), y: b.bottom + 4 }); }}>⋮</button>
                          {menu?.id === row.id && <div className="kebab-menu" style={{ left: menu.x, top: menu.y }} onClick={() => setMenu(null)}>{acts}</div>}
                        </>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
            {!total && <tr className="empty-row"><td colSpan={visible.length + (rowActions ? 2 : 1)} className="muted">{empty ?? t('noRows')}</td></tr>}
          </tbody>
          {hasTotals && total > 0 && (
            <tfoot>
              <tr className="total-row">
                <td className="sel no-print" />
                {visible.map((c, i) => <td key={c.id} className={c.columnDef.meta?.num ? 'num' : undefined}>{i === 0 ? t('total') : typeof totals[i] === 'number' ? totals[i].toLocaleString('en-US', { maximumFractionDigits: 3 }) : ''}</td>)}
                {rowActions && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="dt-foot no-print">
        <span className="dt-showing">{t('tbShowing')} <b>{total ? page * size + 1 : 0}–{Math.min(total, (page + 1) * size)}</b> {t('tbOf')} <b>{total}</b> · {t('tbAsAt')} {hhmm}</span>
        <span className="grow" />
        <label className="dt-rows">{t('tbRows')}
          <select value={size} onChange={(e) => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })}>
            {[...new Set([8, 10, 25, 50, 100, pageSize])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {pages > 1 && (
          <div className="dt-pages">
            <button type="button" className="pg" disabled={page === 0} onClick={() => goto(0)} aria-label="first">«</button>
            <button type="button" className="pg" disabled={page === 0} onClick={() => goto(page - 1)} aria-label="previous">‹</button>
            {numbered.map((n) => (typeof n === 'string' ? <span key={n} className="dots">…</span> : <button key={n} type="button" className={`pg${n === page ? ' on' : ''}`} onClick={() => goto(n)}>{n + 1}</button>))}
            <button type="button" className="pg" disabled={page >= pages - 1} onClick={() => goto(page + 1)} aria-label="next">›</button>
            <button type="button" className="pg" disabled={page >= pages - 1} onClick={() => goto(pages - 1)} aria-label="last">»</button>
          </div>
        )}
      </div>
    </div>
  );
}
