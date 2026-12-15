// Recherche de chemin : les habitants contournent les obstacles (algorithme A*).
import { MAP_SIZE } from './core';
import type { RoadPoint } from './roads';

/** Côté d'une case de la grille. */
const CELL = 1;
const SIDE = Math.ceil(MAP_SIZE / CELL);
/** Au-delà, la destination est jugée inaccessible. */
const MAX_VISITS = 9000;

export interface Obstacles {
  blocked(x: number, z: number): boolean;
  /** Difficulté d'un endroit : 1 sur la terre ferme, plus dans l'eau. */
  cost(x: number, z: number): number;
}

const cellOf = (value: number) => Math.max(0, Math.min(SIDE - 1, Math.floor((value + MAP_SIZE / 2) / CELL)));
const centerOf = (cell: number) => (cell + 0.5) * CELL - MAP_SIZE / 2;

/** Vrai si l'on peut aller tout droit de `a` à `b` sans obstacle ni eau. */
function clear([ax, az]: RoadPoint, [bx, bz]: RoadPoint, obstacles: Obstacles): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4);
  for (let i = 1; i < steps; i++) {
    const [x, z] = [ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps];
    if (obstacles.blocked(x, z) || obstacles.cost(x, z) > 1) return false;
  }
  return true;
}

/** File de priorité : le plus petit score d'abord. */
function createQueue() {
  const items: [score: number, cell: number][] = [];
  return {
    get size() {
      return items.length;
    },
    push(score: number, cell: number) {
      items.push([score, cell]);
      let i = items.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (items[parent][0] <= items[i][0]) break;
        [items[parent], items[i]] = [items[i], items[parent]];
        i = parent;
      }
    },
    pop(): number {
      const top = items[0][1];
      const last = items.pop()!;
      if (items.length > 0) {
        items[0] = last;
        let i = 0;
        for (;;) {
          let best = i;
          for (const child of [2 * i + 1, 2 * i + 2]) if (child < items.length && items[child][0] < items[best][0]) best = child;
          if (best === i) break;
          [items[best], items[i]] = [items[i], items[best]];
          i = best;
        }
      }
      return top;
    },
  };
}

/** Les points à suivre pour aller de `from` à `to` ; le dernier est `to`. */
export function findPath(from: RoadPoint, to: RoadPoint, obstacles: Obstacles): RoadPoint[] {
  if (clear(from, to, obstacles)) return [to];
  const index = (column: number, row: number) => row * SIDE + column;
  const start = index(cellOf(from[0]), cellOf(from[1]));
  const goal = index(cellOf(to[0]), cellOf(to[1]));
  const [goalColumn, goalRow] = [goal % SIDE, Math.floor(goal / SIDE)];

  const open = createQueue();
  const travelled = new Map<number, number>([[start, 0]]);
  const previous = new Map<number, number>();
  const solid = new Map<number, boolean>();
  const isSolid = (column: number, row: number) => {
    const key = index(column, row);
    if (key === goal || key === start) return false;
    let value = solid.get(key);
    if (value === undefined) solid.set(key, (value = obstacles.blocked(centerOf(column), centerOf(row))));
    return value;
  };
  open.push(0, start);
  let visits = 0;
  while (open.size > 0 && visits++ < MAX_VISITS) {
    const cell = open.pop();
    if (cell === goal) break;
    const [column, row] = [cell % SIDE, Math.floor(cell / SIDE)];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const [c, r] = [column + dc, row + dr];
        if ((dc === 0 && dr === 0) || c < 0 || r < 0 || c >= SIDE || r >= SIDE || isSolid(c, r)) continue;
        // Pas de coin coupé entre deux obstacles.
        if (dc !== 0 && dr !== 0 && (isSolid(column + dc, row) || isSolid(column, row + dr))) continue;
        const next = index(c, r);
        const length = travelled.get(cell)! + Math.hypot(dc, dr) * obstacles.cost(centerOf(c), centerOf(r));
        if (length >= (travelled.get(next) ?? Infinity)) continue;
        travelled.set(next, length);
        previous.set(next, cell);
        open.push(length + Math.hypot(goalColumn - c, goalRow - r), next);
      }
    }
  }
  if (!previous.has(goal)) return [to];

  const cells: RoadPoint[] = [];
  for (let cell = previous.get(goal)!; cell !== start; cell = previous.get(cell)!) {
    cells.unshift([centerOf(cell % SIDE), centerOf(Math.floor(cell / SIDE))]);
  }
  cells.push(to);
  // Coupe au plus court tant que la vue est dégagée.
  const path: RoadPoint[] = [];
  let anchor = from;
  for (let i = 0; i < cells.length - 1; i++) {
    if (clear(anchor, cells[i + 1], obstacles)) continue;
    path.push(cells[i]);
    anchor = cells[i];
  }
  path.push(to);
  return path;
}
