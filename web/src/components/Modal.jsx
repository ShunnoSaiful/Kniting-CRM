import { Modal as MModal } from '@mantine/core';

// Shared dialog (Mantine): Escape closes it, focus stays inside while it is open, and the page behind stays still.
export default function Modal({ title, children, onClose, wide = false, xwide = false }) {
  return (
    <MModal opened onClose={onClose} title={title} size={xwide ? '92%' : wide ? 'xl' : 'lg'} centered trapFocus closeOnEscape overlayProps={{ backgroundOpacity: 0.45, blur: 3 }} classNames={{ title: 'mantine-modal-title' }}>
      {children}
    </MModal>
  );
}
