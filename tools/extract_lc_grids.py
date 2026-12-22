# One-off: reads the client's LC workbook and writes src/lc-grids.json - each sheet as a grid (column widths, row heights,
# merged cells, borders, fonts) so the app can draw the same table shapes. Sample values become {placeholders}.
import json, re, sys, openpyxl
from openpyxl.utils import get_column_letter as L, range_boundaries

SRC = sys.argv[1]
OUT = sys.argv[2]
wb = openpyxl.load_workbook(SRC)
wbv = openpyxl.load_workbook(SRC, data_only=True)

# sample text -> placeholder, longest first
SUBS = [
  (r'EXPORT LC/SALES CONTRACT NO:.*', 'EXPORT LC/SALES CONTRACT NO: {contract_nos}'),
  (r'GWFL/DC/7/2026', '{challan_no}'),
  (r'GWFL-K/7/2026 DT: 07\.11\.2026', '{pi_ref}'),
  (r'GWFL-K/7/2026', '{pi_no}'),
  (r'1013260403163', '{lc_no}'),
  (r'30\.11\.2026', '{lc_date}'),
  (r'01\.12\.2026', '{doc_date}'),
  (r'30-Dec-99', '{lc_date}'),
  (r'002125205-0103', '{applicant_bin}'),
  (r'004513796-0403', '{beneficiary_bin}'),
  (r'000875839-0101', '{issuing_bank_bin}'),
  (r'260326120128320', '{irc_no}'),
  (r'199390432054', '{applicant_tin}'),
  (r'6217\.10\.00', '{hs_code}'),
  (r'\+8801759129709', '{co_phone}'),
  (r'greenwavefashionltd729@gmail\.com', '{co_email}'),
  (r'UCBLBDDHMKH', '{issuing_bank_swift}'),
  (r'JAMUBDDHTFP', '{our_bank_swift}'),
  (r'GREENWAVE FASHION LIMITED', '{co_name}'),
  (r'KAROONI FASHIONS LIMITED', '{applicant_name}'),
  (r'ACCESSSORIES\s*\(KNITTING\s*CHARGEE?\)', '{goods}'),
  (r'YEARPUR, ZIRABO,\s*ASHULIA, DHAKA', '{co_address}'),
  (r'Yearpur, Zirabo,\s*Ashulia, Dhaka', '{co_address}'),
  (r'YEARPUR, ZIRABO,\s*$', '{co_addr_1}'),
  (r'ASHULIA, DHAKA, BANGLADESH', '{co_addr_2}'),
  (r'UNITED COMMERCIAL BANK LTD', '{issuing_bank_name}'),
  (r'TRADE FINANCE OPERATIONS', '{bank_l1}'),
  (r'CORPORATE OFFICE, 13th FLOOR, PLOT- CWS \(A\)-1, ROAD-34,', '{bank_l2}'),
  (r'CORPORATE OFFICE, 13th FLOOR, PLOT- CWS \(A\)-1,', '{bank_l2}'),
  (r'ROAD-34,GULSHAN, DHAKA-1212, BANGLADESH', '{bank_l3}'),
  (r'GULSHAN, DHAKA-1212, BANGLADESH', '{bank_l3}'),
  (r'Ratanpur, Shafipur, Kaliakoir,', '{app_l1}'),
  (r'GAZIPUR, DHAKA, BANGLADESH', '{app_l2}'),
  (r'JAMUNA BANK PLC', '{our_bank_name}'),
  (r'Dakshinkhan Branch', '{ob_l1}'),
  (r'SS Tower, Holding No\. 663, Haji Camp Sarak,', '{ob_l2}'),
  (r'Ward No\. 03, Dakshinkhan, Dhaka 1230', '{ob_l3}'),
  (r'36\*20', '{m_dia}'),
  (r'74"\(OP\)', '{f_dia}'),
  (r'Fleee?ce', '{fabric_type}'),
  (r'ACCESSSORIES\s*\(KNITTING\s*CHARGEFOR\)FOR', '{goods}'),
  (r'YEARPUR,ZIRABO,', '{place_loading}'),
  (r'BUYER FACTORY SITE', '{place_delivery}'),
  (r'BY COVER VAN', '{carrier}'),
  (r'1,705\.00', '{amount_fmt}'),
  (r'1705\.00', '{amount}'),
]
def sub(t):
    for pat, rep in SUBS:
        t = re.sub(pat, rep, t)
    return t

def side(c, s):
    b = getattr(c.border, s)
    return b.style if b and b.style else None

