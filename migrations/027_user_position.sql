-- The position of a user comes from the employee table (its designation).
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS position text;
