// Règles et données du monde, sans aucune dépendance à l'affichage :
// le futur serveur multijoueur pourra importer ce dossier tel quel.

import { riverDistance, RIVER_HALF_WIDTH } from './river';

export const MAP_SIZE = 80;
export const TREE_COUNT = 140;
export const TREE_RADIUS = 0.45;
const SPAWN_CLEARING = 5;

export interface Tree {
  x: number;
  z: number;
  scale: number;
}

/** Générateur pseudo-aléatoire : une même graine donne la même suite. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tous les joueurs qui partagent la graine voient la même carte. */
export function generateTrees(seed: number): Tree[] {
  const random = seededRandom(seed);
  const half = MAP_SIZE / 2 - 1;
  const trees: Tree[] = [];
  while (trees.length < TREE_COUNT) {
    const x = (random() * 2 - 1) * half;
    const z = (random() * 2 - 1) * half;
    const scale = 0.8 + random() * 0.6;
    if (Math.hypot(x, z) < SPAWN_CLEARING) continue;
    if (riverDistance(x, z) < RIVER_HALF_WIDTH + 1.5) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.2)) continue;
    trees.push({ x, z, scale });
  }
  return trees;
}
