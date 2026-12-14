import { describe, expect, it } from 'vitest';
import type { Road, RoadPoint } from './roads';
import { resample } from './roads';
import { snapToRoad } from './snap';
import { footprint, storageObstacle } from './storage';

const road = (from: RoadPoint, to: RoadPoint): Road => ({ id: 1, points: resample([from, to], 1) });
const straight = road([-20, 0], [20, 0]);
const diagonal = road([-15, -15], [15, 15]);

describe('alignement sur les routes', () => {
  it('pose à côté de la route, façade vers elle, des deux côtés', () => {
    const above = snapToRoad([3, 5], 'storage', [straight])!;
    expect(above[0]).toEqual([3, 3.3]);
    expect(above[1]).toEqual([3, 2.3]);
    expect(snapToRoad([3, -5], 'storage', [straight])![0]).toEqual([3, -3.3]);
  });

  it('aligne en rang les bâtiments le long d’une même route', () => {
    const depths = [2, 3, 4.5].map((z) => snapToRoad([z * 3, z], 'storage', [straight])![0][1]);
    expect(new Set(depths).size).toBe(1);
  });

  it('suit une route en biais sans que le bâtiment la recouvre', () => {
    for (const kind of ['storage', 'townhall'] as const) {
      const points = snapToRoad([-3, 3], kind, [diagonal])!;
      const area = footprint(points, kind);
      expect(area.fx).toBeCloseTo(Math.SQRT1_2, 1);
      expect(area.fz).toBeCloseTo(-Math.SQRT1_2, 1);
      expect(storageObstacle(points, [], [], [diagonal], [], [], kind)).toBeNull();
    }
  });

  it('laisse libre loin de toute route', () => {
    expect(snapToRoad([0, 12], 'storage', [straight])).toBeNull();
    expect(snapToRoad([0, 0], 'storage', [])).toBeNull();
  });
});
