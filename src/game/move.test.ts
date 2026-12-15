import { describe, expect, it } from 'vitest';
import type { Construction } from './constructions';
import { movedPoints, moveProblem } from './move';
import { footprint, storagePoints } from './storage';

const hall: Construction = { id: 1, kind: 'townhall', owner: 1, points: storagePoints([0, 0], 0) };
const shed: Construction = { id: 2, kind: 'storage', owner: 1, stock: { wood: 4 }, points: storagePoints([10, 0], 0) };
const fence: Construction = { id: 3, kind: 'fence', owner: 1, points: [[-2, 8], [0, 8], [2, 8]] };
const context = (player = { x: 0, z: 5 }) => ({
  constructions: [hall, shed, fence],
  builder: { me: 1 },
  trees: [],
  rivers: [],
  player,
});

describe('déplacement', () => {
  it('tourne un bâtiment par quarts de tour en gardant son orientation', () => {
    expect(movedPoints(shed, [5, 5], 0)).toEqual(storagePoints([5, 5], 0));
    expect(footprint(movedPoints(shed, [5, 5], 1))).toMatchObject({ x: 5, z: 5, hx: 1.5, hz: 2 });
  });

  it('déplace et tourne une clôture sans changer sa longueur', () => {
    const moved = movedPoints(fence, [5, 5], 2);
    expect(moved).toEqual([[5, 3], [5, 5], [5, 7]]);
  });

  it('refuse les places prises, lointaines ou appartenant à un autre', () => {
    expect(moveProblem(shed, movedPoints(shed, [9, 5], 0), context())).toBeNull();
    expect(moveProblem(shed, movedPoints(shed, [0, 8], 0), context())).toBe('une clôture passe ici');
    expect(moveProblem(shed, movedPoints(shed, [30, 0], 0), context())).toBe('trop loin du personnage');
    expect(moveProblem(shed, shed.points, { ...context(), builder: { me: 2 } })).toBe('cette construction n’est pas à toi');
  });

  it('ne laisse rien hors du terrain en déplaçant l’hôtel de ville', () => {
    const far = movedPoints(hall, [-30, 0], 0);
    expect(moveProblem(hall, far, context({ x: -20, z: 0 }))).toBe('des constructions sortiraient du terrain');
    expect(moveProblem(hall, movedPoints(hall, [-8, 0], 0), context())).toBeNull();
  });
});
