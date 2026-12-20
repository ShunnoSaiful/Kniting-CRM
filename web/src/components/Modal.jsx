import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n.jsx';

// Shared dialog: Escape closes it, focus moves inside when it opens, and the page behind stays still.
export default function Modal({ title, children, onClose, wide = false, xwide = false }) {
  const { t } = useI18n();
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input, select, button')?.focus();
    return () => prev?.focus?.();
  }, []);
  return (
    <div className="backdrop" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className={`card modal${wide ? ' wide' : ''}${xwide ? ' xwide' : ''}`} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="modal-x" onClick={onClose} aria-label={t('close')} title={t('close')}>×</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
