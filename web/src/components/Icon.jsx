// Small outline icons for the menu. One path per icon, drawn with the current text colour.
const P = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  yarn_received: 'M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3',
  yarn_delivery: 'M12 15V3m0 0l-4 4m4-4l4 4M4 17v3h16v-3',
  yarn_return: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3',
  fabrics_delivery: 'M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  fabrics_received: 'M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3',
  wastage_delivery: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  stat: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  production: 'M3 21V10l6 4V10l6 4V6h6v15z',
  store: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  sub_contract: 'M7 7h13l-3-3M17 17H4l3 3',
  expense: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l2-3h12M16 14h3',
  debit_balance: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l2-3h12M16 14h3',
  salary: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v10M9.5 9.5c0-1 1-1.5 2.5-1.5s2.5.6 2.5 1.5-1 1.3-2.5 1.5-2.5.5-2.5 1.5 1 1.5 2.5 1.5 2.5-.5 2.5-1.5',
  monthly_report: 'M5 3h10l4 4v14H5zM14 3v5h5M8 13h8M8 17h5',
  doc_profile: 'M3 6h18v12H3zM8 12a2 2 0 100-4 2 2 0 000 4zM14 10h4M14 14h4M5.5 16c.5-1.5 4.5-1.5 5 0',
  doc_quotation: 'M3 12l9-9h8v8l-9 9zM16 8h.01',
  doc_files: 'M6 3h9l4 4v14H6zM14 3v5h5',
  doc_lc: 'M3 6h6l2 2h10v11H3z',
  doc_notice: 'M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 21h4',
  party: 'M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7M21 19v-1a4 4 0 00-3-3.9M16 3.1a3.5 3.5 0 010 6.8',
  users: 'M5 11h14v10H5zM8 11V7a4 4 0 118 0v4',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4',
  print_sample: 'M6 9V3h12v6M6 18H4v-6h16v6h-2M7 14h10v7H7z',
  signature: 'M3 21l3-1 12-12-2-2L4 18zM14 6l2 2',
  bank: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18',
  credit_voucher: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 9h6M12 7v4',
  roles: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  moon: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  chevron: 'M6 9l6 6 6-6',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  bell: 'M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 21h4',
  csv: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  printer: 'M6 9V3h12v6M6 18H4v-6h16v6h-2M7 14h10v7H7z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6',
  check: 'M5 12l5 5L20 7',
  logout: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  dot: 'M12 12h.01',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
};
export default function Icon({ name, size = 18 }) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] || P.doc_files} />
    </svg>
  );
}
