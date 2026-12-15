import { describe, expect, it } from 'vitest';
import { findPath, type Obstacles } from './path';
import type { RoadPoint } from './roads';

/** Un mur de x = 0, de z = -6 à z = 6. */
const wall: Obstacles = { blocked: (x, z) => Math.abs(x) < 0.8 && Math.abs(z) <= 6, cost: () => 1 };

describe('contournement', () => {
  it('va tout droit quand rien ne gêne', () => {
    expect(findPath([-5, 10], [5, 10], wall)).toEqual([[5, 10]]);
  });

  it('contourne un obstacle sans jamais le traverser', () => {
    const path: RoadPoint[] = [[-5, 0], ...findPath([-5, 0], [5, 0], wall)];
    expect(path.at(-1)).toEqual([5, 0]);
    expect(path.length).toBeGreaterThan(2);
    for (let i = 1; i < path.length; i++) {
      for (let t = 0; t <= 1; t += 0.05) {
        const x = path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t;
        const z = path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t;
        expect(wall.blocked(x, z)).toBe(false);
      }
    }
  });

  it('évite l’eau quand il existe un passage à sec', () => {
    const pond: Obstacles = { blocked: () => false, cost: (x, z) => (Math.abs(x) < 2 && z < 3 && z > -20 ? 6 : 1) };
    const path = findPath([-6, 0], [6, 0], pond);
    expect(Math.max(...path.map((p) => p[1]))).toBeGreaterThanOrEqual(2.5);
  });
});
