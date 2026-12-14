// Aimantation des bâtiments aux routes : alignés sur elle, façade tournée vers elle.
import type { Kind } from './constructions';
import { ROAD_HALF_WIDTH, type Road, type RoadPoint } from './roads';
import { facing, footprint, storagePoints } from './storage';

/** Distance entre le bord de la route et la façade : la place du perron. */
const GAP = { townhall: 1, other: 0.5 };
/** Jusqu'où, au-delà de sa place alignée, une route attire un bâtiment. */
const PULL = 2.5;
/** Points de part et d'autre servant à mesurer la direction d'une route sinueuse. */
const SMOOTHING = 3;

/**
 * Place alignée sur la route la plus proche du point visé, du côté où l'on
 * vise, ou `null` si aucune route n'est assez près. `quarter` tourne le
 * bâtiment par rapport à la position « façade vers la route ».
 */
export function snapToRoad(point: RoadPoint, kind: Kind, roads: readonly Road[], quarter = 0): RoadPoint[] | null {
  let best: { distance: number; x: number; z: number; points: readonly RoadPoint[]; index: number } | null = null;
  for (const { points } of roads) {
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i];
      const dx = points[i + 1][0] - ax;
      const dz = points[i + 1][1] - az;
      const t = Math.max(0, Math.min(1, ((point[0] - ax) * dx + (point[1] - az) * dz) / (dx * dx + dz * dz || 1)));
      const [x, z] = [ax + dx * t, az + dz * t];
      const distance = Math.hypot(point[0] - x, point[1] - z);
      if (!best || distance < best.distance) best = { distance, x, z, points, index: i };
    }
  }
  if (!best) return null;

  const { hd, hw } = footprint(storagePoints([0, 0], 0), kind);
  // Tourné d'un quart, c'est la largeur qui fait face à la route.
  const reach = quarter % 2 === 0 ? hd : hw;
  const offset = ROAD_HALF_WIDTH + reach + (kind === 'townhall' ? GAP.townhall : GAP.other);
  if (best.distance > offset + PULL) return null;

  const { points, index } = best;
  const [bx, bz] = points[Math.max(0, index - SMOOTHING)];
  const [ex, ez] = points[Math.min(points.length - 1, index + 1 + SMOOTHING)];
  const length = Math.hypot(ex - bx, ez - bz) || 1;
  let [nx, nz] = [-(ez - bz) / length, (ex - bx) / length];
  if ((point[0] - best.x) * nx + (point[1] - best.z) * nz < 0) [nx, nz] = [-nx, -nz];

  const center: RoadPoint = [best.x + nx * offset, best.z + nz * offset];
  // La façade regarde la route, puis pivote selon les quarts demandés.
  const [sin, cos] = [Math.sin((quarter * Math.PI) / 2), Math.cos((quarter * Math.PI) / 2)];
  return facing(center, -nx * cos - nz * sin, -nz * cos + nx * sin);
}
