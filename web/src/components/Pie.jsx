import { useState } from 'react';

const COLORS = ['#5b3fd6', '#14b8a6', '#f59e0b', '#ef4444', '#3b82f6', '#84cc16', '#ec4899'];
const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];

// A donut chart. Hover a slice or a legend row to see its share; click a legend row to hide or show it.
// slices: [{ key, label, value }]. format(value) writes the number.
export default function Pie({ title, slices, format }) {
  const [hidden, setHidden] = useState(new Set());
  const [hover, setHover] = useState(null);
  const shown = slices.filter((s) => !hidden.has(s.key) && s.value > 0);
  const total = shown.reduce((s, x) => s + x.value, 0);
  const size = 180, c = size / 2, ro = 84, ri = 56, gap = shown.length > 1 ? 0.03 : 0;
  let angle = -Math.PI / 2;
  const arcs = shown.map((s) => {
    const share = s.value / total, span = share * Math.PI * 2;
    const a0 = angle + gap / 2, a1 = angle + span - gap / 2 - (shown.length === 1 ? 0.0001 : 0);
    angle += span;
    const [x0, y0] = polar(c, c, ro, a0), [x1, y1] = polar(c, c, ro, a1), [x2, y2] = polar(c, c, ri, a1), [x3, y3] = polar(c, c, ri, a0);
    const big = a1 - a0 > Math.PI ? 1 : 0;
    return { ...s, share, d: `M ${x0} ${y0} A ${ro} ${ro} 0 ${big} 1 ${x1} ${y1} L ${x2} ${y2} A ${ri} ${ri} 0 ${big} 0 ${x3} ${y3} Z` };
  });
  const colorOf = (key) => COLORS[slices.findIndex((s) => s.key === key) % COLORS.length];
  const on = hover && arcs.find((a) => a.key === hover);
  const toggle = (key) => { const n = new Set(hidden); if (n.has(key)) n.delete(key); else n.add(key); setHidden(n); };
  const all = slices.reduce((s, x) => s + (x.value > 0 ? x.value : 0), 0);
  return (
    <figure className="pie" aria-label={title}>
      <figcaption>{title}</figcaption>
      <div className="pie-body">
        <svg viewBox={`0 0 ${size} ${size}`} className="pie-svg" role="img">
          {arcs.length === 0 && <circle cx={c} cy={c} r={(ro + ri) / 2} fill="none" stroke="var(--line)" strokeWidth={ro - ri} />}
          {arcs.map((a) => (
            <path key={a.key} d={a.d} fill={colorOf(a.key)} opacity={hover && hover !== a.key ? 0.35 : 1}
              onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)}><title>{`${a.label}: ${format(a.value)} (${(a.share * 100).toFixed(1)}%)`}</title></path>
          ))}
          <text x={c} y={c - 4} textAnchor="middle" fontSize="11" fill="var(--muted)">{on ? on.label : ''}</text>
          <text x={c} y={c + 14} textAnchor="middle" fontSize="18" fontWeight="700" fill="var(--ink)">{on ? `${(on.share * 100).toFixed(1)}%` : ''}</text>
        </svg>
        <ul className="pie-legend">
          {slices.map((s) => (
            <li key={s.key}>
              <button type="button" className={hidden.has(s.key) ? 'off' : ''} onClick={() => toggle(s.key)} onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} aria-pressed={!hidden.has(s.key)}>
                <i style={{ background: colorOf(s.key) }} /><span className="pl">{s.label}</span><b>{format(s.value)}</b>
                <em>{all > 0 && s.value > 0 ? `${((s.value / all) * 100).toFixed(0)}%` : ''}</em>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
