import { describe, expect, it } from 'vitest';
import type { Construction } from './constructions';
import { isQuarrying } from './jobs';
import { inQuarry, QUARRY_RADIUS } from './quarry';

const pit = (id: number): Construction => ({ id, kind: 'quarry', points: [[id * 100, 0], [id * 100, 1]], owner: 1 });
const house = (jobs: Construction['jobs']): Construction => ({ id: 50, kind: 'house', points: [[0, 0], [0, 1]], owner: 1, jobs });
const ours = () => true;

describe('carrière', () => {
  it('délimite une zone circulaire', () => {
    const pits = [pit(1)];
    expect(inQuarry(pits, 100 + QUARRY_RADIUS - 0.1, 0)).toBe(true);
    expect(inQuarry(pits, 100 + QUARRY_RADIUS + 0.1, 0)).toBe(false);
    expect(inQuarry(pits, 100 + QUARRY_RADIUS + 0.9, 0, 1)).toBe(true);
    expect(inQuarry([], 0, 0)).toBe(false);
  });

  it('ne tourne qu’avec un mineur par carrière, dans l’ordre de construction', () => {
    const all = [pit(2), pit(1), house(['miner', 'idle'])];
    expect(isQuarrying(1, all, ours)).toBe(true);
    expect(isQuarrying(2, all, ours)).toBe(false);
    expect(isQuarrying(1, [pit(1), house(['lumberjack'])], ours)).toBe(false);
  });
});
