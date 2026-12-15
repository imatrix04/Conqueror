import { describe, expect, it } from 'vitest';
import { generateRocks, mountainBump, MAX_ROCK_STONE, MOUNTAIN_COUNT, onMountain, PLAIN_ROCKS, rockObstacles } from './rocks';
import { createWorld } from './world';

describe('rochers et montagnes', () => {
  const world = createWorld(42);

  it('donnent le même monde à la même graine', () => {
    const again = generateRocks(42, world.rivers, world.spawn);
    expect(again.rocks).toEqual(world.rocks);
    expect(again.mountains).toEqual(world.mountains);
    expect(generateRocks(43, world.rivers, world.spawn).rocks).not.toEqual(world.rocks);
  });

  it('placent des montagnes loin du départ, et des rochers en plaine et en montagne', () => {
    expect(world.mountains.length).toBeGreaterThan(0);
    expect(world.mountains.length).toBeLessThanOrEqual(MOUNTAIN_COUNT);
    for (const m of world.mountains) expect(Math.hypot(m.x - world.spawn.x, m.z - world.spawn.z)).toBeGreaterThan(28);
    expect(world.rocks.filter((r) => !r.mountain)).toHaveLength(PLAIN_ROCKS);
    expect(world.rocks.some((r) => r.mountain)).toBe(true);
  });

  it('mettent bien plus de pierre dans les montagnes que dans les prés', () => {
    const most = (mountain: boolean) => Math.max(...world.rocks.filter((r) => r.mountain === mountain).map((r) => r.stone));
    const least = (mountain: boolean) => Math.min(...world.rocks.filter((r) => r.mountain === mountain).map((r) => r.stone));
    expect(least(true)).toBeGreaterThan(most(false));
    expect(most(true)).toBeLessThanOrEqual(MAX_ROCK_STONE);
  });

  it('surélèvent le sol et dégagent les arbres sur le cœur d’une montagne', () => {
    const [m] = world.mountains;
    expect(mountainBump(world.mountains, m.x, m.z)).toBeGreaterThan(3);
    expect(mountainBump(world.mountains, m.x + m.radius * 1.2, m.z)).toBe(0);
    expect(world.terrain.heightAt(m.x, m.z)).toBeGreaterThan(2);
    expect(world.trees.some((t) => Math.hypot(t.x - m.x, t.z - m.z) < m.radius * 0.7)).toBe(false);
    expect(onMountain(world.mountains, m.x, m.z)).toBe(true);
  });

  it('ne barrent plus le passage une fois vidés', () => {
    const left = (index: number) => (index === 0 ? 0 : 1);
    expect(rockObstacles(world.rocks, left)).toHaveLength(world.rocks.length - 1);
  });
});
