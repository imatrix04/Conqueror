// Les plantes décoratives : un point au sol, comme un lampadaire.
// Le serveur ne connaît que les noms : voir electron/server.cjs.
import type { Construction } from './constructions';
import { MAP_SIZE } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { roadAt, type RoadPoint } from './roads';
import { distanceToFootprint, footprint, isPlot } from './storage';
import { TREE_RADIUS, type Tree } from './trees';

export type PlantKind = 'hydrangea' | 'fern' | 'lavender' | 'sunflower' | 'rose';

export const PLANT_KINDS: readonly PlantKind[] = ['hydrangea', 'fern', 'lavender', 'sunflower', 'rose'];
export const isPlant = (kind: string | undefined): kind is PlantKind => (PLANT_KINDS as readonly (string | undefined)[]).includes(kind);

/** Prix d'une plante. */
export const PLANT_COST = 1;
/** Distance minimale entre deux plantes. */
export const PLANT_SPACING = 0.55;

/** Une construction décrit toujours deux points : le pied de la plante, puis un point sans effet. */
export function plantPoints([x, z]: RoadPoint): RoadPoint[] {
  const round = (value: number) => Math.round(value * 100) / 100;
  return [[round(x), round(z)], [round(x), round(z - 1)]];
}

/** Ce qui empêche de planter ici, ou `null`. */
export function plantObstacle(
  [x, z]: RoadPoint,
  trees: readonly Tree[],
  rivers: readonly River[],
  constructions: readonly Construction[],
): string | null {
  const limit = MAP_SIZE / 2 - 2;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return 'trop près du bord de la carte';
  if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < TREE_RADIUS * t.scale + 0.3)) return 'un arbre gêne';
  if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 0.3) return 'trop près de l’eau';
  if (constructions.some((c) => isPlot(c) && c.kind !== 'field' && c.kind !== 'pasture' && distanceToFootprint(footprint(c.points, c.kind), x, z) < 0.3)) {
    return 'un bâtiment est là';
  }
  if (roadAt(constructions.filter((c) => c.kind === 'fence'), x, z, 0.3)) return 'une clôture passe ici';
  const near = constructions.some((c) => isPlant(c.kind) && Math.hypot(c.points[0][0] - x, c.points[0][1] - z) < PLANT_SPACING);
  return near ? 'une autre plante est tout près' : null;
}
