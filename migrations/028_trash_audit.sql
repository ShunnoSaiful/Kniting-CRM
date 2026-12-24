-- Restoring an item from the trash and deleting it for good are audited events.
ALTER TABLE audit_log DROP CONSTRAINT audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check
  CHECK (action IN ('create', 'update', 'delete', 'warning', 'override', 'approve', 'unapprove', 'restore', 'purge'));
