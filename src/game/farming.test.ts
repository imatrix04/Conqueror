import { describe, expect, it } from 'vitest';
import { CROPS, stageOf, timeLeft } from './farming';

describe('cultures', () => {
  it('pousse par stades jusqu’à la récolte', () => {
    const { seconds } = CROPS.wheat;
    expect([0, 0.3, 0.7, 1, 3].map((part) => stageOf('wheat', seconds * part))).toEqual([0, 1, 2, 3, 3]);
    expect(timeLeft('wheat', seconds - 0.5)).toBe(1);
    expect(timeLeft('wheat', seconds * 2)).toBe(0);
  });
});