def grid(name, rmax=None):
    ws = wb[name]; wv = wbv[name]
    mins = {}; spans = {}; covered = set()
    for m in ws.merged_cells.ranges:
        c1, r1, c2, r2 = m.min_col, m.min_row, m.max_col, m.max_row
        spans[(r1, c1)] = (r2 - r1 + 1, c2 - c1 + 1)
        for r in range(r1, r2 + 1):
            for c in range(c1, c2 + 1):
                if (r, c) != (r1, c1): covered.add((r, c))
    # used area
    last_r, last_c, first_c = 0, 0, 99
    for row in ws.iter_rows(min_row=1, max_row=rmax or min(ws.max_row, 60)):
        for c in row:
            has = c.value not in (None, '') or any(side(c, s) for s in ('left', 'right', 'top', 'bottom'))
            if has:
                last_r = max(last_r, c.row); last_c = max(last_c, c.column); first_c = min(first_c, c.column)
    first_r = 999
    for row in ws.iter_rows(min_row=1, max_row=last_r):
        for c in row:
            if c.value not in (None, '') or any(side(c, s) for s in ('left', 'right', 'top', 'bottom')):
                first_r = min(first_r, c.row)
    cols = []
    for c in range(first_c, last_c + 1):
        w = ws.column_dimensions[L(c)].width if L(c) in ws.column_dimensions and ws.column_dimensions[L(c)].width else 8.43
        cols.append(round(w * 7 + 5))
    rows = []
    for r in range(first_r, last_r + 1):
        h = ws.row_dimensions[r].height or 15
        cells = []
        for c in range(first_c, last_c + 1):
            if (r, c) in covered: continue
            cell = ws.cell(r, c); cv = wv.cell(r, c)
            rs, cs = spans.get((r, c), (1, 1))
            # border of a merged block: look along its edges
            def edge(sname):
                vals = []
                for rr in range(r, r + rs):
                    for cc in range(c, c + cs):
                        if (sname == 'top' and rr == r) or (sname == 'bottom' and rr == r + rs - 1) or (sname == 'left' and cc == c) or (sname == 'right' and cc == c + cs - 1):
                            vals.append(side(ws.cell(rr, cc), sname))
                return any(vals)
            bd = ''.join(k for k, s in (('l', 'left'), ('r', 'right'), ('t', 'top'), ('b', 'bottom')) if edge(s))
            val = cell.value
            if isinstance(val, str) and val.startswith('='):
                val = cv.value if cv.value is not None and not str(cv.value).startswith('#') else '{F}'
            if val is not None and not isinstance(val, str): val = str(val)
            f = cell.font; al = cell.alignment
            d = {'c': c - first_c, 'rs': rs, 'cs': cs}
            if val and val.strip():
                d['t'] = sub(val.strip())
                if f.b: d['b'] = 1
                if f.i: d['i'] = 1
                if f.u: d['u'] = 1
                if f.sz: d['sz'] = f.sz
                if al.horizontal in ('center', 'right', 'centerContinuous'): d['al'] = 'c' if al.horizontal != 'right' else 'r'
                if al.vertical in ('center', 'bottom'): d['va'] = 'm' if al.vertical == 'center' else 'b'
            if bd: d['bd'] = bd
            if len(d) > 3: cells.append(d)
            elif bd: cells.append(d)
            elif rs > 1 or cs > 1: cells.append(d)
        rows.append({'h': round(h * 1.33), 'cells': cells})
    return {'cols': cols, 'rows': rows}

out = {}
for key, name, rmax in [('boe1', 'B-E_1', 40), ('boe2', 'B-E _2', 40), ('dc', 'DC', 46), ('ci', 'CI', 60), ('pl', 'PL', 55), ('tc', 'TC', 55)]:
    out[key] = grid(name, rmax)
# cells whose sample text is only a number: which figure they are depends on the column
OVR = {
  'boe1': {(3, 9): '{amount}', (1, 0): 'AT. {tenor} Days of this {nth} of exchange ({other} of same tenor and date being', (4, 0): 'THE SUM OF  (SAY TOTAL USD $ {words})', (5, 0): ''},
  'dc': {(24, 4): '{qty}', (24, 6): '{price}', (24, 9): '{amount}', (28, 4): '{qty}', (28, 9): '{amount}'},
  'ci': {(24, 5): '{qty}', (24, 7): '{price}', (24, 10): '{amount}', (30, 5): '{qty}', (30, 10): '{amount}', (31, 2): '(SAY TOTAL USD $ {words})'},
  'pl': {(24, 6): '{qty}', (24, 9): '{price}', (24, 11): '{qty}', (31, 6): '{qty}', (31, 11): '{qty}'},
  'tc': {(22, 4): '{gross}', (22, 6): '{qty}', (22, 8): '{price}', (28, 4): '{gross}'},
}
for key, m in OVR.items():
    for (ri, ci), text in m.items():
        for c in out[key]['rows'][ri]['cells']:
            if c['c'] == ci:
                if text: c['t'] = text
                else: c.pop('t', None)
out.pop('boe2')
json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
for k, g in out.items(): print(k, len(g['cols']), 'cols', len(g['rows']), 'rows', sum(len(r['cells']) for r in g['rows']), 'cells')
