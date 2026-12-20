import { useState } from 'react';

const COLORS = ['#5b3fd6', '#14b8a6', '#f59e0b', '#ef4444', '#3b82f6', '#84cc16', '#ec4899'];
const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];

// A small interactive pie: hover a slice or a legend row to see its value and share; click a legend row to hide or show it.
// slices: [{ key, label, value }]. format(value) writes the number.
export default function Pie({ title, slices, format }) {
  const [hidden, setHidden] = useState(new Set());
  const [hover, setHover] = useState(null);
  const shown = slices.filter((s) => !hidden.has(s.key) && s.value > 0);
  const total = shown.reduce((s, x) => s + x.value, 0);
  const size = 150, c = size / 2, r = 66;
  let angle = -Math.PI / 2;
  const arcs = shown.map((s) => {
    const share = s.value / total;
    const a0 = angle, a1 = angle + share * Math.PI * 2 - (shown.length === 1 ? 0.0001 : 0);
    angle += share * Math.PI * 2;
    const [x0, y0] = polar(c, c, r, a0), [x1, y1] = polar(c, c, r, a1);
    return { ...s, share, d: `M ${c} ${c} L ${x0} ${y0} A ${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x1} ${y1} Z` };
  });
  const colorOf = (key) => COLORS[slices.findIndex((s) => s.key === key) % COLORS.length];
  const on = hover && arcs.find((a) => a.key === hover);
  const toggle = (key) => { const n = new Set(hidden); if (n.has(key)) n.delete(key); else n.add(key); setHidden(n); };
  return (
    <figure className="pie" aria-label={title}>
      <figcaption>{title}</figcaption>
      <div className="pie-body">
        <svg viewBox={`0 0 ${size} ${size}`} width="150" height="150" role="img">
          {arcs.length === 0 && <circle cx={c} cy={c} r={r} fill="#eef0f6" />}
          {arcs.map((a) => (
            <path key={a.key} d={a.d} fill={colorOf(a.key)} stroke="#fff" strokeWidth="1.5" opacity={hover && hover !== a.key ? 0.45 : 1}
              transform={hover === a.key ? `translate(${(polar(0, 0, 4, 0)[0])}, 0)` : undefined}
              onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)}><title>{`${a.label}: ${format(a.value)} (${(a.share * 100).toFixed(1)}%)`}</title></path>
          ))}
          <circle cx={c} cy={c} r="30" fill="var(--panel)" />
          <text x={c} y={c - 2} textAnchor="middle" fontSize="9" fill="var(--muted)">{on ? on.label : ''}</text>
          <text x={c} y={c + 10} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--ink)">{on ? `${(on.share * 100).toFixed(1)}%` : ''}</text>
        </svg>
        <ul className="pie-legend">
          {slices.map((s) => (
            <li key={s.key}>
              <button type="button" className={hidden.has(s.key) ? 'off' : ''} onClick={() => toggle(s.key)} onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} aria-pressed={!hidden.has(s.key)}>
                <i style={{ background: colorOf(s.key) }} />{s.label}<b>{format(s.value)}</b>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
