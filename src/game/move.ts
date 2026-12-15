// Déplacer un bâtiment ou une clôture : où il irait, et ce qui l'interdit.
import { blockingTrees, inRange, type Construction } from './constructions';
import { MAP_SIZE } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import type { RoadPoint } from './roads';
import { corners, distanceToFootprint, facing, footprint, isPlot, pathHitsStorage, storageObstacle } from './storage';
import { isAlly, TERRITORY_RADIUS, territoryProblem, type Builder } from './territory';
import type { Tree } from './trees';

const round = (value: number) => Math.round(value * 100) / 100;
const centerOf = (points: readonly RoadPoint[]): RoadPoint => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];

/**
 * Les nouveaux points quand on pose `target` en `to`, après `turns` rotations :
 * des quarts de tour pour un bâtiment, des huitièmes pour une clôture.
 */
export function movedPoints(target: Construction, to: RoadPoint, turns: number): RoadPoint[] {
  if (isPlot(target)) {
    const [[x, z], [px, pz]] = target.points;
    const [sin, cos] = [Math.sin((turns * Math.PI) / 2), Math.cos((turns * Math.PI) / 2)];
    const [dx, dz] = [px - x, pz - z];
    // Même sens de rotation que `storagePoints`.
    return facing(to, dx * cos + dz * sin, dz * cos - dx * sin);
  }
  const [cx, cz] = centerOf(target.points);
  const angle = (turns * Math.PI) / 4;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  return target.points.map(([x, z]) => [
    round(to[0] + (x - cx) * cos - (z - cz) * sin),
    round(to[1] + (x - cx) * sin + (z - cz) * cos),
  ]);
}

interface Context {
  constructions: readonly Construction[];
  builder: Builder;
  trees: readonly Tree[];
  rivers: readonly River[];
  player: { x: number; z: number };
}

/** Ce qui interdit de déplacer `target` vers `points`, ou `null`. */
export function moveProblem(target: Construction, points: RoadPoint[], context: Context): string | null {
  const { constructions, builder, trees, rivers, player } = context;
  if (!isAlly(builder, target.owner)) return 'cette construction n’est pas à toi';
  if (target.kind === 'townhall' && target.owner !== builder.me) return 'seul son propriétaire peut le déplacer';

  const rest = constructions.filter((c) => c.id !== target.id);
  const buildings = rest.filter(isPlot);
  const fences = rest.filter((c) => c.kind === 'fence');

  if (!isPlot(target)) {
    if (!points.every((p) => inRange(player, p))) return 'trop loin du personnage';
    const outside = territoryProblem(target.kind, points, rest, builder);
    if (outside) return outside;
    const limit = MAP_SIZE / 2 - 1;
    if (points.some(([x, z]) => Math.abs(x) > limit || Math.abs(z) > limit)) return 'trop près du bord de la carte';
    if (points.some(([x, z]) => riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 0.5)) return 'trop près de l’eau';
    if (blockingTrees(target.kind, points, trees).length > 0) return 'un arbre ou une souche gêne';
    return pathHitsStorage(points, buildings, 0.2) ? 'un bâtiment est là' : null;
  }

  const area = footprint(points, target.kind);
  if (!inRange(player, points[0])) return 'trop loin du personnage';
  const outside = territoryProblem(target.kind, corners(area), rest, builder);
  if (outside) return outside;
  const roads = rest.filter((c) => c.kind === 'road');
  const obstacle = storageObstacle(points, trees, rivers, roads, fences, buildings, target.kind);
  if (obstacle) return obstacle;
  if (target.kind !== 'field' && target.kind !== 'pasture' && distanceToFootprint(area, player.x, player.z) < 0.5) return 'tu es sur l’emplacement';

  if (target.kind === 'townhall') {
    // Rien de ce qui dépendait de cet hôtel de ville ne doit se retrouver hors terrain.
    const next = [...rest, { ...target, points }];
    const [hx, hz] = target.points[0];
    const stranded = rest.some(
      (c) =>
        c.kind !== 'townhall' &&
        isAlly(builder, c.owner) &&
        c.points.some(([x, z]) => Math.hypot(x - hx, z - hz) <= TERRITORY_RADIUS) &&
        territoryProblem(c.kind, c.points, next, builder) !== null,
    );
    if (stranded) return 'des constructions sortiraient du terrain';
  }
  return null;
}
