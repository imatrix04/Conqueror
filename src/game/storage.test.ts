import { describe, expect, it } from 'vitest';
import { movePlayer } from './movement';
import { footprint, pathHitsStorage, storageObstacle, storagePoints } from './storage';

const storage = { id: 1, points: storagePoints([0, 4], 0) };

describe('entrepôt', () => {
  it('tourne par quarts de tour', () => {
    expect(footprint(storagePoints([0, 0], 0))).toMatchObject({ hx: 2, hz: 1.5 });
    expect(footprint(storagePoints([0, 0], 1))).toMatchObject({ hx: 1.5, hz: 2 });
  });

  it('refuse les arbres, les clôtures et les bâtiments qui se chevauchent', () => {
    const points = storagePoints([0, 0], 0);
    expect(storageObstacle(points, [], [], [], [], [])).toBeNull();
    expect(storageObstacle(points, [{ x: 1, z: 1, scale: 1 }], [], [], [], [])).toBe('un arbre gêne');
    expect(storageObstacle(points, [], [], [], [{ id: 2, points: [[-4, 0], [4, 0]] }], [])).toBe('une clôture passe ici');
    expect(storageObstacle(points, [], [], [], [], [storage])).toBeNull();
    expect(storageObstacle(storagePoints([1, 3], 0), [], [], [], [], [storage])).toBe('un autre bâtiment est là');
  });

  it('ne se laisse traverser ni par un tracé ni par un joueur', () => {
    expect(pathHitsStorage([[-6, 4], [6, 4]], [storage], 0.2)).toBe(true);
    expect(pathHitsStorage([[-6, 9], [6, 9]], [storage], 0.2)).toBe(false);
    let player = { x: 0, z: 0, heading: 0 };
    for (let i = 0; i < 60; i++) {
      player = movePlayer(player, { x: 0, z: 1 }, 0.05, { trees: [], rivers: [], storages: [storage] });
    }
    expect(player.z).toBeLessThan(2.5);
    expect(player.z).toBeGreaterThan(1.5);
  });
});
