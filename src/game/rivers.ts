import { MAP_SIZE, MARGIN, seededRandom } from './core';

export const RIVER_HALF_WIDTH = 2.6;
export const WATER_LEVEL = -0.45;
export const CURRENT_SPEED = 1.6;
export const MAX_RIVERS = 3;

/** Longueur d'un segment du tracé. */
const STEP = 0.8;
/** Rayon des virages : plus petit, ils seraient plus secs. */
const TURN_RADIUS = 5;
/** Le tracé commence et finit un peu hors de la carte. */
const EDGE = MAP_SIZE / 2 + 4;

export interface River {
  /** Tracé en segments de même longueur ; le courant va du premier point au dernier. */
  points: [x: number, z: number][];
}

export interface RiverSample {
  /** Distance au milieu de la rivière. */
  distance: number;
  /** Distance parcourue depuis la source. */
  along: number;
  /** Écart signé par rapport au milieu. */
  across: number;
  /** Direction du courant (longueur 1). */
  tangent: [x: number, z: number];
}

/**
 * Trace une rivière d'un bord à l'autre : de longues lignes droites, coupées
 * de virages après lesquels elle repart dans sa direction d'origine.
 */
function traceRiver(random: () => number): River {
  const between = (min: number, max: number) => min + random() * (max - min);
  // Direction générale : un des quatre côtés, un peu de biais.
  const base = Math.floor(random() * 4) * (Math.PI / 2) + between(-0.35, 0.35);
  const forward = [Math.cos(base), Math.sin(base)];
  const side = [-forward[1], forward[0]];
  const start = between(-0.28, 0.28) * MAP_SIZE;
  let x = -forward[0] * EDGE + side[0] * start;
  let z = -forward[1] * EDGE + side[1] * start;

  // Recule la source tant qu'elle est sur la carte : une rivière entre toujours par un bord.
  while (Math.max(Math.abs(x), Math.abs(z)) < EDGE) {
    x -= forward[0] * STEP;
    z -= forward[1] * STEP;
  }
  const points: River['points'] = [[x, z]];
  let heading = base;
  let target = base;
  let remaining = between(8, 22);
  let turning = false;
  for (let i = 0; i < 900; i++) {
    if (remaining <= 0) {
      turning = !turning;
      // Écart à l'axe : sert à ramener vers le centre une rivière trop excentrée.
      const drift = x * side[0] + z * side[1];
      const way = Math.abs(drift) > MAP_SIZE * 0.18 ? -Math.sign(drift) : random() < 0.5 ? -1 : 1;
      // Toujours moins de 90° : la rivière avance et ne se recoupe pas elle-même.
      target = base + (turning ? way * between(0.8, 1.45) : between(-0.12, 0.12));
      remaining = turning ? between(8, 18) : between(10, 24);
    }
    const maxTurn = STEP / TURN_RADIUS;
    heading += Math.max(-maxTurn, Math.min(maxTurn, target - heading));
    x += Math.cos(heading) * STEP;
    z += Math.sin(heading) * STEP;
    points.push([x, z]);
    remaining -= STEP;
    if (i > 10 && Math.max(Math.abs(x), Math.abs(z)) > EDGE) break;
  }
  return { points };
}

/** Vrai si deux rivières se longent. Un simple croisement reste accepté. */
function runsAlongside(river: River, other: River): boolean {
  const inMap = river.points.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < MAP_SIZE / 2);
  const limit = (RIVER_HALF_WIDTH * 2 + 3) ** 2;
  // Comparaison point à point : assez précise ici, et bien plus rapide.
  const close = inMap.filter(([x, z]) => other.points.some(([ox, oz]) => (x - ox) ** 2 + (z - oz) ** 2 < limit));
  return close.length > inMap.length * 0.28;
}

/** Prolonge tout droit les deux bouts du tracé à travers le décor. */
function extend({ points }: River): River {
  const count = Math.ceil(MARGIN / STEP);
  const tail = ([x, z]: River['points'][number], [px, pz]: River['points'][number]) =>
    Array.from({ length: count }, (_, i): [number, number] => [x + (x - px) * (i + 1), z + (z - pz) * (i + 1)]);
  const before = tail(points[0], points[1]).reverse();
  return { points: [...before, ...points, ...tail(points[points.length - 1], points[points.length - 2])] };
}

