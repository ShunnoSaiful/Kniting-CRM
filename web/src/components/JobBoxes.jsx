// Buyer, Order and Program no of the chosen job(s), shown as read-only boxes above the Job ID lines.
export default function JobBoxes({ lines }) {
  const uniq = (k) => [...new Set(lines.map((l) => l.job && l.job[k]).filter(Boolean))].join(', ');
  return (
    <div className="grid4 job-boxes-row">
      {[['Buyer', 'buyer'], ['Order', 'order_no'], ['Program', 'program_no']].map(([label, k]) => (
        <label key={k}>{label}<input readOnly tabIndex={-1} className="readonly" value={uniq(k)} aria-label={label} /></label>
      ))}
    </div>
  );
}
