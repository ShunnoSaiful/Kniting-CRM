-- Per-module ticks are now View, Create, Edit, Print and See money. (can_edit already exists from the first migration but was never used.)
ALTER TABLE user_permission ADD COLUMN can_print boolean NOT NULL DEFAULT false;
-- Anyone who could see a module before keeps the ability to print from it; nobody gets Edit by surprise.
UPDATE user_permission SET can_print = can_view, can_edit = false;
