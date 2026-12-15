// Les rochers qu'on peut miner pour en tirer de la pierre, et les petites montagnes
// qui en contiennent beaucoup plus que les prés. Même graine, même monde.
// Le serveur ne connaît que les numéros : voir electron/server.cjs.
import { MAP_SIZE, seededRandom } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { TREE_RADIUS, type Tree } from './trees';

export interface Rock {
  x: number;
  z: number;
  scale: number;
  /** Pierre contenue au départ. */
  stone: number;
  /** Vrai pour un rocher de montagne. */
  mountain: boolean;
}

export interface Mountain {
  x: number;
  z: number;
  radius: number;
  height: number;
}

/** Coups de pioche pour tirer une charge, et pierre obtenue par charge. */
export const HITS_TO_MINE = 5;
export const STONE_PER_MINING = 2;
/** Plus que ce qu'un rocher contient : le serveur ne connaît pas le monde, il plafonne. */
export const MAX_ROCK_STONE = 40;
export const PLAIN_ROCKS = 70;
export const MOUNTAIN_COUNT = 5;
/** Rayon d'un rocher d'échelle 1. */
export const ROCK_RADIUS = 0.55;
const SPAWN_CLEARING = 6;

export const rockRadius = ({ scale }: Pick<Rock, 'scale'>) => ROCK_RADIUS * scale;

/** Les rochers restants vus comme des troncs : ils barrent le passage et empêchent de construire. */
export function rockObstacles(rocks: readonly Rock[], left: (index: number) => number): Tree[] {
  return rocks.flatMap((rock, index) =>
    left(index) > 0 ? [{ x: rock.x, z: rock.z, scale: rockRadius(rock) / TREE_RADIUS }] : [],
  );
}

/** Hauteur ajoutée au sol par les montagnes : un dôme doux dont le bord rejoint le pré. */
export function mountainBump(mountains: readonly Mountain[], x: number, z: number): number {
  let bump = 0;
  for (const m of mountains) {
    const t = Math.hypot(x - m.x, z - m.z) / m.radius;
    if (t < 1) bump += m.height * (1 - t * t) ** 2;
  }
  return bump;
}

/** Vrai si le point est sur le cœur rocheux d'une montagne. */
export const onMountain = (mountains: readonly Mountain[], x: number, z: number, share = 0.75): boolean =>
  mountains.some((m) => Math.hypot(x - m.x, z - m.z) < m.radius * share);

export function generateRocks(
  seed: number,
  rivers: readonly River[],
  spawn: { x: number; z: number },
): { rocks: Rock[]; mountains: Mountain[] } {
  const random = seededRandom(seed + 7919);
  const half = MAP_SIZE / 2 - 3;
  const between = (min: number, max: number) => min + random() * (max - min);
  const dry = (x: number, z: number, margin: number) => riverDistance(rivers, x, z) > RIVER_HALF_WIDTH + margin;

  const mountains: Mountain[] = [];
  for (let attempt = 0; attempt < 400 && mountains.length < MOUNTAIN_COUNT; attempt++) {
    const radius = between(8, 11);
    const x = between(-half + radius, half - radius);
    const z = between(-half + radius, half - radius);
    if (Math.hypot(x - spawn.x, z - spawn.z) < 28 + radius) continue;
    // Ni eau, ni autre montagne, sur tout le pourtour.
    const ring = Array.from({ length: 8 }, (_, i): [number, number] => [
      x + Math.cos((i / 8) * Math.PI * 2) * radius,
      z + Math.sin((i / 8) * Math.PI * 2) * radius,
    ]);
    if (![[x, z] as [number, number], ...ring].every(([px, pz]) => dry(px, pz, 3))) continue;
    if (mountains.some((m) => Math.hypot(m.x - x, m.z - z) < m.radius + radius + 6)) continue;
    mountains.push({ x, z, radius, height: between(3.5, 5.5) });
  }

  const rocks: Rock[] = [];
  // Au sommet un gros bloc, puis des rochers qui garnissent les pentes.
  for (const m of mountains) {
    const count = 6 + Math.floor(random() * 3);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const distance = i === 0 ? 0 : between(2, m.radius * 0.6);
      const x = m.x + Math.cos(angle) * distance;
      const z = m.z + Math.sin(angle) * distance;
      if (rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 2.6)) continue;
      const scale = i === 0 ? between(2.3, 2.8) : between(1.4, 2.2);
      rocks.push({ x, z, scale, stone: Math.round(18 + ((scale - 1.4) / 1.4) * 22), mountain: true });
    }
  }
  // Dans les prés : de petits rochers isolés, avec peu de pierre.
  for (let attempt = 0; attempt < 4000 && rocks.filter((r) => !r.mountain).length < PLAIN_ROCKS; attempt++) {
    const x = between(-half, half);
    const z = between(-half, half);
    if (Math.hypot(x - spawn.x, z - spawn.z) < SPAWN_CLEARING || !dry(x, z, 1.8)) continue;
    if (onMountain(mountains, x, z, 1.05)) continue;
    if (rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 3)) continue;
    const scale = between(0.7, 1.3);
    rocks.push({ x, z, scale, stone: Math.round(4 + ((scale - 0.7) / 0.6) * 6), mountain: false });
  }
  return { rocks, mountains };
}
