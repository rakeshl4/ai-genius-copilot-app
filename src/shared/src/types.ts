export type MenuCategory = 'coffee' | 'tea' | 'cold';

export const MENU_CATEGORIES: readonly MenuCategory[] = ['coffee', 'tea', 'cold'];

export const MILK_OPTIONS = [
  { value: 'full-cream', label: 'Full cream' },
  { value: 'skim', label: 'Skim' },
  { value: 'oat', label: 'Oat' },
  { value: 'soy', label: 'Soy' },
  { value: 'almond', label: 'Almond' },
] as const;

export type Milk = (typeof MILK_OPTIONS)[number]['value'];

export function isMilk(value: unknown): value is Milk {
  return MILK_OPTIONS.some((option) => option.value === value);
}

export interface MenuItem {
  id: number;
  name: string;
  category: MenuCategory;
  description: string;
  /** Integer cents in AUD. */
  priceCents: number;
  available: boolean;
  takesMilk: boolean;
}

/** A line as stored on an order, with the price captured when the order was placed. */
export interface OrderLine {
  orderId: number;
  itemId: number;
  qty: number;
  unitPriceCents: number;
  milk: Milk | null;
}

export type OrderStatus = 'new';

export interface Order {
  id: number;
  number: number;
  status: OrderStatus;
  totalCents: number;
  /** ISO 8601, UTC. */
  createdAt: string;
}

/** Prices are always computed on the server; milk is required for eligible drinks. */
export interface NewOrder {
  lines: { itemId: number; quantity: number; milk?: Milk }[];
}
