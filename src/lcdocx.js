'use strict';
// Editable Word export of the LC set: grid pages become real Word tables
// (same column widths, merged cells, borders), letter/certificate pages become paragraphs.
const D = require('docx');
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  VerticalAlign, BorderStyle, VerticalMergeType, PageBreak } = D;

const PX = 15; // 1 css px ~ 15 twips (1/1440 in at 96 dpi)
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const LINE = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const AL = { c: AlignmentType.CENTER, r: AlignmentType.RIGHT, l: AlignmentType.LEFT };
const FONT = 'Times New Roman';

function lines(text, cell) {
  const parts = String(text ?? '').split('\n');
  const sz = Math.round((cell.sz || 10) * 2);
  return parts.map((t) => new Paragraph({
    alignment: AL[cell.al] || AlignmentType.LEFT,
    spacing: { before: 0, after: 0 },
    children: [new TextRun({ text: t, bold: !!cell.b, italics: !!cell.i, underline: cell.u ? {} : undefined, size: sz, font: FONT })],
  }));
}

function gridTable(page) {
  const sum = page.cols.reduce((a, b) => a + b, 0);
  const k = 10200 / sum; // fit the A4 text width
  const widths = page.cols.map((w) => Math.max(120, Math.round(w * k)));
  const total = widths.reduce((a, b) => a + b, 0);
  // which (row, col) are covered by a rowspan started above
  const cover = {};
  page.rows.forEach((row, ri) => row.cells.forEach((c) => {
    for (let k = 1; k < (c.rs || 1); k++) cover[`${ri + k}:${c.c}`] = true;
  }));
  const rows = page.rows.map((row, ri) => {
    const byCol = {};
    row.cells.forEach((c) => { byCol[c.c] = c; });
    const cells = [];
    for (let ci = 0; ci < widths.length;) {
      const c = byCol[ci];
      if (c) {
        const cs = c.cs || 1;
        const bd = c.bd || '';
        const w = widths.slice(ci, ci + cs).reduce((a, b) => a + b, 0);
        cells.push(new TableCell({
          columnSpan: cs > 1 ? cs : undefined,
          rowSpan: (c.rs || 1) > 1 ? c.rs : undefined,
          width: { size: w, type: WidthType.DXA },
          verticalAlign: c.va === 'm' ? VerticalAlign.CENTER : c.va === 'b' ? VerticalAlign.BOTTOM : VerticalAlign.TOP,
          margins: { top: 20, bottom: 20, left: 60, right: 60 },
          borders: { top: bd.includes('t') ? LINE : NONE, bottom: bd.includes('b') ? LINE : NONE, left: bd.includes('l') ? LINE : NONE, right: bd.includes('r') ? LINE : NONE },
          children: lines(c.t, c),
        }));
        ci += cs;
      } else if (cover[`${ri}:${ci}`]) {
        ci += 1; // covered by rowspan above: docx handles this itself
      } else {
        // empty gap cell
        let span = 1;
        while (ci + span < widths.length && !byCol[ci + span] && !cover[`${ri}:${ci + span}`]) span++;
        const w = widths.slice(ci, ci + span).reduce((a, b) => a + b, 0);
        cells.push(new TableCell({ columnSpan: span > 1 ? span : undefined, width: { size: w, type: WidthType.DXA }, borders: { top: NONE, bottom: NONE, left: NONE, right: NONE }, children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [] })] }));
        ci += span;
      }
    }
    return new TableRow({ height: { value: Math.round((row.h || 16) * PX), rule: D.HeightRule.ATLEAST }, children: cells });
  });
  return new Table({ width: { size: total, type: WidthType.DXA }, layout: D.TableLayoutType.FIXED, columnWidths: widths, rows });
}

const runsOf = (p, size) => p.map((r) => (typeof r === 'string'
  ? new TextRun({ text: r, size, font: FONT })
  : new TextRun({ text: r.t, bold: !!r.b, size, font: FONT })));

function docBlocks(page) {
  const out = [];
  for (const b of page.blocks) {
    const before = b.gap ? Math.round(b.gap * 15) : 0;
    const size = b.small ? 20 : 24;
    if (b.title) {
      out.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 240 }, children: [new TextRun({ text: b.title, bold: true, underline: {}, size: 28, font: FONT })] }));
    } else if (b.list) {
      b.list.forEach((x, i) => out.push(new Paragraph({ spacing: { before: 0, after: 40 }, indent: { left: 360 }, children: [new TextRun({ text: `${i + 1}. ${x}`, size, font: FONT })] })));
    } else if (b.kv) {
      const w = [2600, 6800];
      out.push(new Table({
        width: { size: 9400, type: WidthType.DXA }, columnWidths: w,
        rows: b.kv.map(([k, v]) => new TableRow({ children: [k, `: ${v}`].map((t, i) => new TableCell({ width: { size: w[i], type: WidthType.DXA }, borders: { top: NONE, bottom: NONE, left: NONE, right: NONE }, children: [new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: t, bold: i === 0, size, font: FONT })] })] })) })),
      }));
    } else if (b.two) {
      out.push(new Paragraph({
        spacing: { before: Math.max(before, 600), after: 0 },
        tabStops: [{ type: D.TabStopType.RIGHT, position: 9400 }],
        children: [new TextRun({ text: `${b.two[0]}\t${b.two[1]}`, size, font: FONT })],
      }));
    } else {
      out.push(new Paragraph({
        alignment: AL[b.al] || AlignmentType.JUSTIFIED,
        spacing: { before, after: 120 },
        children: runsOf(b.p || [], size),
      }));
    }
  }
  return out;
}

async function lcToDocx(pages) {
  const sections = pages.map((p) => {
    const landscape = false;
    return {
      properties: { page: { size: { width: 11906, height: 16838, orientation: landscape ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: { top: 600, bottom: 600, left: 850, right: 850 } } },
      children: p.kind === 'grid'
        ? [gridTable(p), new Paragraph({ children: [] })]
        : docBlocks(p),
    };
  });
  const doc = new Document({ creator: 'Yarn & Fabrics', styles: { default: { document: { run: { font: FONT } } } }, sections });
  return Packer.toBuffer(doc);
}
module.exports = { lcToDocx };
