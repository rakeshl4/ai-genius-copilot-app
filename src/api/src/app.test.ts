import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { migrate } from './db/migrate.ts';
import { openDb } from './db/open.ts';
import { seedMenu } from './db/seed.ts';
import { MILK_OPTIONS, type MenuResponse } from '@zava-brew/shared';

let db: DatabaseSync;

type MenuBody = MenuResponse;

// Read seeded items from the database so tests survive menu and price changes.
const firstItems = (n: number) =>
  db.prepare('SELECT id, name, price_cents AS priceCents, takes_milk AS takesMilk FROM menu_items WHERE available = 1 ORDER BY id LIMIT ?').all(n) as {
    id: number;
    name: string;
    priceCents: number;
    takesMilk: number;
  }[];

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
  seedMenu(db);
});

afterEach(() => {
  db.close();
});

describe('GET /api/health', () => {
  it('returns { ok: true }', async () => {
    const res = await createApp(db).request('/api/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe('unknown routes', () => {
  it('return the error shape with 404', async () => {
    const res = await createApp(db).request('/api/nope');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'No route for GET /api/nope.' },
    });
  });
});

describe('GET /api/menu', () => {
  it('groups available items by category with integer cents', async () => {
    const res = await createApp(db).request('/api/menu');
    const body = (await res.json()) as MenuBody;

    expect(res.status).toBe(200);
    const categories = Object.entries(body);
    expect(categories.length).toBeGreaterThan(0);
    for (const [category, items] of categories) {
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item).toMatchObject({ category, available: true });
        expect(Number.isInteger(item.priceCents)).toBe(true);
        const row = db.prepare('SELECT takes_milk FROM menu_items WHERE id = ?').get(item.id) as { takes_milk: number };
        expect(item.takesMilk).toBe(row.takes_milk === 1);
      }
    }
    const [first] = firstItems(1);
    expect(categories.flatMap(([, items]) => items)).toContainEqual(
      expect.objectContaining({ ...first, takesMilk: first!.takesMilk === 1 }),
    );
  });

  it('omits unavailable items', async () => {
    const [first] = firstItems(1);
    db.prepare('UPDATE menu_items SET available = 0 WHERE id = ?').run(first!.id);
    const body = (await (await createApp(db).request('/api/menu')).json()) as MenuBody;

    expect(Object.values(body).flat().map((i) => i.id)).not.toContain(first!.id);
  });
});

describe('POST /api/orders', () => {
  const post = (body: unknown) =>
    createApp(db).request('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('prices on the server and saves the order and its lines', async () => {
    const [a, b] = firstItems(2);
    const res = await post({
      lines: [
        { itemId: a!.id, quantity: 2, ...(a!.takesMilk ? { milk: 'oat' } : {}) },
        { itemId: b!.id, quantity: 1, ...(b!.takesMilk ? { milk: 'full-cream' } : {}) },
      ],
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: 1, number: 1, totalCents: 2 * a!.priceCents + b!.priceCents,
      lines: [
        { itemId: a!.id, quantity: 2, milk: a!.takesMilk ? 'oat' : null },
        { itemId: b!.id, quantity: 1, milk: b!.takesMilk ? 'full-cream' : null },
      ],
    });
    expect(db.prepare('SELECT COUNT(*) AS n FROM order_lines').get()).toEqual({ n: 2 });
    expect(await (await post({ lines: [{ itemId: a!.id, quantity: 1, ...(a!.takesMilk ? { milk: 'skim' } : {}) }] })).json()).toMatchObject({ number: 2 });
  });

  it('ignores prices sent by the client', async () => {
    const [a] = firstItems(1);
    const res = await post({ lines: [{ itemId: a!.id, quantity: 1, ...(a!.takesMilk ? { milk: 'oat' } : {}), priceCents: 1, unitPriceCents: 1 }], totalCents: 1 });

    expect(await res.json()).toMatchObject({ totalCents: a!.priceCents });
    expect(db.prepare('SELECT unit_price_cents AS p FROM order_lines').get()).toEqual({ p: a!.priceCents });
  });

  const itemWithMilk = (takesMilk: boolean) =>
    db.prepare('SELECT id, price_cents AS priceCents FROM menu_items WHERE available = 1 AND takes_milk = ? ORDER BY id LIMIT 1')
      .get(Number(takesMilk)) as { id: number; priceCents: number };

  it.each(MILK_OPTIONS)('saves $value for a whole line without a surcharge', async ({ value }) => {
    const drink = itemWithMilk(true);
    const black = itemWithMilk(false);
    const lines = [
      { itemId: drink.id, quantity: 2, milk: value },
      { itemId: black.id, quantity: 1 },
    ];
    const res = await post({ lines });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      totalCents: 2 * drink.priceCents + black.priceCents,
      lines: [lines[0], { ...lines[1], milk: null }],
    });
    expect(db.prepare('SELECT item_id AS itemId, qty AS quantity, milk, unit_price_cents AS price FROM order_lines ORDER BY item_id').all())
      .toEqual([
        { itemId: drink.id, quantity: 2, milk: value, price: drink.priceCents },
        { itemId: black.id, quantity: 1, milk: null, price: black.priceCents },
      ].sort((a, b) => a.itemId - b.itemId));
  });

  it.each([undefined, 'unknown', null, 1, true, {}, []])('rejects invalid or missing milk (%j) without saving', async (milk) => {
    const drink = itemWithMilk(true);
    const black = itemWithMilk(false);
    const res = await post({ lines: [
      { itemId: black.id, quantity: 1 },
      { itemId: drink.id, quantity: 1, milk },
    ] });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'INVALID_ORDER', message: expect.any(String) } });
    expect(db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM order_lines').get()).toEqual({ n: 0 });
  });

  it('rejects milk on an ineligible drink', async () => {
    const black = itemWithMilk(false);
    const res = await post({ lines: [{ itemId: black.id, quantity: 1, milk: 'oat' }] });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'INVALID_ORDER', message: expect.any(String) } });
    expect(db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM order_lines').get()).toEqual({ n: 0 });
  });

  it('rejects unavailable items before requiring their milk', async () => {
    const drink = itemWithMilk(true);
    db.prepare('UPDATE menu_items SET available = 0 WHERE id = ?').run(drink.id);
    const res = await post({ lines: [{ itemId: drink.id, quantity: 1 }] });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: 'ITEM_NOT_FOUND' } });
    expect(db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
  });

  it('returns 404 for an unknown item and saves nothing', async () => {
    const res = await post({ lines: [{ itemId: 999, quantity: 1 }] });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'ITEM_NOT_FOUND', message: 'Menu item 999 does not exist.' } });
    expect(db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
  });

  it.each([
    ['an empty order', { lines: [] }],
    ['a missing lines field', {}],
    ['a negative quantity', { lines: [{ itemId: 1, quantity: -1 }] }],
    ['a zero quantity', { lines: [{ itemId: 1, quantity: 0 }] }],
    ['a fractional quantity', { lines: [{ itemId: 1, quantity: 1.5 }] }],
    ['a non-integer item id', { lines: [{ itemId: 'x', quantity: 1 }] }],
    ['a repeated item', { lines: [{ itemId: 1, quantity: 1 }, { itemId: 1, quantity: 1 }] }],
    ['invalid JSON', '{nope'],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await post(body);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'INVALID_ORDER' } });
  });
});
