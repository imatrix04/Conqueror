// Routes en terre : leur tracé, et la façon dont elles préparent le terrain.
import { MAP_SIZE } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { applyRelief, type Stamp } from './relief';
import type { Terrain } from './terrain';

export const ROAD_HALF_WIDTH = 1.3;
/** Doit rester égal à MAX_ROAD_POINTS dans electron/server.cjs. */
export const MAX_ROAD_POINTS = 200;
/** Écart entre deux points d'un tracé. */
const SPACING = 1;
/** Largeur du talus entre la route aplanie et le terrain naturel. */
const SHOULDER = 2.4;

export type RoadPoint = [x: number, z: number];

export interface Road {
  id: number;
  points: RoadPoint[];
}

/** Points régulièrement espacés le long d'une ligne brisée. */
export function resample(line: readonly RoadPoint[], spacing: number): RoadPoint[] {
  if (line.length < 2) return [...line];
  const result: RoadPoint[] = [line[0]];
  let travelled = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const length = Math.hypot(line[i][0] - ax, line[i][1] - az);
    for (let at = spacing - travelled; at <= length; at += spacing) {
      result.push([ax + ((line[i][0] - ax) * at) / length, az + ((line[i][1] - az) * at) / length]);
    }
    travelled = (travelled + length) % spacing;
  }
  const end = line[line.length - 1];
  const last = result[result.length - 1];
  if (Math.hypot(end[0] - last[0], end[1] - last[1]) > spacing * 0.25) result.push(end);
  return result;
}

/**
 * Transforme un trait dessiné à la main en tracé de route : adouci, sur la
 * carte, et arrêté au bord de l'eau. Renvoie une liste vide s'il est trop court.
 */
export function makeRoadPath(stroke: readonly RoadPoint[], rivers: readonly River[]): RoadPoint[] {
  const limit = MAP_SIZE / 2 - ROAD_HALF_WIDTH - 0.5;
  const clamp = (value: number) => Math.max(-limit, Math.min(limit, value));
  let points = resample(
    stroke.map(([x, z]): RoadPoint => [clamp(x), clamp(z)]),
    SPACING,
  );
  for (let pass = 0; pass < 4; pass++) {
    points = points.map((p, i): RoadPoint => {
      if (i === 0 || i === points.length - 1) return p;
      return [(points[i - 1][0] + 2 * p[0] + points[i + 1][0]) / 4, (points[i - 1][1] + 2 * p[1] + points[i + 1][1]) / 4];
    });
  }
  // Pas encore de pont : la route s'arrête sur la berge.
  const wet = points.findIndex(([x, z]) => riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1);
  const dry = (wet < 0 ? points : points.slice(0, wet)).slice(0, MAX_ROAD_POINTS);
  const round = (value: number) => Math.round(value * 100) / 100;
  return dry.length < 3 ? [] : dry.map(([x, z]) => [round(x), round(z)]);
}

/** Segment du tracé le plus proche : distance, numéro et position sur le segment. */
function nearest(points: readonly RoadPoint[], x: number, z: number) {
  let best = Infinity;
  let index = 0;
  let ratio = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const dx = points[i + 1][0] - ax;
    const dz = points[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const squared = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (squared < best) {
      best = squared;
      index = i;
      ratio = t;
    }
  }
  return { distance: Math.sqrt(best), index, ratio };
}

/** La route la plus proche de (x, z) à moins de `margin` de son bord. */
export function roadAt(roads: readonly Road[], x: number, z: number, margin = 0): Road | undefined {
  let found: Road | undefined;
  let best = ROAD_HALF_WIDTH + margin;
  for (const road of roads) {
    const { distance } = nearest(road.points, x, z);
    if (distance < best) {
      best = distance;
      found = road;
    }
  }
  return found;
}

/** Hauteurs d'origine des sommets, pour pouvoir effacer une route. */
const naturalHeights = new WeakMap<Terrain, number[]>();

/**
 * Remet le terrain dans son état naturel puis l'aplanit sous chaque route.
 * Tous les joueurs obtiennent le même relief à partir des mêmes routes.
 */
export function applyRoads(terrain: Terrain, roads: readonly Road[], rivers: readonly River[], stamps: readonly Stamp[] = []): void {
  let natural = naturalHeights.get(terrain);
  if (!natural) naturalHeights.set(terrain, (natural = terrain.movable.map((p) => p[1])));
  terrain.movable.forEach((point, i) => (point[1] = natural[i]));
  // Le terrassement d'abord : routes et bâtiments s'aplanissent par-dessus.
  applyRelief(terrain, stamps, rivers, natural);

  const ordered = [...roads].sort((a, b) => a.id - b.id);
  // Profil en long de chaque route : les hauteurs du terrain, très adoucies.
  const profiles = ordered.map(({ points }) => {
    let heights = points.map(([x, z]) => terrain.heightAt(x, z));
    for (let pass = 0; pass < 12; pass++) {
      heights = heights.map((h, i) => ((heights[i - 1] ?? h) + 2 * h + (heights[i + 1] ?? h)) / 4);
    }
    return heights;
  });

  ordered.forEach(({ points }, r) => {
    const reach = ROAD_HALF_WIDTH + SHOULDER;
    const xs = points.map((p) => p[0]);
    const zs = points.map((p) => p[1]);
    const [minX, maxX] = [Math.min(...xs) - reach, Math.max(...xs) + reach];
    const [minZ, maxZ] = [Math.min(...zs) - reach, Math.max(...zs) + reach];
    for (const vertex of terrain.movable) {
      const [x, , z] = vertex;
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const { distance, index, ratio } = nearest(points, x, z);
      if (distance >= reach || riverDistance(rivers, x, z) <= RIVER_HALF_WIDTH + 1) continue;
      const target = profiles[r][index] + (profiles[r][index + 1] - profiles[r][index]) * ratio;
      const t = Math.max(0, Math.min(1, (distance - ROAD_HALF_WIDTH - 0.6) / (SHOULDER - 0.6)));
      vertex[1] += (target - vertex[1]) * (1 - t * t * (3 - 2 * t));
    }
  });
}
