-- Salary: employees, hand-entered attendance, advances and fines, paid holidays, and the monthly pay run.
-- The thumb print machine import (thumb_punch) is added later.
CREATE TABLE employee (
  id             bigserial PRIMARY KEY,
  code           text NOT NULL,
  name_en        text NOT NULL,
  name_bn        text,
  monthly_salary numeric(12,2) NOT NULL CHECK (monthly_salary >= 0),
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     bigint REFERENCES app_user (id),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     bigint REFERENCES app_user (id),
  deleted_at     timestamptz,
  deleted_by     bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX employee_code_key ON employee (lower(code)) WHERE deleted_at IS NULL;

-- One row per day the worker was present. A day with no row is absent unless it is a Friday or a paid holiday.
CREATE TABLE attendance (
  id          bigserial PRIMARY KEY,
  employee_id bigint NOT NULL REFERENCES employee (id),
  work_date   date NOT NULL,
  ot_hours    numeric(5,2) NOT NULL DEFAULT 0 CHECK (ot_hours >= 0),
  method      text NOT NULL DEFAULT 'manual' CHECK (method IN ('thumb', 'manual')),
  reason      text,
  created_by  bigint REFERENCES app_user (id),
  UNIQUE (employee_id, work_date)
);

CREATE TABLE holiday (
  holiday_date date PRIMARY KEY,
  name         text NOT NULL
);

CREATE TABLE pay_run (
  id               bigserial PRIMARY KEY,
  employee_id      bigint NOT NULL REFERENCES employee (id),
  period           date NOT NULL,                       -- first day of the month
  days_in_month    smallint NOT NULL CHECK (days_in_month BETWEEN 28 AND 31),
  absent_days      numeric(4,1) NOT NULL,
  ot_days          numeric(5,2) NOT NULL,
  monthly_salary   numeric(12,2) NOT NULL,              -- copied from the employee, so an old month never changes
  absent_deduction numeric(14,2) NOT NULL,
  ot_amount        numeric(14,2) NOT NULL,
  advance_deducted numeric(14,2) NOT NULL DEFAULT 0,
  fine_deducted    numeric(14,2) NOT NULL DEFAULT 0,
  net              numeric(14,2) NOT NULL,
  received_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       bigint REFERENCES app_user (id),
  deleted_at       timestamptz,
  deleted_by       bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX pay_run_once ON pay_run (employee_id, period) WHERE deleted_at IS NULL;

CREATE TABLE pay_adjustment (
  id          bigserial PRIMARY KEY,
  employee_id bigint NOT NULL REFERENCES employee (id),
  entry_date  date NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('advance', 'fine')),
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  note        text,
  pay_run_id  bigint REFERENCES pay_run (id),           -- empty until taken off a pay run
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE INDEX pay_adjustment_emp_idx ON pay_adjustment (employee_id, entry_date);
