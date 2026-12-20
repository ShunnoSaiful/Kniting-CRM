-- Salary is now one editable table per month (like the client's Google Sheet). It stays a draft until the Admin finalizes it; only a final sheet prints.
CREATE TABLE salary_sheet (
  period       date PRIMARY KEY CHECK (extract(day FROM period) = 1),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  finalized_by bigint REFERENCES app_user(id),
  finalized_at timestamptz,
  created_by   bigint NOT NULL REFERENCES app_user(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE salary_row (
  id               bigserial PRIMARY KEY,
  period           date NOT NULL REFERENCES salary_sheet(period),
  position         integer NOT NULL,
  name_en          text NOT NULL,
  name_bn          text,
  designation      text,
  gross            numeric(14,2) NOT NULL DEFAULT 0 CHECK (gross >= 0),
  dom              smallint NOT NULL CHECK (dom BETWEEN 1 AND 31),   -- days of month
  work_days        smallint NOT NULL DEFAULT 0 CHECK (work_days BETWEEN 0 AND 31),
  absent           numeric(4,1) NOT NULL DEFAULT 0 CHECK (absent >= 0),
  present          numeric(4,1) NOT NULL DEFAULT 0 CHECK (present >= 0),
  ot_days          numeric(4,1) NOT NULL DEFAULT 0 CHECK (ot_days >= 0),
  ot_allowance     numeric(14,2) NOT NULL DEFAULT 0 CHECK (ot_allowance >= 0),
  double_mc        numeric(14,2) NOT NULL DEFAULT 0 CHECK (double_mc >= 0),
  night_bill       numeric(14,2) NOT NULL DEFAULT 0 CHECK (night_bill >= 0),
  attendance_bonus numeric(14,2) NOT NULL DEFAULT 0 CHECK (attendance_bonus >= 0),
  mobile_bill      numeric(14,2) NOT NULL DEFAULT 0 CHECK (mobile_bill >= 0),
  deduction        numeric(14,2) NOT NULL DEFAULT 0 CHECK (deduction >= 0),   -- advance and fine
  created_by       bigint NOT NULL REFERENCES app_user(id),
  updated_by       bigint NOT NULL REFERENCES app_user(id),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE INDEX salary_row_period ON salary_row (period, position) WHERE deleted_at IS NULL;
