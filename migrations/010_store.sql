-- Store: consumables, spares and raw stock, with every movement in or out.
CREATE TABLE store_item (
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  category      text NOT NULL DEFAULT 'consumable' CHECK (category IN ('consumable', 'spare', 'raw')),
  unit          text NOT NULL DEFAULT 'pcs',
  reorder_level numeric(12,3) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    bigint REFERENCES app_user (id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    bigint REFERENCES app_user (id),
  deleted_at    timestamptz,
  deleted_by    bigint REFERENCES app_user (id)
);
CREATE UNIQUE INDEX store_item_name_key ON store_item (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE store_movement (
  id          bigserial PRIMARY KEY,
  item_id     bigint NOT NULL REFERENCES store_item (id),
  move_date   date NOT NULL,
  direction   text NOT NULL CHECK (direction IN ('in', 'out')),
  qty         numeric(12,3) NOT NULL CHECK (qty > 0),
  unit_cost   numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),   -- for stock coming in; money
  party_or_to text,                                                      -- supplier on "in", who took it on "out"
  remarks     text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES app_user (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES app_user (id),
  deleted_at  timestamptz,
  deleted_by  bigint REFERENCES app_user (id)
);
CREATE INDEX store_movement_item_idx ON store_movement (item_id, move_date);
