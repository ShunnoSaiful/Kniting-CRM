-- Expense: a monthly cash book (money spent and cash received), the category list, and the Debit Balance register.
CREATE TABLE expense_category (
  id          bigserial PRIMARY KEY,
  name_en     text NOT NULL,
  name_bn     text,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX expense_category_name_key ON expense_category (lower(name_en)) WHERE deleted_at IS NULL;

CREATE TABLE cash_entry (
  id          bigserial PRIMARY KEY,
  entry_date  date NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('expense', 'cash_received')),
  category_id bigint REFERENCES expense_category (id),
  description text,
  received_by text,                                       -- expense rows only
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  voucher_no  text UNIQUE,                                -- Debit Voucher number, 001, 002 ... expense rows only
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id),
  CHECK ((kind = 'expense') = (category_id IS NOT NULL))
);
CREATE INDEX cash_entry_date_idx ON cash_entry (entry_date, id);

CREATE TABLE debit_balance (
  id          bigserial PRIMARY KEY,
  period      date NOT NULL,                              -- first day of the month the row starts in
  name        text NOT NULL,                              -- a party, a bill such as Floor Rent, or a loan
  party_id    bigint REFERENCES party (id),
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  note        text,
  cleared_on  date,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
