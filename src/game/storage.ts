// L'entrepôt à bois : son emprise au sol, ce qui l'empêche d'être posé, ses collisions.
import { MAP_SIZE } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { resample, roadAt, ROAD_HALF_WIDTH, type Road, type RoadPoint } from './roads';
import { TREE_RADIUS, type Tree } from './trees';

export const STORAGE_WIDTH = 4;
export const STORAGE_DEPTH = 3;
/** Distance à laquelle on peut déposer son bois. Voir aussi electron/server.cjs. */
export const STORE_REACH = 2.5;

export interface Footprint {
  x: number;
  z: number;
  /** Demi-largeur et demi-profondeur, selon les axes de la carte. */
  hx: number;
  hz: number;
}

/**
 * Un entrepôt est décrit par deux points : son centre, puis un point à une
 * unité devant sa façade. Il est tourné par quarts de tour.
 */
export function storagePoints([x, z]: RoadPoint, quarter: number): RoadPoint[] {
  const [dx, dz] = [[0, -1], [-1, 0], [0, 1], [1, 0]][((quarter % 4) + 4) % 4];
  const round = (value: number) => Math.round(value * 100) / 100;
  return [
    [round(x), round(z)],
    [round(x + dx), round(z + dz)],
  ];
}

export function footprint(points: readonly RoadPoint[]): Footprint {
  const [[x, z], [fx]] = points;
  const sideways = Math.abs(fx - x) > 0.5;
  return { x, z, hx: (sideways ? STORAGE_DEPTH : STORAGE_WIDTH) / 2, hz: (sideways ? STORAGE_WIDTH : STORAGE_DEPTH) / 2 };
}

export function distanceToFootprint(area: Footprint, x: number, z: number): number {
  return Math.hypot(Math.max(0, Math.abs(x - area.x) - area.hx), Math.max(0, Math.abs(z - area.z) - area.hz));
}

/** Tracé fictif qui aplanit le terrain et écarte l'herbe sous l'entrepôt. */
export function padOf(points: readonly RoadPoint[]): RoadPoint[] {
  const { x, z, hx, hz } = footprint(points);
  const along = hx > hz ? [hx - 0.8, 0] : [0, hz - 0.8];
  return [
    [x - along[0], z - along[1]],
    [x, z],
    [x + along[0], z + along[1]],
  ];
}

/** Vrai si un tracé (route ou clôture, de demi-largeur `width`) traverse l'entrepôt. */
export function pathHitsStorage(path: readonly RoadPoint[], storages: readonly Road[], width: number): boolean {
  const dense = resample(path, 0.3);
  return storages.some((s) => {
    const area = footprint(s.points);
    return dense.some(([x, z]) => distanceToFootprint(area, x, z) < width);
  });
}

/** Ce qui empêche de poser un entrepôt ici, ou `null` si la place est libre. */
export function storageObstacle(
  points: readonly RoadPoint[],
  trees: readonly Tree[],
  rivers: readonly River[],
  roads: readonly Road[],
  fences: readonly Road[],
  storages: readonly Road[],
): string | null {
  const area = footprint(points);
  const { x, z, hx, hz } = area;
  const limit = MAP_SIZE / 2 - 2;
  if (Math.abs(x) + hx > limit || Math.abs(z) + hz > limit) return 'trop près du bord de la carte';
  if (trees.some((t) => distanceToFootprint(area, t.x, t.z) < TREE_RADIUS * t.scale)) return 'un arbre gêne';

  // Quelques points répartis sur l'emprise suffisent pour l'eau et les routes.
  const samples: RoadPoint[] = [];
  for (let i = -1; i <= 1; i += 0.5) {
    for (let j = -1; j <= 1; j += 0.5) samples.push([x + i * hx, z + j * hz]);
  }
  if (samples.some(([px, pz]) => riverDistance(rivers, px, pz) < RIVER_HALF_WIDTH + 1.5)) return 'trop près de l’eau';
  if (samples.some(([px, pz]) => roadAt(roads, px, pz) !== undefined)) return 'une route passe ici';
  if (pathHitsAny(fences, area, 0.3)) return 'une clôture passe ici';
  const overlaps = storages.some((s) => {
    const other = footprint(s.points);
    return Math.abs(other.x - x) < other.hx + hx + 0.4 && Math.abs(other.z - z) < other.hz + hz + 0.4;
  });
  return overlaps ? 'un autre bâtiment est là' : null;
}

function pathHitsAny(paths: readonly Road[], area: Footprint, width: number): boolean {
  return paths.some((p) => resample(p.points, 0.3).some(([x, z]) => distanceToFootprint(area, x, z) < width));
}

/** Repousse un cercle de rayon `radius` hors des entrepôts. */
export function pushOutOfStorages(storages: readonly Road[], x: number, z: number, radius: number): RoadPoint {
  for (const { points } of storages) {
    const area = footprint(points);
    const overX = area.hx + radius - Math.abs(x - area.x);
    const overZ = area.hz + radius - Math.abs(z - area.z);
    if (overX <= 0 || overZ <= 0) continue;
    // Sortie par le côté le plus proche.
    if (overX < overZ) x += (Math.sign(x - area.x) || 1) * overX;
    else z += (Math.sign(z - area.z) || 1) * overZ;
  }
  return [x, z];
}

/** Demi-largeur d'une route, pour vérifier qu'elle ne traverse pas un bâtiment. */
export const ROAD_CLEARANCE = ROAD_HALF_WIDTH;
