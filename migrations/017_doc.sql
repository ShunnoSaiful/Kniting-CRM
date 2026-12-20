-- Doc module: company profile, price quotation and notice records; uploaded company documents; proforma invoices; LC documents.
CREATE TABLE doc_record (
  id bigserial PRIMARY KEY,
  section text NOT NULL CHECK (section IN ('profile', 'quotation', 'notice')),
  description text NOT NULL,
  doc_date date,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by bigint REFERENCES app_user(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by bigint REFERENCES app_user(id),
  deleted_at timestamptz, deleted_by bigint REFERENCES app_user(id)
);
CREATE INDEX doc_record_section ON doc_record (section) WHERE deleted_at IS NULL;

CREATE TABLE doc_file (
  id bigserial PRIMARY KEY,
  description text NOT NULL,
  file_name text NOT NULL,
  mime text NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), created_by bigint REFERENCES app_user(id),
  deleted_at timestamptz, deleted_by bigint REFERENCES app_user(id)
);

CREATE TABLE proforma_invoice (
  id bigserial PRIMARY KEY,
  party_id bigint NOT NULL REFERENCES party(id),
  pi_no text NOT NULL,
  pi_year int NOT NULL,
  pi_serial int NOT NULL,
  doc_date date NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by bigint REFERENCES app_user(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by bigint REFERENCES app_user(id),
  deleted_at timestamptz, deleted_by bigint REFERENCES app_user(id)
);
CREATE UNIQUE INDEX proforma_invoice_no ON proforma_invoice (pi_no);

CREATE TABLE lc_doc (
  id bigserial PRIMARY KEY,
  party_id bigint NOT NULL REFERENCES party(id),
  description text NOT NULL,
  file_name text NOT NULL,
  content bytea NOT NULL,
  m_dia text, f_dia text, fabric_type text, buyer text, order_no text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by bigint REFERENCES app_user(id),
  deleted_at timestamptz, deleted_by bigint REFERENCES app_user(id)
);
CREATE INDEX lc_doc_party ON lc_doc (party_id) WHERE deleted_at IS NULL;
