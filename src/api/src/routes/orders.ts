import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { isMilk, priceOrder } from '@zava-brew/shared';
import type { ApiErrorBody, CreateOrderResponse, NewOrder } from '@zava-brew/shared';
import { listAvailableMenu } from './menu.ts';

const MAX_LINES = 50;
const MAX_QUANTITY = 20;

const invalid = (message: string): { status: 400; body: ApiErrorBody } => ({
  status: 400,
  body: { error: { code: 'INVALID_ORDER', message } },
});

/** Validates order fields; untrusted prices and other fields are ignored. */
function parseNewOrder(body: unknown): NewOrder | ReturnType<typeof invalid> {
  const rawLines = (body as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    return invalid('An order needs at least one line.');
  }
  if (rawLines.length > MAX_LINES) {
    return invalid(`An order can have at most ${MAX_LINES} lines.`);
  }
  const lines: NewOrder['lines'] = [];
  for (const raw of rawLines) {
    const { itemId, quantity, milk } = (raw ?? {}) as { itemId?: unknown; quantity?: unknown; milk?: unknown };
    if (!Number.isInteger(itemId)) {
      return invalid('Each line needs an integer itemId.');
    }
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > MAX_QUANTITY) {
      return invalid(`Each quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
    }
    if (milk !== undefined && !isMilk(milk)) {
      return invalid('Milk must be full cream, skim, oat, soy or almond.');
    }
    lines.push({
      itemId: itemId as number,
      quantity: quantity as number,
      ...(milk === undefined ? {} : { milk }),
    });
  }
  const ids = new Set(lines.map((l) => l.itemId));
  if (ids.size !== lines.length) {
    return invalid('Each item can appear on only one line.');
  }
  return { lines };
}

export function orderRoutes(db: DatabaseSync) {
  const routes = new Hono();

  routes.post('/', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = parseNewOrder(body);
    if ('status' in parsed) {
      return c.json<ApiErrorBody>(parsed.body, parsed.status);
    }

    const menu = listAvailableMenu(db);
    const known = new Set(menu.map((item) => item.id));
    const missing = parsed.lines.find((line) => !known.has(line.itemId));
    if (missing) {
      return c.json<ApiErrorBody>(
        { error: { code: 'ITEM_NOT_FOUND', message: `Menu item ${missing.itemId} does not exist.` } },
        404,
      );
    }

    const byId = new Map(menu.map((item) => [item.id, item]));
    for (const line of parsed.lines) {
      const item = byId.get(line.itemId)!;
      if (item.takesMilk && line.milk === undefined) {
        const error = invalid(`Menu item ${line.itemId} needs a milk choice.`);
        return c.json<ApiErrorBody>(error.body, error.status);
      }
      if (!item.takesMilk && line.milk !== undefined) {
        const error = invalid(`Menu item ${line.itemId} does not take milk.`);
        return c.json<ApiErrorBody>(error.body, error.status);
      }
    }

    const priced = priceOrder(parsed.lines, menu);
    const milkById = new Map(parsed.lines.map((line) => [line.itemId, line.milk ?? null]));
    const savedLines: CreateOrderResponse['lines'] = priced.lines.map(({ itemId, quantity }) => ({
      itemId,
      quantity,
      milk: milkById.get(itemId)!,
    }));

    db.exec('BEGIN IMMEDIATE');
    try {
      const { next } = db.prepare('SELECT COALESCE(MAX(number), 0) + 1 AS next FROM orders').get() as { next: number };
      const { lastInsertRowid } = db
        .prepare('INSERT INTO orders (number, status, total_cents, created_at) VALUES (?, ?, ?, ?)')
        .run(next, 'new', priced.totalCents, new Date().toISOString());
      const id = Number(lastInsertRowid);
      const insertLine = db.prepare(
        'INSERT INTO order_lines (order_id, item_id, qty, unit_price_cents, milk) VALUES (?, ?, ?, ?, ?)',
      );
      for (const line of priced.lines) {
        insertLine.run(id, line.itemId, line.quantity, line.unitPriceCents, milkById.get(line.itemId)!);
      }
      db.exec('COMMIT');
      return c.json<CreateOrderResponse>({ id, number: next, totalCents: priced.totalCents, lines: savedLines }, 201);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });

  return routes;
}
