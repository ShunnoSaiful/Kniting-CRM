import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import { useI18n } from '../i18n.jsx';

// Every warning or error message opens as a pop-up. useModal() returns warn(message).
const Ctx = createContext(() => {});
export const useModal = () => useContext(Ctx);

export function WarnProvider({ children }) {
  const { t } = useI18n();
  const [msg, setMsg] = useState(null);
  const warn = useCallback((m) => setMsg(m), []);
  // Existing inline error lines (<p class="error" role="alert">) become pop-ups too: hide the line, show its text in a dialog.
  useEffect(() => {
    const scan = () => {
      document.querySelectorAll('.error[role="alert"]').forEach((el) => {
        const text = (el.textContent || '').trim();
        if (!text || el.dataset.popped === text) return;
        el.dataset.popped = text;
        el.classList.add('popped');
        setMsg(text);
      });
    };
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, []);
  return (
    <Ctx.Provider value={warn}>
      {children}
      {msg && (
        <Modal title={t('warning')} onClose={() => setMsg(null)}>
          <p style={{ whiteSpace: 'pre-line' }}>{msg}</p>
          <div className="form-actions"><button type="button" autoFocus onClick={() => setMsg(null)}>OK</button></div>
        </Modal>
      )}
    </Ctx.Provider>
  );
}
