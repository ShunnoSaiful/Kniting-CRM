import { useI18n } from '../i18n.jsx';
import { useCompany } from './Documents.jsx';

// Printed heading of a report: company name (H1), then "<Report> of <Party>" (H3). Shows on paper only.
export default function ReportHead({ title, party }) {
  const { lang } = useI18n();
  const co = useCompany();
  const bn = lang === 'bn';
  const name = (bn && co.company_name_bn) || co.company_name || '';
  const line = party ? (bn ? `${party} এর ${title}` : `${title} of ${party}`) : title;
  return (
    <header className="print-only report-head">
      <h1>{name}</h1>
      <h3>{line}</h3>
    </header>
  );
}
