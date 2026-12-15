// Ce que coûtent les constructions, et comment on les paie.
// Le serveur refait les mêmes calculs : voir electron/server.cjs.
import type { Kind } from './constructions';
import { isPlant, PLANT_COST } from './plants';
import type { RoadPoint } from './roads';
import { countOf, withdraw, type Shelf, type Stock } from './stock';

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
/** Prix d'un moulin. */
export const MILL_COST = 12;
/** Prix d'un lampadaire. */
export const LAMP_COST = 1;
/** Prix d'une scierie. */
export const SAWMILL_COST = 10;
/** Prix d'une carrière. */
export const QUARRY_COST = 12;
/** Prix d'un pré. */
export const PASTURE_COST = 5;
/** Prix d'une maison. */
export const HOUSE_COST = 8;

/** Bois à payer pour construire ; les routes sont gratuites. */
export function buildCost(kind: Kind, path: readonly RoadPoint[]): number {
  if (kind === 'fence') return fenceCost(path);
  if (kind === 'house') return HOUSE_COST;
  if (kind === 'lamp') return LAMP_COST;
  if (isPlant(kind)) return PLANT_COST;
  if (kind === 'pasture') return PASTURE_COST;
  if (kind === 'sawmill') return SAWMILL_COST;
  if (kind === 'quarry') return QUARRY_COST;
  if (kind === 'mill') return MILL_COST;
  return kind === 'storage' ? STORAGE_COST : 0;
}

export interface Payment {
  /** Bois porté restant. */
  carried: number;
  /** Nouveau contenu des entrepôts mis à contribution. */
  stocks: [id: number, stock: Stock][];
}

/** Paie avec le bois porté, puis avec les entrepôts. `null` s'il n'y a pas assez. */
export function pay(cost: number, carried: number, storages: readonly Shelf[]): Payment | null {
  if (cost > countOf(storages, 'wood') + carried) return null;
  return { carried: Math.max(0, carried - cost), stocks: withdraw(storages, 'wood', Math.max(0, cost - carried)) };
}
