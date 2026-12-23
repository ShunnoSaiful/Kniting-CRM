import { useCallback, useEffect, useState } from 'react';
import HeadTabs from '../components/HeadTabs.jsx';
import { api, ApiError } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';
import Field from '../components/Field.jsx';
import { Inp, Sel } from '../components/Inputs.jsx';
import { canDo, PrintGate } from '../lib/perm.jsx';

const kg = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

export default function Store({ user }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('fabrics');
  // One tab per stock: Fabrics and Yarn are worked out per Job; Spare parts, Consumables and Raw stock are items with their own movements.
  const tabs = [['fabrics', t('stFabrics')], ['yarn', t('stYarn')], ['spare', t('stSpare')], ['consumable', t('stConsumable')], ['raw', t('stRaw')]];
  return (
    <section>
      <div className="page-tabs" role="tablist">
        {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {(tab === 'fabrics' || tab === 'yarn') ? <JobStock key={tab} kind={tab} /> : <Items key={tab} user={user} cat={tab} />}
    </section>
  );
}

// Yarn and fabrics in store, one row per Job. Worked out from the other screens, never typed in.
function JobStock({ kind }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [only, setOnly] = useState(true);
  const [data, setData] = useState(null);
  useEffect(() => {
    const id = setTimeout(() => api('GET', `/api/store/${kind}?in_stock=${only ? 1 : 0}${q ? `&q=${encodeURIComponent(q)}` : ''}`).then(setData), 200);
    return () => clearTimeout(id);
  }, [kind, q, only]);
  const cols = kind === 'yarn'
    ? [['received', 'stReceived'], ['returned', 'stReturned'], ['delivered', 'stDelivered'], ['used', 'stUsed'], ['balance', 'stBalance'], ['stock', 'stStock']]
    : [['produced', 'stProduced'], ['received', 'stReceived'], ['delivered', 'stDelivered'], ['stock', 'stStock']];
  return (
    <>
      <div className="toolbar">
        <Inp value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('stSearch')} style={{ maxWidth: 260 }} aria-label={t('stSearch')} />
        <label className="check"><Inp type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> {t('stOnlyStock')}</label>
        <span style={{ flex: 1 }} /><PrintGate><button className="secondary" onClick={() => window.print()}>{t('print')}</button></PrintGate>
      </div>
      <table>
        <thead><tr><th>Job ID</th><th>{t('party')}</th><th>F/T</th>{cols.map(([k, l]) => <th key={k} className="num">{t(l)} (kg)</th>)}</tr></thead>
        <tbody>
          {data && data.rows.map((r) => (
            <tr key={r.job_pk}><td>{r.job_code}</td><td>{r.party_name_en}</td><td>{r.fabric_type}</td>
              {cols.map(([k]) => <td key={k} className={`num${k === 'stock' ? ' strong' : ''}`}>{k === 'stock' ? <strong>{kg(r[k])}</strong> : kg(r[k])}</td>)}</tr>
          ))}
          {data && !data.rows.length && <tr><td colSpan={3 + cols.length} className="muted">{t('noRows')}</td></tr>}
        </tbody>
        {data && data.rows.length > 0 && (
          <tfoot><tr><td colSpan={3}>{t('total')}</td>{cols.map(([k]) => <td key={k} className="num">{kg(data.totals[k])}</td>)}</tr></tfoot>
        )}
      </table>
    </>
  );
}

const CAT = { consumable: 'stConsumable', spare: 'stSpare', raw: 'stRaw' };

