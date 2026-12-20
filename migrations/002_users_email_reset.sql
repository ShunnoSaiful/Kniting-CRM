-- Email address per user, used only for password reset links.
ALTER TABLE app_user ADD COLUMN email text;
CREATE UNIQUE INDEX app_user_email_key ON app_user (lower(email)) WHERE deleted_at IS NULL AND email IS NOT NULL;

-- Only a hash of the reset token is stored, so a database leak cannot be used to reset passwords.
CREATE TABLE password_reset (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES app_user (id),
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
