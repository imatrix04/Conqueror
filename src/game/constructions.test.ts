import { describe, expect, it } from 'vitest';
import { BUILD_RANGE, inRange, makeFencePath, snapToFence } from './constructions';
import { movePlayer } from './movement';
import type { Road } from './roads';

const fence: Road = { id: 1, points: makeFencePath([-4, 2], [4, 2], []) };

describe('constructions', () => {
  it('limite la construction aux environs du joueur', () => {
    expect(inRange({ x: 0, z: 0 }, [BUILD_RANGE - 0.1, 0])).toBe(true);
    expect(inRange({ x: 0, z: 0 }, [BUILD_RANGE, BUILD_RANGE])).toBe(false);
  });

  it('trace une clôture droite et la raccorde aux bouts existants', () => {
    expect(fence.points.length).toBeGreaterThan(5);
    for (const [, z] of fence.points) expect(z).toBe(2);
    expect(snapToFence([fence], [4.5, 2.5])).toEqual([4, 2]);
    expect(snapToFence([fence], [8, 8])).toEqual([8, 8]);
  });

  it('empêche de traverser une clôture', () => {
    let player = { x: 0.3, z: 0, heading: 0 };
    for (let i = 0; i < 60; i++) {
      player = movePlayer(player, { x: 0, z: 1 }, 0.05, { trees: [], rivers: [], fences: [fence] });
    }
    expect(player.z).toBeLessThan(2);
    expect(player.z).toBeGreaterThan(1);
  });
});