/** Entre 1 et 3 rivières. Elles peuvent se croiser, mais pas se superposer. */
export function generateRivers(seed: number): River[] {
  // Suite distincte de celle du relief, pour que les deux restent indépendants.
  const random = seededRandom(seed ^ 0x5eed);
  const count = 1 + Math.floor(random() * MAX_RIVERS);
  const rivers: River[] = [];
  // Essais limités : mieux vaut une rivière de moins qu'un chargement interminable.
  for (let attempt = 0; rivers.length < count && attempt < 300; attempt++) {
    const river = traceRiver(random);
    const insideEnough = river.points.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < MAP_SIZE / 2).length >= 120;
    if (insideEnough && !rivers.some((other) => runsAlongside(river, other) || runsAlongside(other, river))) {
      rivers.push(river);
    }
  }
  return rivers.map(extend);
}

/**
 * Au-delà de cette distance, une rivière n'a plus d'effet sur rien : on ne la
 * calcule pas, ce qui rend la génération du monde bien plus rapide.
 */
export const RIVER_RANGE = 12;
const BUCKET = 4;

/** Pour chaque rivière : les segments à portée de chaque case d'une grille. */
const grids = new WeakMap<River, Map<number, number[]>>();
const bucketKey = (column: number, row: number) => column * 4096 + row;

function gridOf(river: River): Map<number, number[]> {
  let grid = grids.get(river);
  if (grid) return grid;
  grid = new Map();
  const cell = (value: number) => Math.floor(value / BUCKET);
  for (let i = 0; i < river.points.length - 1; i++) {
    const [x, z] = river.points[i];
    const reach = RIVER_RANGE + STEP;
    for (let column = cell(x - reach); column <= cell(x + reach); column++) {
      for (let row = cell(z - reach); row <= cell(z + reach); row++) {
        const key = bucketKey(column, row);
        const list = grid.get(key);
        if (list) list.push(i);
        else grid.set(key, [i]);
      }
    }
  }
  grids.set(river, grid);
  return grid;
}

/** Le point du tracé le plus proche de (x, z) ; distance infinie hors de portée. */
export function sampleRiver(river: River, x: number, z: number): RiverSample {
  const { points } = river;
  const candidates = gridOf(river).get(bucketKey(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) ?? [];
  let best = RIVER_RANGE * RIVER_RANGE;
  let index = -1;
  let ratio = 0;
  for (const i of candidates) {
    const [ax, az] = points[i];
    const dx = points[i + 1][0] - ax;
    const dz = points[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (STEP * STEP)));
    const squared = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (squared < best) {
      best = squared;
      index = i;
      ratio = t;
    }
  }
  if (index < 0) return { distance: Infinity, along: 0, across: 0, tangent: [1, 0] };
  const [ax, az] = points[index];
  const tangent: [number, number] = [(points[index + 1][0] - ax) / STEP, (points[index + 1][1] - az) / STEP];
  return {
    distance: Math.sqrt(best),
    along: (index + ratio) * STEP,
    across: (z - az) * tangent[0] - (x - ax) * tangent[1],
    tangent,
  };
}

export function riverLength({ points }: River): number {
  return (points.length - 1) * STEP;
}

/** Point situé à `along` de la source et à `across` du milieu. */
export function riverPoint({ points }: River, along: number, across = 0): [x: number, z: number] {
  const position = Math.max(0, Math.min(points.length - 1.001, along / STEP));
  const i = Math.floor(position);
  const [ax, az] = points[i];
  const dx = points[i + 1][0] - ax;
  const dz = points[i + 1][1] - az;
  const t = position - i;
  return [ax + dx * t - (dz / STEP) * across, az + dz * t + (dx / STEP) * across];
}

export function riverDistance(rivers: readonly River[], x: number, z: number): number {
  let nearest = Infinity;
  for (const river of rivers) nearest = Math.min(nearest, sampleRiver(river, x, z).distance);
  return nearest;
}

/** Vitesse du courant en (x, z), ou `undefined` au sec. Les courants se mêlent aux croisements. */
export function currentAt(rivers: readonly River[], x: number, z: number): [x: number, z: number] | undefined {
  const reach = RIVER_HALF_WIDTH - 0.3;
  let total = 0;
  let vx = 0;
  let vz = 0;
  for (const river of rivers) {
    const { distance, tangent } = sampleRiver(river, x, z);
    if (distance >= reach) continue;
    const weight = (reach - distance) ** 2;
    total += weight;
    vx += tangent[0] * weight;
    vz += tangent[1] * weight;
  }
  return total > 0 ? [(vx / total) * CURRENT_SPEED, (vz / total) * CURRENT_SPEED] : undefined;
}
