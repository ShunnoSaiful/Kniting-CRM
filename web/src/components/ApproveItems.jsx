import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useModal } from './Warn.jsx';

// Row-menu items for an authorizer: approve with the saved signature, or approve and sign by hand later.
export default function ApproveItems({ user, apiBase, row, onDone }) {
  const { t } = useI18n();
  const warn = useModal();
  if (!user.is_authorizer || row.approved) return null;
  const go = (mode) => async () => {
    try { await api('POST', `${apiBase}/${row.id}/approve`, { mode }); onDone(); }
    catch (err) { warn(err?.body?.error || err.message || t('serverError')); }
  };
  return (
    <>
      <button className="link" onClick={go('online')}>{t('approveSigned')}</button>
      <button className="link" onClick={go('offline')}>{t('approveUnsigned')}</button>
    </>
  );
}

// Status cell: only "Approved" or "Not approved"; hover shows who approved.
export function StatusBadge({ r }) {
  const { t } = useI18n();
  return r.approved
    ? <span className="badge ok" title={`${t('approvedBy')} ${r.approved_by_name}`}>{t('stApproved')}</span>
    : <span className="badge wait">{t('stNotApproved')}</span>;
}
