import { createContext, useContext } from 'react';
import { useLocation } from 'react-router-dom';

// The signed-in user, so deep components can check ticks without passing `user` down.
export const UserContext = createContext(null);

// canDo(user, 'store', 'can_edit'): the Admin can do everything; others need the tick for that module.
export const canDo = (user, module, action) => !!user && (user.is_admin || !!user.permissions?.[module]?.[action]);

// A page's menu name is not always its permission module (Doc pages share `doc`, Credit Voucher uses `bill`).
const MODULE_OF_ROUTE = { doc_profile: 'doc', doc_quotation: 'doc', doc_files: 'doc', doc_lc: 'doc', doc_notice: 'doc', credit_voucher: 'bill', expense: 'expense' };
export function useRouteModule() {
  const seg = useLocation().pathname.split('/')[1] || '';
  return MODULE_OF_ROUTE[seg] || seg;
}

// Shows its children only when the user may print from the current page (or from `module` if given).
export function PrintGate({ module, children }) {
  const user = useContext(UserContext);
  const route = useRouteModule();
  return canDo(user, module || route, 'can_print') ? children : null;
}
