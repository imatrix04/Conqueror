import { describe, expect, it } from 'vitest';
import type { Construction } from './constructions';
import { isSawing } from './jobs';
import { inForest, SAWMILL_RADIUS } from './sawmill';

const mill = (id: number): Construction => ({ id, kind: 'sawmill', points: [[id * 100, 0], [id * 100, 1]], owner: 1 });
const house = (jobs: Construction['jobs']): Construction => ({ id: 50, kind: 'house', points: [[0, 0], [0, 1]], owner: 1, jobs });
const ours = () => true;

describe('scierie', () => {
  it('délimite une forêt circulaire', () => {
    const mills = [mill(1)];
    expect(inForest(mills, 100 + SAWMILL_RADIUS - 0.1, 0)).toBe(true);
    expect(inForest(mills, 100 + SAWMILL_RADIUS + 0.1, 0)).toBe(false);
    expect(inForest(mills, 100 + SAWMILL_RADIUS + 0.9, 0, 1)).toBe(true);
    expect(inForest([], 0, 0)).toBe(false);
  });

  it('ne tourne qu’avec un bûcheron par scierie, dans l’ordre de construction', () => {
    const all = [mill(2), mill(1), house(['lumberjack', 'idle'])];
    expect(isSawing(1, all, ours)).toBe(true);
    expect(isSawing(2, all, ours)).toBe(false);
    expect(isSawing(1, [mill(1), house(['idle'])], ours)).toBe(false);
  });
});
