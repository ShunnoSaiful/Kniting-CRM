-- The client's Monthly Salary sheet: designation, work days, and the extra amounts added to a month's pay.
ALTER TABLE employee ADD COLUMN designation text;

ALTER TABLE pay_run
  ADD COLUMN work_days        smallint,                       -- days in the month less Fridays and paid holidays
  ADD COLUMN allowance        numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN double_mc        numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN night_bill       numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN attendance_bonus numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN mobile_bill      numeric(14,2) NOT NULL DEFAULT 0;

-- Advance and fine are taken off; the others are added on, all entered the same way and picked up by the month's pay run.
ALTER TABLE pay_adjustment DROP CONSTRAINT pay_adjustment_kind_check;
ALTER TABLE pay_adjustment ADD CONSTRAINT pay_adjustment_kind_check
  CHECK (kind IN ('advance', 'fine', 'allowance', 'double_mc', 'night_bill', 'attendance_bonus', 'mobile_bill'));
