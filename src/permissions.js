const { userFromToken } = require('./auth');

// Reads "Authorization: Bearer <token>" and puts the user on req.user.
async function authenticate(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const user = token ? await userFromToken(token) : null;
  if (!user) return res.status(401).json({ error: 'sign in required' });
  req.user = user;
  next();
}

// action: 'view' | 'create' | 'edit' | 'print' | 'money'. An Admin passes everything.
function requirePermission(module, action) {
  const column = { view: 'can_view', create: 'can_create', edit: 'can_edit', print: 'can_print', money: 'can_see_money' }[action];
  return (req, res, next) => {
    if (req.user.is_admin) return next();
    const p = req.user.permissions[module];
    if (p && p[column]) return next();
    res.status(403).json({ error: `no ${action} access to ${module}` });
  };
}

// Changing a saved entry needs the Edit tick for that module. Deleting (and system settings) stay with the Admin.
const requireEdit = (module) => requirePermission(module, 'edit');

// Delete and system settings belong to the Admin only. Nothing else grants them.
function requireAdmin(req, res, next) {
  if (req.user && req.user.is_admin) return next();
  res.status(403).json({ error: 'only an Admin can do this' });
}

module.exports = { authenticate, requirePermission, requireEdit, requireAdmin };