function Items({ user, cat }) {
  const { t, money } = useI18n();
  const [q, setQ] = useState('');
  const [low, setLow] = useState(false);
  const [data, setData] = useState(null);
  const [dialog, setDialog] = useState(null);
  const canCreate = user.is_admin || user.permissions.store?.can_create;
  const load = useCallback(() => api('GET', `/api/store/items?low=${low ? 1 : 0}${q ? `&q=${encodeURIComponent(q)}` : ''}`).then(setData), [q, low]);
  useEffect(() => { const id = setTimeout(load, 200); return () => clearTimeout(id); }, [load]);
  const showMoney = data && 'value' in (data.totals || {});
  const done = () => { setDialog(null); load(); };
  return (
    <>
      <div className="toolbar">
        <Inp value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} style={{ maxWidth: 220 }} aria-label={t('search')} />
        <label className="check"><Inp type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} /> {t('stOnlyLow')}</label>
        <span style={{ flex: 1 }} />
        {canCreate && <button className="secondary" onClick={() => setDialog({ type: 'item' })}>{t('stNewItem')}</button>}
        <HeadTabs show={canCreate} actions={[[t('stMove'), () => setDialog({ type: 'move' })]]} />
      </div>
      {data && (
        <div className="stat-cards">
          <div className="stat"><span>{t('stLow')}</span><strong>{data.totals.low}</strong></div>
          {showMoney && <div className="stat"><span>{t('stValue')}</span><strong>{money(data.totals.value)}</strong></div>}
        </div>
      )}
      <table>
        <thead><tr><th>{t('stName')}</th><th>{t('stCategory')}</th><th>{t('stUnit')}</th><th className="num">{t('stIn')}</th><th className="num">{t('stOut')}</th><th className="num">{t('stStock')}</th><th className="num">{t('stReorder')}</th>
          {showMoney && <><th className="num">{t('stAvgCost')}</th><th className="num">{t('stValue')}</th></>}<th /></tr></thead>
        <tbody>
          {data && data.rows.filter((r) => r.category === cat).map((r) => (
            <tr key={r.id} className={r.low ? 'low-row' : ''}>
              <td>{r.name} {!r.active && <span className="badge">{t('stSwitchOff')}</span>} {r.low && <span className="badge wait">{t('stLow')}</span>}</td>
              <td>{t(CAT[r.category])}</td><td>{r.unit}</td><td className="num">{kg(r.qty_in)}</td><td className="num">{kg(r.qty_out)}</td>
              <td className="num"><strong>{kg(r.stock)}</strong></td><td className="num">{kg(r.reorder_level)}</td>
              {showMoney && <><td className="num">{money(r.avg_cost)}</td><td className="num">{money(r.value)}</td></>}
              <td className="actions"><button className="link" onClick={() => setDialog({ type: 'moves', item: r })}>{t('stMoves')}</button>
                {canDo(user, 'store', 'can_edit') && <button className="link" onClick={() => setDialog({ type: 'item', item: r })}>{t('edit')}</button>}</td>
            </tr>
          ))}
          {data && !data.rows.some((r) => r.category === cat) && <tr><td colSpan={showMoney ? 10 : 8} className="muted">{t('stNoItems')}</td></tr>}
        </tbody>
      </table>
      {dialog?.type === 'item' && <ItemForm item={dialog.item} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'move' && <MoveForm items={(data?.rows || []).filter((r) => r.active)} canMoney={showMoney} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === 'moves' && <Moves item={dialog.item} user={user} showMoney={showMoney} onClose={() => setDialog(null)} onChanged={load} />}
    </>
  );
}

