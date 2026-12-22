-- Yarn Delivery / Yarn Return lines say which yarn (count, brand, lot) of the Job moved.
ALTER TABLE yarn_movement ADD COLUMN IF NOT EXISTS yarn_count text;
ALTER TABLE yarn_movement ADD COLUMN IF NOT EXISTS yarn_brand text;
ALTER TABLE yarn_movement ADD COLUMN IF NOT EXISTS yarn_lot   text;
