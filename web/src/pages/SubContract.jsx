import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import BillTable from '../components/BillTable.jsx';
import ChallanPage from './ChallanPage.jsx';

// Sub-Contract: the Yarn Report is the Yarn Delivery data table; the Bill Report is the Fabrics Received bill table with its own Payment button.
export default function SubContract({ user }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('yarn');
  return (
    <section>
      <div className="toolbar" role="tablist">
        <button role="tab" aria-selected={tab === 'yarn'} className={tab === 'yarn' ? '' : 'secondary'} onClick={() => setTab('yarn')}>{t('ldYarnReport')}</button>
        <button role="tab" aria-selected={tab === 'bill'} className={tab === 'bill' ? '' : 'secondary'} onClick={() => setTab('bill')}>{t('ldBillReport')}</button>
      </div>
      {tab === 'yarn' ? <ChallanPage kind="yarn_delivery" user={user} /> : <BillTable side="payable" user={user} />}
    </section>
  );
}
