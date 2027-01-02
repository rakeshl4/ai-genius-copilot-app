import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from './migrate.ts';
import { openDb } from './open.ts';

let db: DatabaseSync;
let dir: string;

beforeEach(() => {
  db = openDb(':memory:');
  dir = mkdtempSync(join(tmpdir(), 'zava-migrations-'));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const tableNames = () =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
    (row) => row.name,
  );

describe('migrate', () => {
  it('applies the bundled migrations once', () => {
    expect(migrate(db)).toEqual(['001_init.sql', '002_menu_orders.sql', '003_milk.sql']);
    expect(migrate(db)).toEqual([]);
  });

  it('constrains eligibility and milk while allowing milk-free lines', () => {
    migrate(db);
    db.exec("INSERT INTO menu_items (id, name, category, price_cents, takes_milk) VALUES (1, 'Test drink', 'coffee', 100, 1)");
    expect(() => db.exec('UPDATE menu_items SET takes_milk = 2')).toThrow();
    db.exec("INSERT INTO orders (id, number, total_cents, created_at) VALUES (1, 1, 100, '2026-01-01T00:00:00Z')");
    const insert = db.prepare('INSERT INTO order_lines (order_id, item_id, qty, unit_price_cents, milk) VALUES (1, 1, 1, 100, ?)');
    expect(() => insert.run('unknown')).toThrow();
    insert.run(null);
    expect(db.prepare('SELECT milk FROM order_lines').get()).toEqual({ milk: null });
  });

  it('applies pending files in filename order and ignores non-migration files', () => {
    writeFileSync(join(dir, '002_add_b.sql'), 'ALTER TABLE a ADD COLUMN b TEXT;');
    writeFileSync(join(dir, '001_create_a.sql'), 'CREATE TABLE a (id INTEGER PRIMARY KEY);');
    writeFileSync(join(dir, 'notes.txt'), 'not a migration');

    expect(migrate(db, dir)).toEqual(['001_create_a.sql', '002_add_b.sql']);
    expect(tableNames()).toEqual(['a', 'migrations']);
  });

  it('rolls back a failing migration and does not record it', () => {
    writeFileSync(join(dir, '001_bad.sql'), 'CREATE TABLE ok (id INTEGER); NOT VALID SQL;');

    expect(() => migrate(db, dir)).toThrow('Migration 001_bad.sql failed');
    expect(tableNames()).toEqual(['migrations']);
    expect(db.prepare('SELECT COUNT(*) AS n FROM migrations').get()).toEqual({ n: 0 });
  });
});
