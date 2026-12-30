ALTER TABLE menu_items ADD COLUMN takes_milk INTEGER NOT NULL DEFAULT 0 CHECK (takes_milk IN (0, 1));
ALTER TABLE order_lines ADD COLUMN milk TEXT CHECK (milk IS NULL OR milk IN ('full-cream', 'skim', 'oat', 'soy', 'almond'));

UPDATE menu_items SET takes_milk = 1 WHERE name IN (
  'Flat White', 'Latte', 'Cappuccino', 'Piccolo', 'Chai Latte', 'Hot Chocolate',
  'Iced Latte', 'Macchiato', 'Long Macchiato', 'Mocha', 'Magic', 'Dirty Chai',
  'Babyccino', 'Iced Coffee', 'Iced Chocolate'
);
