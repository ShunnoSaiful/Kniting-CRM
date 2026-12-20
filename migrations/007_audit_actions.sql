-- Approving and un-approving a challan are audited events of their own.
ALTER TABLE audit_log DROP CONSTRAINT audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check
  CHECK (action IN ('create', 'update', 'delete', 'warning', 'override', 'approve', 'unapprove'));
