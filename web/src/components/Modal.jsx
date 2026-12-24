import { Modal as MModal } from '@mantine/core';
import { PrintGate } from '../lib/perm.jsx';
import Icon from './Icon.jsx';

// Shared dialog (Mantine): Escape closes it, focus stays inside while it is open, and the page behind stays still.
// A view dialog passes onPrint to get the print icon in the top right, next to the close button.
export default function Modal({ title, children, onClose, wide = false, xwide = false, onPrint, printDisabled = false, printTitle = '' }) {
  return (
    <MModal opened onClose={onClose} title={title} size={xwide ? '92%' : wide ? 'xl' : 'lg'} centered trapFocus closeOnEscape overlayProps={{ backgroundOpacity: 0.45, blur: 3 }} classNames={{ title: 'mantine-modal-title' }}>
      {onPrint && <PrintGate><button type="button" className="modal-print" onClick={onPrint} disabled={printDisabled} title={printTitle || 'Print'} aria-label="Print"><Icon name="printer" size={18} /></button></PrintGate>}
      {children}
    </MModal>
  );
}
