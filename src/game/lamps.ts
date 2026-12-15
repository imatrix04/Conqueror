// Les lampadaires en bois : un point au sol, qui éclairent les allées la nuit.
import type { Construction } from './constructions';
import { MAP_SIZE } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { roadAt, type RoadPoint } from './roads';
import { distanceToFootprint, footprint, isPlot } from './storage';
import { TREE_RADIUS, type Tree } from './trees';

/** Distance minimale entre deux lampadaires. */
export const LAMP_SPACING = 0.9;
/** Rayon de la tache de lumière au sol, la nuit. */
export const LAMP_LIGHT_RADIUS = 2.6;

/**
 * Une construction décrit toujours deux points : ici, le pied du lampadaire,
 * puis un point d'une unité plus loin, sans effet.
 */
export function lampPoints([x, z]: RoadPoint): RoadPoint[] {
  const round = (value: number) => Math.round(value * 100) / 100;
  return [[round(x), round(z)], [round(x), round(z - 1)]];
}

/** Ce qui empêche de planter un lampadaire ici, ou `null`. */
export function lampObstacle(
  [x, z]: RoadPoint,
  trees: readonly Tree[],
  rivers: readonly River[],
  constructions: readonly Construction[],
): string | null {
  const limit = MAP_SIZE / 2 - 2;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return 'trop près du bord de la carte';
  if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < TREE_RADIUS * t.scale + 0.3)) return 'un arbre gêne';
  if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 0.4) return 'trop près de l’eau';
  if (constructions.some((c) => isPlot(c) && distanceToFootprint(footprint(c.points, c.kind), x, z) < 0.5)) {
    return 'un bâtiment ou un champ est là';
  }
  if (roadAt(constructions.filter((c) => c.kind === 'fence'), x, z, 0.4)) return 'une clôture passe ici';
  const near = constructions.some((c) => c.kind === 'lamp' && Math.hypot(c.points[0][0] - x, c.points[0][1] - z) < LAMP_SPACING);
  return near ? 'un autre lampadaire est tout près' : null;
}
