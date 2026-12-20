-- Payments by party: money received (Bill page, receivable side) and money paid (Sub-Contract, payable side).
CREATE TABLE payment (
  id                bigserial PRIMARY KEY,
  party_id          bigint NOT NULL REFERENCES party (id),
  direction         text NOT NULL CHECK (direction IN ('received', 'paid')),
  money_received_no text,
  method            text NOT NULL CHECK (method IN ('cash', 'account', 'cheque', 'lc')),
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  paid_on           date NOT NULL,
  note              text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        bigint REFERENCES app_user (id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        bigint REFERENCES app_user (id),
  deleted_at        timestamptz,
  deleted_by        bigint REFERENCES app_user (id)
);
CREATE INDEX payment_party_idx ON payment (party_id, direction, paid_on);
