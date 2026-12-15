import { describe, expect, it } from 'vitest';
import { grind } from './mill';
import { emptyStock } from './stock';

const kept = () => false;

describe('moulin', () => {
  it('moud 2 blé en 1 farine', () => {
    const storages = [{ id: 1, stock: { wheat: 5 }, limits: { wheat: 12, flour: 6 } }];
    expect(grind(storages, kept)).toEqual([[1, { ...emptyStock(), wheat: 3, flour: 1 }]]);
  });

  it('ne moud rien sans assez de blé ni de place pour la farine', () => {
    expect(grind([{ id: 1, stock: { wheat: 1 } }], kept)).toBeNull();
    expect(grind([{ id: 1, stock: { wheat: 6 }, limits: { flour: 0, wool: 0 } }], kept)).toBeNull();
  });

  it('prend le blé dans un autre entrepôt que celui qui reçoit la farine', () => {
    const storages = [
      { id: 1, stock: { wheat: 2 }, limits: { flour: 0, wool: 0 } },
      { id: 2, limits: { flour: 5 } },
    ];
    expect(grind(storages, kept)).toEqual([
      [2, { ...emptyStock(), flour: 1 }],
      [1, emptyStock()],
    ]);
  });
});
