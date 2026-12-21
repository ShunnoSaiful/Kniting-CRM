-- Safe to run on a database that already got the earlier 018_bank_roles.sql (same tables, plus the since-removed roles table).
-- Bank accounts with deposit/withdraw entries.
CREATE TABLE IF NOT EXISTS bank_account (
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
CREATE UNIQUE INDEX IF NOT EXISTS bank_account_no_key ON bank_account (lower(bank_name), account_no) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS bank_txn (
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
CREATE INDEX IF NOT EXISTS bank_txn_account_idx ON bank_txn (account_id, txn_date, id);

DROP TABLE IF EXISTS app_role;
