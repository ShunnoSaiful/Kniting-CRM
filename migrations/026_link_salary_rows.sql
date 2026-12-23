-- Older salary rows were typed by hand. Give each person an Employee record and link the rows, so Name, Designation, Salary and Joining Date come from Employee.
INSERT INTO employee (code, name_en, name_bn, designation, monthly_salary, created_by, updated_by)
SELECT 'E' || lpad((coalesce((SELECT max(substring(code from '^E(\d+)$')::int) FROM employee), 0) + row_number() OVER (ORDER BY n.name_en))::text, 3, '0'),
       n.name_en, n.name_bn, n.designation, n.gross, n.uid, n.uid
  FROM (SELECT DISTINCT ON (lower(name_en)) name_en, name_bn, designation, gross, created_by AS uid FROM salary_row
         WHERE employee_id IS NULL AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM employee e WHERE lower(e.name_en) = lower(salary_row.name_en) AND e.deleted_at IS NULL)
         ORDER BY lower(name_en), period DESC) n;
UPDATE salary_row r SET employee_id = e.id FROM employee e
 WHERE r.employee_id IS NULL AND r.deleted_at IS NULL AND e.deleted_at IS NULL AND lower(e.name_en) = lower(r.name_en);
