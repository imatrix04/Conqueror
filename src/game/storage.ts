// Les bâtiments (entrepôt, hôtel de ville) et les champs : emprise au sol, obstacles,
// collisions. Les champs se traversent à pied.
import type { Kind } from './constructions';
import { MAP_SIZE } from './core';
import { HOUSE_DEPTH, HOUSE_WIDTH } from './house';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { resample, roadAt, ROAD_HALF_WIDTH, type Road, type RoadPoint } from './roads';
import { TREE_RADIUS, type Tree } from './trees';

export const STORAGE_WIDTH = 4;
export const STORAGE_DEPTH = 3;
export const TOWNHALL_WIDTH = 6;
export const TOWNHALL_DEPTH = 5;
export const FIELD_SIZE = 4;
/** Un pré : assez grand pour une petite troupe de moutons. */
export const PASTURE_WIDTH = 10;
export const PASTURE_DEPTH = 8;
export const MILL_SIZE = 6;
/** Une scierie : un long hangar ouvert. */
export const SAWMILL_WIDTH = 7;
export const SAWMILL_DEPTH = 5;
/** Une carrière : un abri de pierre adossé au front de taille. */
export const QUARRY_WIDTH = 7;
export const QUARRY_DEPTH = 5;

/** Vrai pour ce qui occupe un rectangle de terrain. */
export const isPlot = ({ kind }: { kind?: Kind }) =>
  kind === 'storage' || kind === 'townhall' || kind === 'field' || kind === 'house' || kind === 'mill' || kind === 'pasture' || kind === 'sawmill' || kind === 'quarry';

/** Vrai pour ce qui barre le passage : les champs et les prés se traversent. */
export const isSolid = (c: { kind?: Kind }) => isPlot(c) && c.kind !== 'field' && c.kind !== 'pasture';

/** Un bâtiment posé ; sans `kind`, on le prend pour un entrepôt. */
export type Building = { points: readonly RoadPoint[]; kind?: Kind };
/** Distance à laquelle on peut déposer son bois. Voir aussi electron/server.cjs. */
export const STORE_REACH = 3.2;

export interface Footprint {
  x: number;
  z: number;
  /** Direction de la façade (longueur 1). */
  fx: number;
  fz: number;
  /** Demi-largeur (le long de la façade) et demi-profondeur. */
  hw: number;
  hd: number;
  /** Demi-encombrement selon les axes de la carte. */
  hx: number;
  hz: number;
}

/**
 * Un bâtiment est décrit par deux points : son centre, puis un point à une
 * unité devant sa façade. Ici, tourné par quarts de tour.
 */
export function storagePoints([x, z]: RoadPoint, quarter: number): RoadPoint[] {
  const [dx, dz] = [[0, -1], [-1, 0], [0, 1], [1, 0]][((quarter % 4) + 4) % 4];
  return facing([x, z], dx, dz);
}

/** Un bâtiment centré en (x, z) dont la façade regarde vers (dx, dz). */
export function facing([x, z]: RoadPoint, dx: number, dz: number): RoadPoint[] {
  const round = (value: number) => Math.round(value * 100) / 100;
  const length = Math.hypot(dx, dz) || 1;
  return [
    [round(x), round(z)],
    [round(x + dx / length), round(z + dz / length)],
  ];
}

export function footprint(points: readonly RoadPoint[], kind: Kind = 'storage'): Footprint {
  const [[x, z], [px, pz]] = points;
  const length = Math.hypot(px - x, pz - z) || 1;
  const [fx, fz] = [(px - x) / length, (pz - z) / length];
  const [width, depth] =
    kind === 'townhall' ? [TOWNHALL_WIDTH, TOWNHALL_DEPTH] : kind === 'house' ? [HOUSE_WIDTH, HOUSE_DEPTH] : kind === 'field' ? [FIELD_SIZE, FIELD_SIZE] : kind === 'mill' ? [MILL_SIZE, MILL_SIZE] : kind === 'pasture' ? [PASTURE_WIDTH, PASTURE_DEPTH] : kind === 'sawmill' ? [SAWMILL_WIDTH, SAWMILL_DEPTH] : kind === 'quarry' ? [QUARRY_WIDTH, QUARRY_DEPTH] : [STORAGE_WIDTH, STORAGE_DEPTH];
  const [hw, hd] = [width / 2, depth / 2];
  return { x, z, fx, fz, hw, hd, hx: Math.abs(fz) * hw + Math.abs(fx) * hd, hz: Math.abs(fx) * hw + Math.abs(fz) * hd };
}

/** Point de l'emprise : `across` le long de la façade, `out` vers l'avant. */
export function footprintPoint({ x, z, fx, fz }: Footprint, across: number, out: number): RoadPoint {
  return [x + fz * across + fx * out, z - fx * across + fz * out];
}

