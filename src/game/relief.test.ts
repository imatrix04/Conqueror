import { describe, expect, it } from 'vitest';
import { applyRoads } from './roads';
import { reliefObstacle, reliefPoints, RELIEF_LIMIT, type Stamp } from './relief';
import { createTerrain } from './terrain';

const stamp = (id: number, kind: Stamp['kind'], x: number, z: number): Stamp => ({ id, kind, points: reliefPoints([x, z]) });

describe('terrassement', () => {
  it('monte, creuse puis remet le sol naturel', () => {
    const terrain = createTerrain(5, []);
    const before = terrain.heightAt(10, 10);
    applyRoads(terrain, [], [], [stamp(1, 'raise', 10, 10)]);
    expect(terrain.heightAt(10, 10)).toBeGreaterThan(before + 0.2);
    applyRoads(terrain, [], [], [stamp(1, 'lower', 10, 10)]);
    expect(terrain.heightAt(10, 10)).toBeLessThan(before - 0.2);
    applyRoads(terrain, [], []);
    expect(terrain.heightAt(10, 10)).toBeCloseTo(before, 5);
  });

  it('ne dépasse pas la limite et reste local', () => {
    const terrain = createTerrain(5, []);
    const before = terrain.heightAt(10, 10);
    const far = terrain.heightAt(30, 30);
    applyRoads(terrain, [], [], Array.from({ length: 40 }, (_, i) => stamp(i, 'raise', 10, 10)));
    expect(terrain.heightAt(10, 10) - before).toBeLessThanOrEqual(RELIEF_LIMIT + 1e-6);
    expect(terrain.heightAt(30, 30)).toBeCloseTo(far, 5);
  });

  it('aplanit vers la hauteur du centre', () => {
    const terrain = createTerrain(5, []);
    const spread = (x: number) => Math.abs(terrain.heightAt(x, 10) - terrain.heightAt(10, 10));
    const before = spread(12);
    applyRoads(terrain, [], [], [stamp(1, 'level', 10, 10), stamp(2, 'level', 10, 10)]);
    expect(spread(12)).toBeLessThanOrEqual(before);
  });

  it('refuse le bord de la carte', () => {
    expect(reliefObstacle([0, 0], [])).toBeNull();
    expect(reliefObstacle([100000, 0], [])).toBe('trop près du bord de la carte');
  });
});
