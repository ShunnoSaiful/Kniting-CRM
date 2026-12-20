-- Authorizers: users the Admin names as allowed to approve challans. Each uploads their own signature picture.
ALTER TABLE app_user
  ADD COLUMN IF NOT EXISTS is_authorizer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS signature_image bytea,
  ADD COLUMN IF NOT EXISTS signature_mime text;
