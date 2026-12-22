-- HRM Employee: full profile. Salary rows can point at an employee and carry the joining date.
ALTER TABLE employee ADD COLUMN IF NOT EXISTS joining_date     date;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS father_name      text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS mother_name      text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS nid_no           text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS phone            text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS nominee_name     text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS nominee_phone    text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS nominee_relation text;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS photo            bytea;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS photo_mime       text;
ALTER TABLE salary_row ADD COLUMN IF NOT EXISTS employee_id  bigint REFERENCES employee (id);
ALTER TABLE salary_row ADD COLUMN IF NOT EXISTS joining_date date;
