import { describe, expect, it } from 'vitest';
import { MAP_SIZE } from './core';
import { movePlayer, PLAYER_RADIUS, PLAYER_SPEED } from './movement';
import { currentAt, generateRivers, riverDistance, riverLength, riverPoint, sampleRiver, RIVER_HALF_WIDTH, WATER_LEVEL } from './rivers';
import { TREE_COUNT, TREE_RADIUS } from './trees';
import { createWorld } from './world';

const start = { x: 0, z: 0, heading: 0 };
const empty = { trees: [], rivers: [] };
const HALF = MAP_SIZE / 2;
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

describe('movePlayer', () => {
  it('avance à la même vitesse en diagonale', () => {
    const moved = movePlayer(start, { x: 1, z: 1 }, 1, empty);
    expect(Math.hypot(moved.x, moved.z)).toBeCloseTo(PLAYER_SPEED);
  });

  it('ne traverse pas un arbre', () => {
    const tree = { x: 0, z: 1, scale: 1 };
    const moved = movePlayer(start, { x: 0, z: 1 }, 0.1, { trees: [tree], rivers: [] });
    expect(Math.hypot(moved.x - tree.x, moved.z - tree.z)).toBeCloseTo(PLAYER_RADIUS + TREE_RADIUS);
  });

  it('reste sur la carte', () => {
    const moved = movePlayer(start, { x: 1, z: 0 }, 1000, empty);
    expect(moved.x).toBe(MAP_SIZE / 2 - PLAYER_RADIUS);
  });

  it("entraîne un joueur immobile vers l'aval, y compris dans les virages", () => {
    for (const river of SEEDS.flatMap(generateRivers)) {
      const from = riverLength(river) / 2;
      let player = { x: 0, z: 0, heading: 0 };
      [player.x, player.z] = riverPoint(river, from);
      for (let i = 0; i < 120; i++) player = movePlayer(player, { x: 0, z: 0 }, 1 / 60, { trees: [], rivers: [river] });
      const sample = sampleRiver(river, player.x, player.z);
      expect(sample.along).toBeGreaterThan(from + 2);
      expect(sample.distance).toBeLessThan(1);
    }
  });
});

describe('createWorld', () => {
  it('donne le même monde pour la même graine', () => {
    const [a, b] = [createWorld(42), createWorld(42)];
    expect(a.rivers).toEqual(b.rivers);
    expect(a.trees).toEqual(b.trees);
    expect(a.terrain.triangles).toEqual(b.terrain.triangles);
  });

  it('tire entre 1 et 3 rivières', () => {
    expect(new Set(SEEDS.map((seed) => generateRivers(seed).length))).toEqual(new Set([1, 2, 3]));
  });

  it('met de l’eau dans le lit et garde la terre au sec, croisements compris', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const { rivers, terrain } = createWorld(seed);
      for (let x = 2 - HALF; x <= HALF - 2; x += 2.7) {
        for (let z = 2 - HALF; z <= HALF - 2; z += 2.7) {
          const distance = riverDistance(rivers, x, z);
          if (distance < 1) expect(terrain.heightAt(x, z)).toBeLessThan(WATER_LEVEL);
          // Sur les berges seulement : plus loin, un creux peut descendre sous ce niveau.
          if (distance > 4.6 && distance < 5.5) expect(terrain.heightAt(x, z)).toBeGreaterThan(WATER_LEVEL);
          expect(currentAt(rivers, x, z) !== undefined).toBe(distance < RIVER_HALF_WIDTH - 0.3);
        }
      }
    }
  });

  it('produit des croisements et des virages francs', () => {
    const maps = SEEDS.map(generateRivers);
    const crossing = maps.filter((rivers) =>
      rivers.some((a, i) => rivers.slice(i + 1).some((b) => a.points.some(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < HALF && sampleRiver(b, x, z).distance < 0.5))),
    );
    expect(crossing.length).toBeGreaterThan(5);
    const headings = maps[0][0].points.slice(1).map(([x, z], i) => Math.atan2(z - maps[0][0].points[i][1], x - maps[0][0].points[i][0]));
    expect(headings.some((h) => Math.abs(Math.sin(h - headings[0])) > 0.6)).toBe(true);
  });

  it('place le départ et les arbres au sec', () => {
    for (const seed of SEEDS.slice(0, 15)) {
      const { rivers, trees, spawn } = createWorld(seed);
      expect(riverDistance(rivers, spawn.x, spawn.z)).toBeGreaterThan(RIVER_HALF_WIDTH + 4);
      expect(trees).toHaveLength(TREE_COUNT);
      for (const tree of trees) expect(riverDistance(rivers, tree.x, tree.z)).toBeGreaterThan(RIVER_HALF_WIDTH + 1);
    }
  });
});
