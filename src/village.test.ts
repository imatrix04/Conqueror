import { describe, expect, it } from 'vitest';
import type { Construction } from './game/constructions';
import { footprint, footprintPoint } from './game/storage';
import { createVillage } from './village';

const house: Construction = { id: 1, kind: 'house', owner: 1, points: [[0, 0], [0, 1]], jobs: ['idle', 'idle'] };

const village = (bedtime: () => boolean) =>
  createVillage({
    bedtime,
    builder: () => ({ me: 1 }),
    constructions: () => [house],
    trees: [],
    standing: () => false,
    rivers: [],
    food: () => ({ wheat: 0, potato: 0 }),
    fell() {},
    deliver() {},
    sow() {},
    harvest() {},
  });

describe('nuit au village', () => {
  it('fait rentrer les habitants par la porte, puis les fait ressortir au matin', () => {
    let night = false;
    const life = village(() => night);
    life.update(0.05);
    expect(life.pose(1, 0).asleep).toBeFalsy();

    night = true;
    for (let i = 0; i < 1200; i++) {
      life.update(0.05);
      life.pose(1, 0);
    }
    const area = footprint(house.points, 'house');
    const [x, z] = footprintPoint(area, -0.6, area.hd + 0.55);
    const asleep = life.pose(1, 0);
    expect(asleep.asleep).toBe(true);
    expect(Math.hypot(asleep.x - x, asleep.z - z)).toBeLessThan(0.5);

    night = false;
    life.update(0.05);
    expect(life.pose(1, 0).asleep).toBeFalsy();
  });

  it('les trouve déjà couchés quand on arrive en pleine nuit', () => {
    const life = village(() => true);
    life.update(0.05);
    expect(life.pose(1, 1).asleep).toBe(true);
  });
});
