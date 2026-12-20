-- Bank accounts with deposit/withdraw entries, and Roles (named permission sets an Admin can apply to users).
CREATE TABLE bank_account (
  id          bigserial PRIMARY KEY,
  holder_name text NOT NULL,
  bank_name   text NOT NULL,
  account_no  text NOT NULL,
  branch      text,
  routing_no  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX bank_account_no_key ON bank_account (lower(bank_name), account_no) WHERE deleted_at IS NULL;

CREATE TABLE bank_txn (
  id          bigserial PRIMARY KEY,
  account_id  bigint NOT NULL REFERENCES bank_account (id),
  txn_date    date NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('deposit', 'withdraw')),
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE INDEX bank_txn_account_idx ON bank_txn (account_id, txn_date, id);

CREATE TABLE app_role (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  permissions jsonb NOT NULL DEFAULT '[]',
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX app_role_name_key ON app_role (lower(name)) WHERE deleted_at IS NULL;
