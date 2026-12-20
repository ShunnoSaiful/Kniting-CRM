-- Phase 1 foundation: party, app_user, user_permission, counter, audit_log.
-- Money is numeric(14,2). Every record table carries created/updated/deleted columns (soft delete).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE app_user (
  id            bigserial PRIMARY KEY,
  username      text NOT NULL,
  password_hash text NOT NULL,
  full_name     text NOT NULL,
  language      text NOT NULL DEFAULT 'bn' CHECK (language IN ('bn', 'en')),
  is_admin      boolean NOT NULL DEFAULT false,
  -- Store, Accounts and Production are only labels; they never grant anything by themselves.
  label         text CHECK (label IN ('store', 'accounts', 'production')),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    bigint REFERENCES app_user (id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    bigint REFERENCES app_user (id),
  deleted_at    timestamptz,
  deleted_by    bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX app_user_username_key ON app_user (lower(username)) WHERE deleted_at IS NULL;

-- One row per user and module. Edit and delete exist only so the schema can say "off for everyone
-- except Admin"; the application checks is_admin for them and ignores these two flags for now.
CREATE TABLE user_permission (
  id             bigserial PRIMARY KEY,
  user_id        bigint NOT NULL REFERENCES app_user (id),
  module         text NOT NULL,
  can_view       boolean NOT NULL DEFAULT false,
  can_create     boolean NOT NULL DEFAULT false,
  can_see_money  boolean NOT NULL DEFAULT false,
  can_edit       boolean NOT NULL DEFAULT false,
  can_delete     boolean NOT NULL DEFAULT false,
  UNIQUE (user_id, module)
);

CREATE TABLE party (
  id                  bigserial PRIMARY KEY,
  name_en             text NOT NULL,
  name_bn             text,
  phone               text,
  address             text,
  -- Opening balances are typed in at go-live, one pair per party.
  opening_receivable  numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_receivable >= 0),
  opening_payable     numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_payable >= 0),
  opening_as_of       date,
  active              boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          bigint REFERENCES app_user (id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          bigint REFERENCES app_user (id),
  deleted_at          timestamptz,
  deleted_by          bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX party_name_en_key ON party (lower(name_en)) WHERE deleted_at IS NULL;
CREATE INDEX party_name_en_trgm ON party USING gin (lower(name_en) gin_trgm_ops);
CREATE INDEX party_name_bn_trgm ON party USING gin (name_bn gin_trgm_ops);

-- One counter row per series and period. Taking the next number is an upsert that locks the row
-- until the surrounding transaction ends, so two saves can never receive the same number.
CREATE TABLE counter (
  series      text NOT NULL,   -- 'job', 'challan', 'bill'
  period      text NOT NULL,   -- '' for job, 'YYMM' (Asia/Dhaka) for challan and bill
  last_value  integer NOT NULL CHECK (last_value > 0),
  PRIMARY KEY (series, period)
);

CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  user_id     bigint REFERENCES app_user (id),
  table_name  text NOT NULL,
  row_id      bigint NOT NULL,
  action      text NOT NULL CHECK (action IN ('create', 'update', 'delete', 'warning', 'override')),
  old_values  jsonb,
  new_values  jsonb,
  reason      text
);
CREATE INDEX audit_log_row ON audit_log (table_name, row_id, at);