export function corners(area: Footprint): RoadPoint[] {
  return [-1, 1].flatMap((i) => [-1, 1].map((j): RoadPoint => footprintPoint(area, i * area.hw, j * area.hd)));
}

/** Les coordonnées d'un point dans le repère du bâtiment. */
function local({ x, z, fx, fz }: Footprint, px: number, pz: number): [across: number, out: number] {
  return [(px - x) * fz - (pz - z) * fx, (px - x) * fx + (pz - z) * fz];
}

export function distanceToFootprint(area: Footprint, x: number, z: number): number {
  const [across, out] = local(area, x, z);
  return Math.hypot(Math.max(0, Math.abs(across) - area.hw), Math.max(0, Math.abs(out) - area.hd));
}

/** Vrai si deux emprises sont à moins de `margin` l'une de l'autre. */
function overlap(a: Footprint, b: Footprint, margin: number): boolean {
  // Séparées dès qu'un axe d'un des rectangles montre un jour entre elles.
  const axes = [a, b].flatMap(({ fx, fz }) => [[fx, fz], [fz, -fx]]);
  return axes.every(([ax, az]) => {
    const spread = (area: Footprint) => corners(area).map(([x, z]) => x * ax + z * az);
    const [first, second] = [spread(a), spread(b)];
    return Math.max(...first) + margin > Math.min(...second) && Math.max(...second) + margin > Math.min(...first);
  });
}

/** Tracé fictif qui aplanit le terrain et écarte l'herbe sous le bâtiment. */
export function padOf(points: readonly RoadPoint[], kind: Kind = 'storage'): RoadPoint[] {
  const area = footprint(points, kind);
  const long = area.hw - 0.8;
  // Un bâtiment profond demande deux passes côte à côte, sinon une seule suffit.
  const side = Math.max(0, area.hd - 1.6);
  const at = (across: number, out: number) => footprintPoint(area, across, out);
  return side === 0
    ? [at(-long, 0), at(0, 0), at(long, 0)]
    : [at(-long, -side), at(0, -side), at(long, -side), at(long, side), at(0, side), at(-long, side)];
}

/** Vrai si un tracé (route ou clôture, de demi-largeur `width`) traverse l'entrepôt. */
export function pathHitsStorage(path: readonly RoadPoint[], storages: readonly Building[], width: number): boolean {
  const dense = resample(path, 0.3);
  return storages.some((s) => {
    const area = footprint(s.points, s.kind);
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
  storages: readonly Building[],
  kind: Kind = 'storage',
): string | null {
  const area = footprint(points, kind);
  const { x, z, hx, hz, hw, hd } = area;
  const limit = MAP_SIZE / 2 - 2;
  if (Math.abs(x) + hx > limit || Math.abs(z) + hz > limit) return 'trop près du bord de la carte';
  if (trees.some((t) => distanceToFootprint(area, t.x, t.z) < TREE_RADIUS * t.scale)) return 'un arbre gêne';

  // Quelques points répartis sur l'emprise suffisent pour l'eau et les routes.
  const samples: RoadPoint[] = [];
  for (let i = -1; i <= 1; i += 0.5) {
    for (let j = -1; j <= 1; j += 0.5) samples.push(footprintPoint(area, i * hw, j * hd));
  }
  if (samples.some(([px, pz]) => riverDistance(rivers, px, pz) < RIVER_HALF_WIDTH + 1.5)) return 'trop près de l’eau';
  if (samples.some(([px, pz]) => roadAt(roads, px, pz) !== undefined)) return 'une route passe ici';
  if (pathHitsAny(fences, area, 0.3)) return 'une clôture passe ici';
  const overlaps = storages.some((s) => overlap(area, footprint(s.points, s.kind), 0.4));
  return overlaps ? 'un autre bâtiment est là' : null;
}

function pathHitsAny(paths: readonly Road[], area: Footprint, width: number): boolean {
  return paths.some((p) => resample(p.points, 0.3).some(([x, z]) => distanceToFootprint(area, x, z) < width));
}

/** Repousse un cercle de rayon `radius` hors des entrepôts. */
export function pushOutOfStorages(storages: readonly Building[], x: number, z: number, radius: number): RoadPoint {
  for (const { points, kind } of storages) {
    const area = footprint(points, kind);
    let [across, out] = local(area, x, z);
    const overAcross = area.hw + radius - Math.abs(across);
    const overOut = area.hd + radius - Math.abs(out);
    if (overAcross <= 0 || overOut <= 0) continue;
    // Sortie par le côté le plus proche.
    if (overAcross < overOut) across += (Math.sign(across) || 1) * overAcross;
    else out += (Math.sign(out) || 1) * overOut;
    [x, z] = footprintPoint(area, across, out);
  }
  return [x, z];
}

/** Demi-largeur d'une route, pour vérifier qu'elle ne traverse pas un bâtiment. */
export const ROAD_CLEARANCE = ROAD_HALF_WIDTH;
