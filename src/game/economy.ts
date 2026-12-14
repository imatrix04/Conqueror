// Ce que coûtent les constructions, et comment on les paie.
// Le serveur refait les mêmes calculs : voir electron/server.cjs.
import type { Kind } from './constructions';
import type { RoadPoint } from './roads';

/** Longueur d'une travée de clôture, d'un poteau au suivant. */
export const FENCE_SECTION = 1.6;
/** Nombre de travées payées par une unité de bois. */
export const SECTIONS_PER_WOOD = 2;

export function fenceSections(path: readonly RoadPoint[]): number {
  let length = 0;
  for (let i = 1; i < path.length; i++) length += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  const full = Math.floor(length / FENCE_SECTION);
  // Un petit reste ne fait pas une travée de plus.
  return Math.max(1, full + (length - full * FENCE_SECTION > FENCE_SECTION / 4 ? 1 : 0));
}

export function fenceCost(path: readonly RoadPoint[]): number {
  return Math.ceil(fenceSections(path) / SECTIONS_PER_WOOD);
}

/** Prix d'un entrepôt à bois. */
export const STORAGE_COST = 6;
/** Prix d'une maison. */
export const HOUSE_COST = 8;

/** Bois à payer pour construire ; les routes sont gratuites. */
export function buildCost(kind: Kind, path: readonly RoadPoint[]): number {
  if (kind === 'fence') return fenceCost(path);
  if (kind === 'house') return HOUSE_COST;
  return kind === 'storage' ? STORAGE_COST : 0;
}

export interface Payment {
  /** Bois porté restant. */
  carried: number;
  /** Nouveau stock des entrepôts mis à contribution. */
  stocks: [id: number, stock: number][];
}

/** Paie avec le bois porté, puis avec les entrepôts. `null` s'il n'y a pas assez. */
export function pay(cost: number, carried: number, storages: readonly { id: number; stock?: number }[]): Payment | null {
  const total = storages.reduce((sum, s) => sum + (s.stock ?? 0), carried);
  if (cost > total) return null;
  let due = Math.max(0, cost - carried);
  const stocks: Payment['stocks'] = [];
  for (const { id, stock = 0 } of storages) {
    const taken = Math.min(stock, due);
    if (taken === 0) continue;
    due -= taken;
    stocks.push([id, stock - taken]);
  }
  return { carried: Math.max(0, carried - cost), stocks };
}
