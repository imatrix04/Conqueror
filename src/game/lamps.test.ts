import { describe, expect, it } from 'vitest';
import type { Construction } from './constructions';
import { lampObstacle, lampPoints } from './lamps';
import { storagePoints } from './storage';

const lamp = (id: number, x: number, z: number): Construction => ({ id, kind: 'lamp', owner: 1, points: lampPoints([x, z]) });

describe('lampadaires', () => {
  it('se posent sur deux points, dont le premier est le pied', () => {
    expect(lampPoints([3.456, 1])[0]).toEqual([3.46, 1]);
    expect(lampPoints([0, 0])).toHaveLength(2);
  });

  it('laissent de la place entre eux et aux bâtiments', () => {
    const shed: Construction = { id: 2, kind: 'storage', owner: 1, points: storagePoints([10, 0], 0) };
    const built = [lamp(1, 0, 0), shed];
    expect(lampObstacle([5, 5], [], [], built)).toBeNull();
    expect(lampObstacle([0.5, 0], [], [], built)).toBe('un autre lampadaire est tout près');
    expect(lampObstacle([10, 0], [], [], built)).toBe('un bâtiment ou un champ est là');
    expect(lampObstacle([5000, 0], [], [], built)).toBe('trop près du bord de la carte');
  });
});
