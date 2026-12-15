import { describe, expect, it } from 'vitest';
import { buildCost, fenceCost, fenceSections, FENCE_SECTION, pay } from './economy';
import { resample, type RoadPoint } from './roads';

const line = (length: number): RoadPoint[] => [[0, 0], [length, 0]];

describe('coût des clôtures', () => {
  it('fait payer 1 bois pour 2 travées', () => {
    expect(fenceCost(line(FENCE_SECTION))).toBe(1);
    expect(fenceCost(line(FENCE_SECTION * 2))).toBe(1);
    expect(fenceCost(line(FENCE_SECTION * 3))).toBe(2);
    expect(fenceCost(line(FENCE_SECTION * 6))).toBe(3);
  });

  it('compte les travées réellement dessinées', () => {
    for (const length of [2, 3.3, 5, 7.7, 11]) {
      expect(fenceSections(line(length))).toBe(resample(line(length), FENCE_SECTION).length - 1);
    }
  });

  it('fait payer 6 bois l’entrepôt, et rien pour une route', () => {
    expect(buildCost('storage', line(1))).toBe(6);
    expect(buildCost('road', line(20))).toBe(0);
    expect(buildCost('fence', line(FENCE_SECTION * 6))).toBe(3);
  });

  it('prend le bois porté puis celui des entrepôts', () => {
    const storages = [{ id: 1, stock: { wood: 2 } }, { id: 2, stock: { wood: 5 } }];
    expect(pay(3, 9, storages)).toEqual({ carried: 6, stocks: [] });
    expect(pay(6, 1, storages)).toEqual({ carried: 0, stocks: [[1, { wood: 0, wheat: 0, potato: 0, flour: 0, wool: 0 }], [2, { wood: 2, wheat: 0, potato: 0, flour: 0, wool: 0 }]] });
    expect(pay(9, 1, storages)).toBeNull();
  });
});
