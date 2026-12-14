import { describe, expect, it } from 'vitest';
import { movePlayer, PLAYER_RADIUS, PLAYER_SPEED } from './movement';
import { isInWater, riverDistance, riverX, WATER_LEVEL } from './river';
import { createTerrain } from './terrain';
import { generateTrees, MAP_SIZE, TREE_COUNT, TREE_RADIUS } from './world';

const start = { x: 0, z: 0, heading: 0 };

describe('movePlayer', () => {
  it('avance à la même vitesse en diagonale', () => {
    const moved = movePlayer(start, { x: 1, z: 1 }, 1, []);
    expect(Math.hypot(moved.x, moved.z)).toBeCloseTo(PLAYER_SPEED);
  });

  it('ne traverse pas un arbre', () => {
    const tree = { x: 0, z: 1, scale: 1 };
    const moved = movePlayer(start, { x: 0, z: 1 }, 0.1, [tree]);
    expect(Math.hypot(moved.x - tree.x, moved.z - tree.z)).toBeCloseTo(PLAYER_RADIUS + TREE_RADIUS);
  });

  it('reste sur la carte', () => {
    const moved = movePlayer(start, { x: 1, z: 0 }, 1000, []);
    expect(moved.x).toBe(MAP_SIZE / 2 - PLAYER_RADIUS);
  });
});

describe('rivière et relief', () => {
  it('entraîne un joueur immobile vers l\'aval', () => {
    const inRiver = { x: riverX(0), z: 0, heading: 0 };
    const moved = movePlayer(inRiver, { x: 0, z: 0 }, 1, []);
    expect(moved.z).toBeLessThan(0);
    expect(isInWater(moved.x, moved.z)).toBe(true);
  });

  it('creuse le lit sous l\'eau et garde les berges au sec', () => {
    const terrain = createTerrain(1066);
    for (let z = -38; z <= 38; z += 2) {
      expect(terrain.heightAt(riverX(z), z)).toBeLessThan(WATER_LEVEL);
      expect(terrain.heightAt(riverX(z) - 5, z)).toBeGreaterThan(WATER_LEVEL);
      expect(terrain.heightAt(riverX(z) + 5, z)).toBeGreaterThan(WATER_LEVEL);
    }
  });

  it('ne plante pas d\'arbre dans la rivière', () => {
    for (const tree of generateTrees(1066)) expect(riverDistance(tree.x, tree.z)).toBeGreaterThan(3);
  });
});

describe('generateTrees', () => {
  it('donne la même carte pour la même graine', () => {
    expect(generateTrees(42)).toEqual(generateTrees(42));
    expect(generateTrees(42)).toHaveLength(TREE_COUNT);
  });
});
