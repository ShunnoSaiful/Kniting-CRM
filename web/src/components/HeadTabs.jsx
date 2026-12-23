import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n.jsx';
import Icon from './Icon.jsx';

// The tabs in the top right of a page title, like "List | + Create". The page puts them into the title row.
// items: [{ label, on, onClick }]. A page with only "add" actions passes `actions` and gets a "List" tab first.
export default function HeadTabs({ items, actions, show = true }) {
  const { t } = useI18n();
  const [el, setEl] = useState(null);
  useLayoutEffect(() => { setEl(document.getElementById('head-actions')); }, []);
  if (!el || !show) return null;
  if (!items) {
    return createPortal(
      <div className="head-btns">
        {(actions || []).map(([label, onClick], n) => <button key={n} type="button" className="btn-add" onClick={onClick}><Icon name="plus" size={16} />{label}</button>)}
      </div>, el);
  }
  const list = items;
  return createPortal(
    <div className="head-tabs" role="tablist">
      {list.map((i, n) => <button key={n} type="button" role="tab" aria-selected={!!i.on} className={`tab${i.on ? ' on' : ''}`} onClick={i.onClick}>{i.label}</button>)}
    </div>, el);
}
