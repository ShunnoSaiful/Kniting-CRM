import { Menu } from '@mantine/core';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import Pie from '../components/Pie.jsx';
import { useGet } from '../hooks.js';

// Metrics in the order the client listed them. unit: kg, taka or none. Stock is always "now".
const CARDS = [
  ['yarn_stock', 'hmYarnStock', '/store', 'kg'], ['fabrics_stock', 'hmFabricsStock', '/store', 'kg'],
  ['total_bill', 'hmTotalBill', '/bill', 'tk'], ['total_payment', 'hmTotalPayment', '/bill', 'tk'],
  ['total_expense', 'hmTotalExpense', '/expense', 'tk'], ['total_production', 'hmTotalProduction', '/production', 'kg'],
  ['production_amount', 'hmProdAmount', '/production', 'tk'], ['wastage_qty', 'hmWastageQty', '/wastage_delivery', 'kg'],
  ['wastage_amount', 'hmWastageAmount', '/wastage_delivery', 'tk'], ['waiting_approval', 'hmWaiting', '/fabrics_delivery', ''],
];
const TILE = { yarn_stock: ['store', '#efe5ff', '#7c3aed'], fabrics_stock: ['fabrics_delivery', '#e5eaff', '#2b2be3'], total_bill: ['bill', '#e0f7ec', '#16a34a'], total_payment: ['salary', '#e5f0ff', '#2563eb'],
  total_expense: ['expense', '#ffeadb', '#ea580c'], total_production: ['production', '#fde7f3', '#db2777'], production_amount: ['stat', '#e7e5ff', '#4f46e5'], wastage_qty: ['wastage_delivery', '#fff3d6', '#d97706'],
  wastage_amount: ['wastage_delivery', '#fde9e9', '#dc2626'], waiting_approval: ['doc_notice', '#e0f2fe', '#0284c7'] };
const GROUPS = [['hmGStock', ['yarn_stock', 'fabrics_stock', 'waiting_approval']], ['hmGMoney', ['total_bill', 'total_payment', 'total_expense']], ['hmGProd', ['total_production', 'production_amount', 'wastage_qty', 'wastage_amount']]];
const AMOUNT_PIE = ['total_bill', 'total_payment', 'total_expense', 'production_amount', 'wastage_amount'];
const KG_PIE = ['yarn_stock', 'fabrics_stock', 'total_production', 'wastage_qty'];
const LABEL = { total_bill: 'hmTotalBill', total_payment: 'hmTotalPayment', total_expense: 'hmTotalExpense', production_amount: 'hmProdAmount', wastage_amount: 'hmWastageAmount',
  yarn_stock: 'hmYarnStock', fabrics_stock: 'hmFabricsStock', total_production: 'hmTotalProduction', wastage_qty: 'hmWastageQty' };
const PERIODS = [['today', 'hmToday'], ['week', 'hmThisWeek'], ['last_week', 'hmLastWeek'], ['month', 'hmThisMonth'], ['last_month', 'hmLastMonth'], ['year', 'hmThisYear'], ['last_year', 'hmLastYear'], ['total', 'hmTotal']];
const PIES = [['year', 'hmYearly'], ['month', 'hmMonthly'], ['total', 'hmTotal']];

export default function Home({ user }) {
  const { t, lang } = useI18n();
  const [period, setPeriod] = useState('month');
  const num = (n, max = 2) => Number(n).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', { maximumFractionDigits: max });
  const [d] = useGet(`/api/dashboard?period=${period}`);
  const [dMonth] = useGet('/api/dashboard?period=month');
  const [dYear] = useGet('/api/dashboard?period=year');
  const [dTotal] = useGet('/api/dashboard?period=total');
  const pies = dMonth && dYear && dTotal ? { month: dMonth, year: dYear, total: dTotal } : null;
  if (!d) return null;
  const cards = CARDS.filter(([k]) => d[k] !== undefined);
  const slices = (data, keys) => keys.filter((k) => data[k] !== undefined).map((k) => ({ key: k, label: t(LABEL[k]), value: data[k] }));
  return (
    <>
      <div className="home-hello">
        <h3>{t('hmHello')}, {user.full_name}</h3>
        <p className="muted">{d.from ? `${d.from}${d.to !== d.from ? ` → ${d.to.slice(0, 7) === d.from.slice(0, 7) && period === 'month' ? d.from.slice(0, 7) : d.to}` : ''}` : t('hmAllTime')}</p>
      </div>
      <div className="period-pick">
        <Menu position="bottom-end" withinPortal shadow="md">
          <Menu.Target><button type="button" className="period-btn" aria-label="Period">{t(PERIODS.find(([k]) => k === period)[1])}<Icon name="chevron" size={14} /></button></Menu.Target>
          <Menu.Dropdown>
            {PERIODS.map(([k, l]) => <Menu.Item key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{t(l)}</Menu.Item>)}
          </Menu.Dropdown>
        </Menu>
      </div>
      {cards.length === 0 ? <p className="muted">{t('hmNone')}</p> : (
        <div className="kpis">
          {cards.map(([k, label, to, unit]) => (
            <Link key={k} to={to} className="kpi">
              <span className="kpi-txt">
                <span className="kpi-label">{t(label)}{(k === 'yarn_stock' || k === 'fabrics_stock') ? ` (${t('hmNow')})` : ''}</span>
                <strong>{unit === 'tk' ? '৳ ' : ''}{num(d[k], unit === 'kg' ? 3 : 2)}{unit === 'kg' ? ' kg' : ''}</strong>
              </span>
              <span className="kpi-ic" style={{ background: TILE[k]?.[1], color: TILE[k]?.[2] }}><Icon name={TILE[k]?.[0] || 'stat'} size={26} /></span>
            </Link>
          ))}
        </div>
      )}
      {d.knitting_balance && (
        <div className="card mt-4">
          <h4>{t('hmKnitBal')}</h4>
          {d.knitting_balance.length === 0 ? <p className="muted">{t('hmNone')}</p> : (
            <table className="data">
              <thead><tr><th>{t('hmMDia')}</th><th>{t('hmMachines')}</th><th className="num">{t('hmKnBal')} (kg)</th><th className="num">{t('hmAvg')}</th><th>{t('hmFinish')}</th></tr></thead>
              <tbody>
                {d.knitting_balance.map((r) => (
                  <tr key={r.m_dia}>
                    <td>{r.m_dia}</td><td>{r.machines.length ? r.machines.join(', ') : '-'}</td><td className="num">{num(r.balance, 3)}</td>
                    <td className="num">{r.avg_daily ? num(r.avg_daily, 3) : '-'}</td>
                    <td>{r.finish_date ? dayjs(r.finish_date).format('DD MMM YYYY') : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted text-sm">{t('hmKnNote')}</p>
        </div>
      )}
      {pies && (
        <div className="pies">
          {PIES.map(([p, l]) => {
            const money = slices(pies[p], AMOUNT_PIE), kgs = slices(pies[p], KG_PIE);
            return (
              <div key={p} className="pie-col">
                <h4>{t(l)}</h4>
                {money.length > 0 && <Pie title={`${t('hmAmounts')} (৳)`} slices={money} format={(v) => num(v)} />}
                {kgs.length > 0 && <Pie title={`${t('hmQuantities')} (kg)`} slices={kgs} format={(v) => num(v, 3)} />}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
