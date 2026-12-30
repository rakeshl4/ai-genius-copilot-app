import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { migrate } from './db/migrate.ts';
import { openDb } from './db/open.ts';
import { seedMenu } from './db/seed.ts';
import { MILK_OPTIONS } from '@zava-brew/shared';

let db: DatabaseSync;

type MenuBody = Record<string, { id: number; name: string; priceCents: number; available: boolean; takesMilk: boolean }[]>;

// Read seeded items from the database so tests survive menu and price changes.
const firstItems = (n: number) =>
  (db.prepare('SELECT id, name, price_cents AS priceCents, takes_milk AS takesMilk FROM menu_items WHERE available = 1 ORDER BY id LIMIT ?').all(n) as {
    id: number;
    name: string;
    priceCents: number;
    takesMilk: number;
  }[]).map((item) => ({ ...item, takesMilk: item.takesMilk === 1 }));

const requestLine = (item: ReturnType<typeof firstItems>[number], quantity = 1) => ({
  itemId: item.id, quantity, ...(item.takesMilk ? { milk: 'full-cream' } : {}),
});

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
      }
    }
    const [first] = firstItems(1);
    expect(categories.flatMap(([, items]) => items)).toContainEqual(expect.objectContaining(first));
  });

  it('omits unavailable items', async () => {
    const [first] = firstItems(1);
    db.prepare('UPDATE menu_items SET available = 0 WHERE id = ?').run(first!.id);
    const body = (await (await createApp(db).request('/api/menu')).json()) as MenuBody;

    expect(Object.values(body).flat().map((i) => i.id)).not.toContain(first!.id);
  });

  it('exposes the seeded milk eligibility, including the named exclusions', async () => {
    const body = (await (await createApp(db).request('/api/menu')).json()) as MenuBody;
    const items = Object.values(body).flat();
    const exclusions = new Set(['Long Black', 'Short Black', 'Iced Long Black', 'Cold Brew', 'English Breakfast', 'Peppermint Tea', 'Green Tea']);
    expect(items.filter((item) => exclusions.has(item.name))).toHaveLength(exclusions.size);
    for (const item of items) {
      expect(item.takesMilk).toBe(!exclusions.has(item.name));
    }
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
        requestLine(a!, 2),
        requestLine(b!),
      ],
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 1, number: 1, totalCents: 2 * a!.priceCents + b!.priceCents });
    expect(db.prepare('SELECT COUNT(*) AS n FROM order_lines').get()).toEqual({ n: 2 });
    expect(await (await post({ lines: [requestLine(a!)] })).json()).toMatchObject({ number: 2 });
  });

  it('ignores prices sent by the client', async () => {
    const [a] = firstItems(1);
    const res = await post({ lines: [{ ...requestLine(a!), priceCents: 1, unitPriceCents: 1 }], totalCents: 1 });

    expect(await res.json()).toMatchObject({ totalCents: a!.priceCents });
    expect(db.prepare('SELECT unit_price_cents AS p FROM order_lines').get()).toEqual({ p: a!.priceCents });
  });

  it.each(MILK_OPTIONS)('saves %s without changing the price', async (milk) => {
    const items = firstItems(100);
    const eligible = items.find((item) => item.takesMilk)!;
    const ineligible = items.find((item) => !item.takesMilk)!;
    const res = await post({ lines: [{ itemId: eligible.id, quantity: 2, milk }, requestLine(ineligible)] });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ totalCents: 2 * eligible.priceCents + ineligible.priceCents });
    expect(db.prepare('SELECT item_id AS itemId, milk FROM order_lines ORDER BY item_id').all())
      .toEqual(expect.arrayContaining([{ itemId: eligible.id, milk }, { itemId: ineligible.id, milk: null }]));
  });

  it.each([
    ['missing milk', undefined, true],
    ['unknown milk', 'rice', true],
    ['null milk', null, true],
    ['milk on an ineligible item', 'oat', false],
  ])('rejects %s without writing an order', async (_label, milk, takesMilk) => {
    const item = firstItems(100).find((candidate) => candidate.takesMilk === takesMilk)!;
    const res = await post({ lines: [{ itemId: item.id, quantity: 1, ...(milk !== undefined ? { milk } : {}) }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'INVALID_ORDER' } });
    expect(db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM order_lines').get()).toEqual({ n: 0 });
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
