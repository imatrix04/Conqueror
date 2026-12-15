import { MAP_SIZE, seededRandom } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';

export const TREE_COUNT = 560;
export const TREE_RADIUS = 0.45;
const SPAWN_CLEARING = 5;

export interface Tree {
  x: number;
  z: number;
  scale: number;
}

/** `blocked` : endroits où l'on ne plante pas (cœur des montagnes). */
export function generateTrees(
  seed: number,
  rivers: readonly River[],
  spawn: { x: number; z: number },
  blocked: (x: number, z: number) => boolean = () => false,
): Tree[] {
  const random = seededRandom(seed);
  const half = MAP_SIZE / 2 - 1;
  const trees: Tree[] = [];
  while (trees.length < TREE_COUNT) {
    const x = (random() * 2 - 1) * half;
    const z = (random() * 2 - 1) * half;
    const scale = 0.8 + random() * 0.6;
    if (Math.hypot(x - spawn.x, z - spawn.z) < SPAWN_CLEARING || blocked(x, z)) continue;
    if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1.5) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.2)) continue;
    trees.push({ x, z, scale });
  }
  return trees;
}
