import { describe, expect, it } from 'vitest';
import { deposit, emptyStock, foodIn, maxLimit, roomFor, withdraw } from './stock';

describe('stock', () => {
  it('respecte la limite de chaque objet et la place totale', () => {
    const storage = { id: 1, stock: { wood: 30, wheat: 5, potato: 0 }, limits: { wood: 30, wheat: 8, potato: 12, flour: 0, wool: 0, stone: 0 } };
    expect(roomFor(storage, 'wheat', false)).toBe(3);
    // 35 déjà rangés sur 50 : il reste 15 de place, mais la limite des patates est 12.
    expect(roomFor(storage, 'potato', false)).toBe(12);
    expect(roomFor({ ...storage, limits: { potato: 40 } }, 'potato', false)).toBe(15);
    expect(roomFor({ ...storage, limits: { potato: 90 } }, 'potato', true)).toBe(65);
    // La place se partage : 20 + 10 + 20 font 50.
    expect(maxLimit({ limits: { wood: 20, wheat: 20, potato: 10, flour: 0, wool: 0, stone: 0 } }, 'wheat', 50)).toBe(20);
    expect(maxLimit({ limits: { wood: 20, wheat: 20, potato: 10, flour: 0, wool: 0, stone: 0 } }, 'potato', 100)).toBe(60);
    expect(roomFor({ limits: { wood: 0 } }, 'wood', false)).toBe(0);
  });

  it('range dans le premier entrepôt qui a de la place', () => {
    const storages = [{ id: 1, limits: { wheat: 2 } }, { id: 2, limits: { wheat: 2 } }];
    const { stocks, stored } = deposit(storages, 'wheat', 4, () => false);
    expect(stored).toBe(4);
    expect(stocks).toEqual([
      [1, { ...emptyStock(), wheat: 2 }],
      [2, { ...emptyStock(), wheat: 2 }],
    ]);
    expect(deposit([{ id: 1, limits: { wheat: 1 } }], 'wheat', 4, () => false).stored).toBe(1);
  });

  it('retire de plusieurs entrepôts', () => {
    const storages = [{ id: 1, stock: { wheat: 1 } }, { id: 2, stock: { wheat: 5 } }];
    expect(foodIn(storages)).toEqual({ wheat: 6, potato: 0 });
    expect(withdraw(storages, 'wheat', 3)).toEqual([
      [1, { ...emptyStock(), wheat: 0 }],
      [2, { ...emptyStock(), wheat: 3 }],
    ]);
  });
});
