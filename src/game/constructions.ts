// Ce que les joueurs construisent, et les règles communes à toutes les constructions.
import { MAP_SIZE } from './core';
import type { Job } from './jobs';
import type { PlantKind } from './plants';
import type { ReliefKind } from './relief';
import type { Needs } from './needs';
import type { Crop } from './farming';
import type { Stock } from './stock';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { MAX_ROAD_POINTS, resample, roadAt, ROAD_HALF_WIDTH, type Road, type RoadPoint } from './roads';
import { TREE_RADIUS, type Tree } from './trees';

/** On ne construit (et n'efface) qu'autour de son personnage. Voir aussi electron/server.cjs. */
export const BUILD_RANGE = 14;
/** Les clôtures à portée d'un bout existant s'y raccordent. */
const SNAP = 1.2;
const FENCE_HALF_WIDTH = 0.15;

export type Kind = 'road' | 'fence' | 'storage' | 'townhall' | 'field' | 'house' | 'lamp' | 'mill' | 'pasture' | 'sawmill' | 'quarry' | ReliefKind | PlantKind;

export interface Construction extends Road {
  kind: Kind;
  /** Métier de chaque habitant, pour une maison. */
  jobs?: Job[];
  /** Faim et satisfaction de chaque habitant. */
  needs?: Needs[];
  /** Numéro du joueur qui l'a construite. */
  owner?: number;
  /** Ce qui est entreposé, pour un entrepôt. */
  stock?: Partial<Stock>;
  /** Limite choisie pour chaque objet, pour un entrepôt (sans limite si absente). */
  limits?: Partial<Stock>;
  /** Ce qui pousse dans un champ, et quand il a été semé (horloge de ce poste, ms). */
  crop?: Crop;
  sownAt?: number;
  /** Âge de la culture en secondes, tel que l'envoie le serveur à l'arrivée. */
  age?: number;
}

export function inRange(player: { x: number; z: number }, [x, z]: RoadPoint): boolean {
  return Math.hypot(x - player.x, z - player.z) <= BUILD_RANGE;
}

/** Ramène un point sur le bout de clôture le plus proche, pour fermer les angles. */
export function snapToFence(fences: readonly Road[], point: RoadPoint): RoadPoint {
  let best = SNAP;
  let result = point;
  for (const { points } of fences) {
    for (const end of [points[0], points[points.length - 1]]) {
      const distance = Math.hypot(end[0] - point[0], end[1] - point[1]);
      if (distance < best) [best, result] = [distance, end];
    }
  }
  return result;
}

/** Les arbres encore debout qui empêchent de construire sur ce tracé. */
export function blockingTrees<T extends Tree>(kind: Kind, path: RoadPoint[], trees: readonly T[]): T[] {
  const line = [{ id: 0, points: path }];
  const width = kind === 'road' ? ROAD_HALF_WIDTH : FENCE_HALF_WIDTH;
  return trees.filter((t) => roadAt(line, t.x, t.z, width + TREE_RADIUS * t.scale - ROAD_HALF_WIDTH) !== undefined);
}

/** Une clôture droite de `from` à `to`, arrêtée au bord de l'eau. Vide si trop courte. */
export function makeFencePath(from: RoadPoint, to: RoadPoint, rivers: readonly River[]): RoadPoint[] {
  const limit = MAP_SIZE / 2 - 1;
  const clamp = ([x, z]: RoadPoint): RoadPoint => [
    Math.max(-limit, Math.min(limit, x)),
    Math.max(-limit, Math.min(limit, z)),
  ];
  const points = resample([clamp(from), clamp(to)], 1);
  const wet = points.findIndex(([x, z]) => riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 0.5);
  const dry = (wet < 0 ? points : points.slice(0, wet)).slice(0, MAX_ROAD_POINTS);
  const round = (value: number) => Math.round(value * 100) / 100;
  return dry.length < 2 ? [] : dry.map(([x, z]) => [round(x), round(z)]);
}

/** Repousse un cercle de rayon `radius` hors des clôtures. */
export function pushOutOfFences(fences: readonly Road[], x: number, z: number, radius: number): RoadPoint {
  const minimum = radius + FENCE_HALF_WIDTH;
  for (const { points } of fences) {
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i];
      const dx = points[i + 1][0] - ax;
      const dz = points[i + 1][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const [cx, cz] = [ax + dx * t, az + dz * t];
      const distance = Math.hypot(x - cx, z - cz);
      if (distance > 0 && distance < minimum) {
        x = cx + ((x - cx) / distance) * minimum;
        z = cz + ((z - cz) / distance) * minimum;
      }
    }
  }
  return [x, z];
}
