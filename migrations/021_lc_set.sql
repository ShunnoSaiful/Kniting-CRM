-- An LC Doc is now a set of pages (Bill of Exchange x2, Delivery Challan, Commercial Invoice, Packing List, Truck Challan)
-- made from the uploaded LC PDF, a Proforma Invoice and the details the user types. The uploaded PDF stays attached.
ALTER TABLE lc_doc
  ADD COLUMN pi_id bigint REFERENCES proforma_invoice (id),
  ADD COLUMN doc_date date,
  ADD COLUMN challan_no text,
  ADD COLUMN challan_serial int,
  ADD COLUMN data jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN updated_at timestamptz,
  ADD COLUMN updated_by bigint REFERENCES app_user (id);
