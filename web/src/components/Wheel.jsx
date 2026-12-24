import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { useI18n } from '../i18n.jsx';

const ROW = 40;

// One spinning column (like a phone's date picker): scroll, drag, press arrow keys or tap a row; the row in the middle band is the choice.
export function WheelColumn({ items, value, onChange, width, label }) {
  const ref = useRef(null);
  const timer = useRef(null);
  const drag = useRef(null);
  const index = Math.max(0, items.findIndex((x) => x.value === value));

  useEffect(() => { if (ref.current) ref.current.scrollTop = index * ROW; }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = ref.current; if (el && Math.abs(el.scrollTop - index * ROW) > 1 && !drag.current) el.scrollTo({ top: index * ROW, behavior: 'smooth' }); }, [index]);

  const settle = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = ref.current; if (!el || drag.current) return;
      const i = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)));
      if (items[i] && !items[i].disabled && items[i].value !== value) onChange(items[i].value);
    }, 90);
  };
  const down = (e) => { if (e.pointerType !== 'mouse') return; drag.current = { y: e.clientY, top: ref.current.scrollTop }; ref.current.style.scrollSnapType = 'none'; ref.current.setPointerCapture(e.pointerId); };
  const move = (e) => { if (drag.current) ref.current.scrollTop = drag.current.top - (e.clientY - drag.current.y); };
  const up = () => { if (!drag.current) return; drag.current = null; const el = ref.current; el.style.scrollSnapType = ''; el.scrollTo({ top: Math.round(el.scrollTop / ROW) * ROW, behavior: 'smooth' }); settle(); };
  const key = (e) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return; e.preventDefault();
    const n = Math.min(items.length - 1, Math.max(0, index + step)); if (items[n]) onChange(items[n].value);
  };

  return (
    <div className="wheel-col" style={{ width }} aria-label={label}>
      <div className="wheel-band" />
      <div className="wheel-scroll" ref={ref} tabIndex={0} role="listbox" onScroll={settle} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
        <div style={{ height: ROW * 2 }} />
        {items.map((x, i) => (
          <div key={x.value} role="option" aria-selected={i === index} className={`wheel-item${i === index ? ' on' : ''}${x.disabled ? ' off' : ''}`} onClick={() => { if (!x.disabled) { onChange(x.value); ref.current.scrollTo({ top: i * ROW, behavior: 'smooth' }); } }}>{x.label}</div>
        ))}
        <div style={{ height: ROW * 2 }} />
      </div>
    </div>
  );
}

// The sheet that holds the wheels. `children` are WheelColumns; Done applies, Cancel leaves the field as it was.
export function WheelSheet({ opened, title, onClose, onDone, onClear, children }) {
  const { lang } = useI18n();
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered size={360} withinPortal classNames={{ body: 'wheel-body' }} overlayProps={{ backgroundOpacity: 0.4, blur: 2 }}>
      <div className="wheel-cols">{children}</div>
      <div className="wheel-actions">
        {onClear && <button type="button" className="link" onClick={onClear}>{lang === 'bn' ? 'মুছুন' : 'Clear'}</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="secondary" onClick={onClose}>{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
        <button type="button" className="primary" onClick={onDone}>{lang === 'bn' ? 'ঠিক আছে' : 'Done'}</button>
      </div>
    </Modal>
  );
}

// A long list gets a small search box above the wheel.
export function useFiltered(items, q) {
  return useMemo(() => { const s = q.trim().toLowerCase(); return s ? items.filter((x) => String(x.label).toLowerCase().includes(s)) : items; }, [items, q]);
}

export function WheelSelect({ title, items, value, onPick, allowBlank }) {
  const { lang } = useI18n();
  const [pending, setPending] = useState(value);
  const [q, setQ] = useState('');
  const shown = useFiltered(items, q);
  useEffect(() => { setPending(value); setQ(''); }, [value]);
  return (
    <WheelSheet opened onClose={() => onPick(undefined)} title={title} onDone={() => onPick(pending)} onClear={allowBlank ? () => onPick('') : undefined}>
      <div style={{ width: '100%' }}>
        {items.length > 30 && <input className="wheel-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === 'bn' ? 'খুঁজুন…' : 'Search…'} />}
        <WheelColumn items={shown} value={pending} onChange={setPending} width="100%" label={title} />
      </div>
    </WheelSheet>
  );
}
