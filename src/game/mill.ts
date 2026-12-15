// Le moulin : un meunier y transforme du blé en farine. Le serveur refait le même
// calcul : voir electron/server.cjs.
import { countOf, deposit, withdraw, type Shelf, type Stock } from './stock';

/** Temps entre deux fournées, en secondes. */
export const MILL_SECONDS = 20;
export const MILL_WHEAT = 2;
export const MILL_FLOUR = 1;

/**
 * Une fournée : MILL_WHEAT de blé deviennent MILL_FLOUR de farine. Renvoie les
 * entrepôts changés, ou `null` s'il manque du blé ou de la place pour la farine.
 */
export function grind(storages: readonly Shelf[], kept: (id: number) => boolean): [id: number, stock: Stock][] | null {
  if (countOf(storages, 'wheat') < MILL_WHEAT) return null;
  const made = deposit(storages, 'flour', MILL_FLOUR, kept);
  if (made.stored === 0) return null;
  // Le blé est pris après le dépôt : un entrepôt touché par les deux garde le dernier état.
  const changed = new Map<number, Stock>(made.stocks);
  const after = storages.map((s) => (changed.has(s.id) ? { ...s, stock: changed.get(s.id) } : s));
  for (const [id, stock] of withdraw(after, 'wheat', MILL_WHEAT)) changed.set(id, stock);
  return [...changed];
}
