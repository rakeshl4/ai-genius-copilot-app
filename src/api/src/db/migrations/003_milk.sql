ALTER TABLE menu_items ADD COLUMN takes_milk INTEGER NOT NULL DEFAULT 0 CHECK (takes_milk IN (0, 1));

ALTER TABLE order_lines ADD COLUMN milk TEXT CHECK (milk IN ('full-cream', 'skim', 'oat', 'soy', 'almond'));
