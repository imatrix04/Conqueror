// Ce qu'un entrepôt range (bois, blé, patates), et la limite fixée pour chaque objet.
// Le serveur refait les mêmes calculs : voir electron/server.cjs.
import type { Crop } from './farming';

export type Item = 'wood' | Crop | 'flour' | 'wool' | 'stone';

export const ITEMS: readonly Item[] = ['wood', 'wheat', 'potato', 'flour', 'wool', 'stone'];

export const ITEM_NAMES: Record<Item, string> = { wood: 'Bois', wheat: 'Blé', potato: 'Patates', flour: 'Farine', wool: 'Laine', stone: 'Pierre' };

/** Quantité de chaque objet. */
export type Stock = Record<Item, number>;

/** Place d'un entrepôt, sans et avec un magasinier. */
export const STORAGE_CAPACITY = 50;
export const KEPT_CAPACITY = 100;

/** Répartition de départ de la place d'un entrepôt sans magasinier (le total fait sa capacité). */
export const DEFAULT_LIMITS: Stock = { wood: 16, wheat: 8, potato: 8, flour: 6, wool: 6, stone: 6 };

export const emptyStock = (): Stock => ({ wood: 0, wheat: 0, potato: 0, flour: 0, wool: 0, stone: 0 });

/** Un contenu complet, même si la construction n'en porte qu'une partie. */
export const stockOf = ({ stock }: { stock?: Partial<Stock> }): Stock => ({ ...emptyStock(), ...stock });

export const limitsOf = ({ limits }: { limits?: Partial<Stock> }): Stock => ({ ...DEFAULT_LIMITS, ...limits });

/** Plus haute limite qu'on peut donner à cet objet : la place se partage entre tous les objets. */
export function maxLimit(storage: { limits?: Partial<Stock> }, item: Item, capacity: number): number {
  const limits = limitsOf(storage);
  const others = ITEMS.reduce((sum, other) => sum + (other === item ? 0 : limits[other]), 0);
  return Math.max(0, capacity - others);
}

export const totalOf = (stock: Partial<Stock>): number => ITEMS.reduce((sum, item) => sum + (stock[item] ?? 0), 0);

/** Quantité d'un objet dans l'ensemble de ces entrepôts. */
export const countOf = (storages: readonly { stock?: Partial<Stock> }[], item: Item): number =>
  storages.reduce((sum, s) => sum + (s.stock?.[item] ?? 0), 0);

/** Les denrées de ces entrepôts. */
export const foodIn = (storages: readonly { stock?: Partial<Stock> }[]): Record<Crop, number> => ({
  wheat: countOf(storages, 'wheat'),
  potato: countOf(storages, 'potato'),
});

export function storageCapacity(kept: boolean): number {
  return kept ? KEPT_CAPACITY : STORAGE_CAPACITY;
}

/** Place pour cet objet : sous sa limite, et dans la place totale de l'entrepôt. */
export function roomFor(storage: { stock?: Partial<Stock>; limits?: Partial<Stock> }, item: Item, kept: boolean): number {
  const stock = stockOf(storage);
  const underLimit = limitsOf(storage)[item] - stock[item];
  return Math.max(0, Math.min(underLimit, storageCapacity(kept) - totalOf(stock)));
}

export interface Shelf {
  id: number;
  stock?: Partial<Stock>;
  limits?: Partial<Stock>;
}

/** Range `amount` de `item` dans les entrepôts, dans l'ordre. Ce qui ne rentre nulle part est perdu. */
export function deposit(
  storages: readonly Shelf[],
  item: Item,
  amount: number,
  kept: (id: number) => boolean,
): { stocks: [id: number, stock: Stock][]; stored: number } {
  let left = amount;
  const stocks: [number, Stock][] = [];
  for (const storage of storages) {
    const put = Math.min(left, roomFor(storage, item, kept(storage.id)));
    if (put <= 0) continue;
    left -= put;
    const stock = stockOf(storage);
    stocks.push([storage.id, { ...stock, [item]: stock[item] + put }]);
  }
  return { stocks, stored: amount - left };
}

/** Retire `amount` de `item` des entrepôts, dans l'ordre. */
export function withdraw(storages: readonly Shelf[], item: Item, amount: number): [id: number, stock: Stock][] {
  let due = amount;
  const stocks: [number, Stock][] = [];
  for (const storage of storages) {
    const stock = stockOf(storage);
    const taken = Math.min(stock[item], due);
    if (taken <= 0) continue;
    due -= taken;
    stocks.push([storage.id, { ...stock, [item]: stock[item] - taken }]);
  }
  return stocks;
}

/** Remplace le contenu des entrepôts désignés. */
export function applyStocks<T extends { id: number; stock?: Partial<Stock> }>(
  constructions: readonly T[],
  stocks: readonly [id: number, stock: Stock][],
): T[] {
  const changed = new Map(stocks);
  return constructions.map((c) => (changed.has(c.id) ? { ...c, stock: changed.get(c.id) } : c));
}