function ItemForm({ item, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ name: item?.name || '', category: item?.category || 'consumable', unit: item?.unit || 'pcs', reorder_level: item?.reorder_level ?? '', active: item ? item.active : true });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  async function submit(e) {
    e.preventDefault();
    try { await api(item ? 'PUT' : 'POST', item ? `/api/store/items/${item.id}` : '/api/store/items', f); onSaved(); }
    catch (err) { setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError')); }
  }
  return (
    <Modal title={item ? t('edit') : t('stNewItem')} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="grid4">
          <label style={{ gridColumn: 'span 2' }}>{t('stName')}<Inp value={f.name} onChange={set('name')} required /></label>
          <Field label={t('stCategory')} as="select" value={f.category} onChange={set('category')}>
            {Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
          </Field>
          <Field label={t('stUnit')} value={f.unit} onChange={set('unit')} />
          <Field label={t('stReorder')} type="number" min="0" step="0.001" value={f.reorder_level} onChange={set('reorder_level')} />
          {item && <label className="check" style={{ alignSelf: 'end' }}><Inp type="checkbox" checked={f.active} onChange={set('active')} /> {t('active')}</label>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button><button type="submit">{t('save')}</button></div>
      </form>
    </Modal>
  );
}

function MoveForm({ items, canMoney, onClose, onSaved }) {
  const { t } = useI18n();
  const [f, setF] = useState({ move_date: today(), item_id: '', direction: 'in', qty: '', unit_cost: '', party_or_to: '', remarks: '' });
  const [error, setError] = useState('');
  const [over, setOver] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const unit = items.find((i) => String(i.id) === String(f.item_id))?.unit || '';
  async function submit(e, confirm = false) {
    e?.preventDefault();
    try { await api('POST', '/api/store/movements', { ...f, ...(confirm ? { confirm: true } : {}) }); onSaved(); }
    catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body?.over) { setOver(err.body.over); return; }
      setError(err instanceof ApiError && err.body?.error ? err.body.error : t('serverError'));
    }
  }
  return (
    <Modal title={t('stMove')} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="grid4">
          <Field label={t('date')} type="date" value={f.move_date} onChange={set('move_date')} required />
          <label style={{ gridColumn: 'span 2' }}>{t('stName')}
            <Sel value={f.item_id} onChange={set('item_id')} required><option value="" />{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Sel>
          </label>
          <Field label={t('stDirection')} as="select" value={f.direction} onChange={set('direction')}><option value="in">{t('stIn')}</option><option value="out">{t('stOut')}</option></Field>
          <Field label={`${t('qty')} ${unit}`} type="number" min="0" step="0.001" value={f.qty} onChange={set('qty')} required />
          {canMoney && f.direction === 'in' && <Field label={t('stUnitCost')} type="number" min="0" step="0.01" value={f.unit_cost} onChange={set('unit_cost')} />}
          <label style={{ gridColumn: canMoney && f.direction === 'in' ? 'span 1' : 'span 2' }}>{t('stFrom')}<Inp value={f.party_or_to} onChange={set('party_or_to')} /></label>
          <label style={{ gridColumn: 'span 4' }}>{t('remarks')}<Inp value={f.remarks} onChange={set('remarks')} /></label>
        </div>
        {over && <p className="warning" role="alert">{t('stOver').replace('{stock}', kg(over.stock)).replace('{unit}', unit).replace('{asked}', kg(over.asked))}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('cancel')}</button>
          {over ? <button type="button" onClick={() => submit(null, true)}>{t('stSaveAnyway')}</button> : <button type="submit">{t('save')}</button>}
        </div>
      </form>
    </Modal>
  );
}

function Moves({ item, user, showMoney, onClose, onChanged }) {
  const { t, money } = useI18n();
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = () => api('GET', `/api/store/items/${item.id}/movements`).then(setList);
  useEffect(() => { load(); }, []);
  async function saveEdit() { await api('PUT', `/api/store/movements/${edit.id}`, { qty: edit.qty, move_date: edit.move_date, party_or_to: edit.party_or_to, remarks: edit.remarks, ...(showMoney && edit.direction === 'in' ? { unit_cost: edit.unit_cost } : {}) }); setEdit(null); await load(); onChanged(); }
  async function remove(m) {
    const reason = window.prompt(t('reason'));
    if (reason === null) return;
    await api('DELETE', `/api/store/movements/${m.id}`, { reason }); await load(); onChanged();
  }
  return (
    <Modal title={`${item.name} — ${t('stMoves')}`} onClose={onClose} xwide>
      <table>
        <thead><tr><th>{t('date')}</th><th>{t('stDirection')}</th><th className="num">{t('qty')}</th>{showMoney && <th className="num">{t('stUnitCost')}</th>}<th>{t('stFrom')}</th><th>{t('remarks')}</th>{user.is_admin && <th />}</tr></thead>
        <tbody>
          {list.map((m) => edit?.id === m.id ? (
            <tr key={m.id}>
              <td><Inp type="date" value={edit.move_date} onChange={(e) => setEdit({ ...edit, move_date: e.target.value })} /></td><td>{t(m.direction === 'in' ? 'stIn' : 'stOut')}</td>
              <td><Inp type="number" step="0.001" value={edit.qty} onChange={(e) => setEdit({ ...edit, qty: e.target.value })} /></td>
              {showMoney && <td><Inp type="number" step="0.01" disabled={m.direction !== 'in'} value={edit.unit_cost ?? ''} onChange={(e) => setEdit({ ...edit, unit_cost: e.target.value })} /></td>}
              <td><Inp value={edit.party_or_to || ''} onChange={(e) => setEdit({ ...edit, party_or_to: e.target.value })} /></td>
              <td><Inp value={edit.remarks || ''} onChange={(e) => setEdit({ ...edit, remarks: e.target.value })} /></td>
              <td className="actions"><button className="link" onClick={saveEdit}>{t('save')}</button><button className="link" onClick={() => setEdit(null)}>{t('cancel')}</button></td>
            </tr>
          ) : (
            <tr key={m.id}><td>{m.move_date}</td><td>{t(m.direction === 'in' ? 'stIn' : 'stOut')}</td><td className="num">{kg(m.qty)}</td>
              {showMoney && <td className="num">{m.direction === 'in' ? money(m.unit_cost) : ''}</td>}<td>{m.party_or_to}</td><td>{m.remarks}</td>
              {(canDo(user, 'store', 'can_edit') || user.is_admin) && <td className="actions">{canDo(user, 'store', 'can_edit') && <button className="link" onClick={() => setEdit(m)}>{t('edit')}</button>}{user.is_admin && <button className="link" onClick={() => remove(m)}>{t('delete')}</button>}</td>}
            </tr>
          ))}
          {!list.length && <tr><td colSpan={7} className="muted">{t('noRows')}</td></tr>}
        </tbody>
      </table>
    </Modal>
  );
}
