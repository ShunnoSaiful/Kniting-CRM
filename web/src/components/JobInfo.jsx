// Everything that comes from the Job, shown read-only under a line so the user can check it before saving.
// `job` is a Job-options record or a challan line: buyer, order_no, program_no, fabric_type, yarn[], attributes{}.
const join = (v) => (Array.isArray(v) ? v.join(', ') : v || '');

export default function JobInfo({ job, boxes = false }) {
  if (!job) return <span className="muted">—</span>;
  const a = job.attributes || {};
  const yarn = (job.yarn || []).map((y) => [y.count, y.brand, y.lot].filter(Boolean).join(' ')).join(' + ');
  const items = [
    ['Buyer', job.buyer], ['Order', job.order_no], ['Program', job.program_no], ['F/T', job.fabric_type],
    ['M/Dia', join(a.m_dia)], ['F/Dia', join(a.f_dia)], ['F/GSM', join(a.f_gsm)], ['SL', join(a.sl)], ['Color', join(a.color)], ['Rate', job.rate == null ? '' : Number(job.rate).toFixed(2)],
  ].filter(([k, v]) => v && !(boxes && ['Buyer', 'Order', 'Program'].includes(k)));
  return (
    <div className="job-info-grid">
      {items.map(([k, v]) => <span key={k}><em>{k}</em> {v}</span>)}
      {yarn && <span className="yarn-line"><em>Yarn</em> {yarn}</span>}
    </div>
  );
}
