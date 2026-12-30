export type MenuCategory = 'coffee' | 'tea' | 'cold';

export const MENU_CATEGORIES: readonly MenuCategory[] = ['coffee', 'tea', 'cold'];

export const MILK_OPTIONS = ['full-cream', 'skim', 'oat', 'soy', 'almond'] as const;
export type Milk = (typeof MILK_OPTIONS)[number];
export const DEFAULT_MILK: Milk = 'full-cream';
export const MILK_LABELS: Record<Milk, string> = {
  'full-cream': 'Full cream',
  skim: 'Skim',
  oat: 'Oat',
  soy: 'Soy',
  almond: 'Almond',
};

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

/** Prices are always computed on the server. */
export interface NewOrder {
  lines: { itemId: number; quantity: number; milk?: Milk }[];
}
