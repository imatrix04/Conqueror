import { MAP_SIZE, MARGIN, seededRandom } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { mountainBump, type Mountain } from './rocks';

const CELLS = 120;
const CELL = MAP_SIZE / CELLS;
const RIVER_BED = -1.35;
const BANK_HEIGHT = 0.05;
const OUTER_CELL = CELL * 3;

export type Point = [x: number, y: number, z: number];
export type Triangle = [Point, Point, Point];

export interface Terrain {
  triangles: Triangle[];
  /** Sol du décor autour de la carte. */
  surroundings: Triangle[];
  /** Sommets intérieurs de la carte : les constructions peuvent les déplacer. */
  movable: Point[];
  /** Forme théorique du sol, valable aussi hors de la carte. */
  shape(x: number, z: number): number;
  /** Hauteur du sol, exactement celle des triangles affichés. */
  heightAt(x: number, z: number): number;
}

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Bruit « de valeurs » : des hauteurs au hasard, reliées en douceur. */
export function createNoise(random: () => number): (x: number, z: number) => number {
  const size = 64;
  const values = Array.from({ length: size * size }, random);
  const at = (i: number, j: number) => values[(((j % size) + size) % size) * size + (((i % size) + size) % size)];
  return (x, z) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const u = smoothstep(0, 1, x - i);
    const v = smoothstep(0, 1, z - j);
    const bottom = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const top = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return bottom + (top - bottom) * v;
  };
}

/** Barycentres : renvoie la hauteur si (x, z) est dans le triangle, sinon null. */
function heightInTriangle([a, b, c]: Triangle, x: number, z: number): number | null {
  const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
  const w = 1 - u - v;
  if (u < -1e-6 || v < -1e-6 || w < -1e-6) return null;
  return u * a[1] + v * b[1] + w * c[1];
}

export function createTerrain(seed: number, rivers: readonly River[], mountains: readonly Mountain[] = []): Terrain {
  const random = seededRandom(seed);
  const noise = createNoise(random);

  // Collines et creux, aplanis près des rivières, puis lit creusé.
  const shape = (x: number, z: number) => {
    const relief = (noise(x / 14, z / 14) - 0.5) * 6 + (noise(x / 6 + 20, z / 6 + 20) - 0.5) * 1.4;
    const distance = riverDistance(rivers, x, z);
    const awayFromRiver = smoothstep(RIVER_HALF_WIDTH + 1, RIVER_HALF_WIDTH + 9, distance);
    // Hors de la carte, des collines montent pour fermer l'horizon.
    const outside = Math.max(Math.abs(x), Math.abs(z)) - MAP_SIZE / 2;
    const hills = smoothstep(0, MARGIN * 0.6, outside) * (3 + noise(x / 22, z / 22) * 9);
    const land = BANK_HEIGHT + (relief + hills) * awayFromRiver + mountainBump(mountains, x, z);
    const inChannel = 1 - smoothstep(RIVER_HALF_WIDTH * 0.4, RIVER_HALF_WIDTH + 1, distance);
    return land + (RIVER_BED - land) * inChannel;
  };

  // Sommets légèrement décalés pour casser le quadrillage.
  const points = Array.from({ length: CELLS + 1 }, (_, row) =>
    Array.from({ length: CELLS + 1 }, (_, column): Point => {
      const inner = row > 0 && row < CELLS && column > 0 && column < CELLS;
      const x = column * CELL - MAP_SIZE / 2 + (inner ? (random() - 0.5) * CELL * 0.5 : 0);
      const z = row * CELL - MAP_SIZE / 2 + (inner ? (random() - 0.5) * CELL * 0.5 : 0);
      return [x, shape(x, z), z];
    }),
  );

  const triangles: Triangle[] = [];
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const a = points[row][column];
      const b = points[row][column + 1];
      const c = points[row + 1][column + 1];
      const d = points[row + 1][column];
      triangles.push([a, b, c], [a, c, d]);
    }
  }

  // Décor : mêmes divisions que la carte le long de son bord (aucune fente), puis plus larges.
  const outer = Array.from({ length: Math.ceil(MARGIN / OUTER_CELL) }, (_, i) => MAP_SIZE / 2 + (i + 1) * OUTER_CELL);
  const inner = Array.from({ length: CELLS + 1 }, (_, i) => i * CELL - MAP_SIZE / 2);
  const lines = [...outer.map((v) => -v).reverse(), ...inner, ...outer];
  // Chaque sommet est partagé par quatre cases : on ne le calcule qu'une fois.
  const cache = new Map<number, Point>();
  const point = (x: number, z: number): Point => {
    const key = x * 100003 + z;
    let found = cache.get(key);
    if (!found) cache.set(key, (found = [x, shape(x, z), z]));
    return found;
  };
  const surroundings: Triangle[] = [];
  for (let row = 0; row < lines.length - 1; row++) {
    for (let column = 0; column < lines.length - 1; column++) {
      const [x0, x1, z0, z1] = [lines[column], lines[column + 1], lines[row], lines[row + 1]];
      const half = MAP_SIZE / 2 - 0.01;
      if (Math.max(Math.abs(x0 + x1), Math.abs(z0 + z1)) / 2 < half) continue;
      const [a, b, c, d] = [point(x0, z0), point(x1, z0), point(x1, z1), point(x0, z1)];
      surroundings.push([a, b, c], [a, c, d]);
    }
  }

  const clampCell = (value: number) => Math.max(0, Math.min(CELLS - 1, value));
  const heightAt = (x: number, z: number) => {
    const column = clampCell(Math.floor((x + MAP_SIZE / 2) / CELL));
    const row = clampCell(Math.floor((z + MAP_SIZE / 2) / CELL));
    // Les sommets étant décalés, le point peut tomber dans une case voisine.
    for (let r = clampCell(row - 1); r <= clampCell(row + 1); r++) {
      for (let c = clampCell(column - 1); c <= clampCell(column + 1); c++) {
        for (let half = 0; half < 2; half++) {
          const height = heightInTriangle(triangles[(r * CELLS + c) * 2 + half], x, z);
          if (height !== null) return height;
        }
      }
    }
    return shape(x, z);
  };

  // Le bord reste fixe, pour ne pas ouvrir de fente avec le décor.
  const movable = points.slice(1, -1).flatMap((row) => row.slice(1, -1));

  return { triangles, surroundings, movable, shape, heightAt };
}
