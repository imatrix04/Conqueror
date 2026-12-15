import { describe, expect, it } from 'vitest';
import type { Construction } from './constructions';
import { isPlant, plantObstacle, plantPoints, PLANT_SPACING } from './plants';

const plant = (id: number, x: number, z: number): Construction => ({ id, kind: 'fern', owner: 1, points: plantPoints([x, z]) });

describe('plantes', () => {
  it('reconnaît les plantes', () => {
    expect(isPlant('hydrangea')).toBe(true);
    expect(isPlant('lamp')).toBe(false);
    expect(isPlant(undefined)).toBe(false);
  });

  it('refuse une plante trop près d’une autre, ou d’un arbre, ou du bord', () => {
    expect(plantObstacle([5, 5], [], [], [])).toBeNull();
    expect(plantObstacle([5 + PLANT_SPACING / 2, 5], [], [], [plant(1, 5, 5)])).toMatch(/plante/);
    expect(plantObstacle([5 + PLANT_SPACING + 0.1, 5], [], [], [plant(1, 5, 5)])).toBeNull();
    expect(plantObstacle([5, 5], [{ x: 5, z: 5, scale: 1 }], [], [])).toMatch(/arbre/);
    expect(plantObstacle([10000, 0], [], [], [])).toMatch(/bord/);
  });
});
