import Icon from './Icon.jsx';

// A row of headline numbers above a list: items = [{ label, value, sub, icon, tone }].
export default function StatStrip({ items }) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <div className="stats no-print">
      {list.map((s) => (
        <div key={s.label} className={`stat-cell${s.tone ? ` tone-${s.tone}` : ''}`}>
          <span className="stat-ic"><Icon name={s.icon || 'stat'} size={18} /></span>
          <span className="stat-txt">
            <span className="stat-l">{s.label}</span>
            <strong className="stat-v">{s.value}</strong>
            {s.sub && <span className="stat-s">{s.sub}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
