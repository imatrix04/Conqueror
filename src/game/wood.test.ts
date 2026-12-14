import { describe, expect, it } from 'vitest';
import { rayCylinder } from '../render/picking';
import { blockingTrees } from './constructions';
import { logsOf } from './wood';

const tree = { x: 0, z: 0, scale: 1 };

describe('arbres', () => {
  it('bloquent une construction qui passe dessus, pas à côté', () => {
    const through: [number, number][] = [[-5, 0], [5, 0]];
    const beside: [number, number][] = [[-5, 3], [5, 3]];
    expect(blockingTrees('road', through, [tree])).toEqual([tree]);
    expect(blockingTrees('fence', through, [tree])).toEqual([tree]);
    expect(blockingTrees('road', beside, [tree])).toEqual([]);
    // Une route est plus large qu'une clôture.
    const near: [number, number][] = [[-5, 1.4], [5, 1.4]];
    expect(blockingTrees('road', near, [tree])).toEqual([tree]);
    expect(blockingTrees('fence', near, [tree])).toEqual([]);
  });

  it('laissent trois bûches à côté de la souche', () => {
    const logs = logsOf(tree, 3);
    expect(logs).toHaveLength(3);
    for (const log of logs) expect(Math.hypot(log.x, log.z)).toBeGreaterThan(0.5);
  });

  it('se visent à la souris', () => {
    const cylinder = { x: 0, z: 0, radius: 1, bottom: 0, top: 5 };
    expect(rayCylinder({ x: 0, y: 2, z: -10 }, { x: 0, y: 0, z: 1 }, cylinder)).toBeCloseTo(9);
    expect(rayCylinder({ x: 3, y: 2, z: -10 }, { x: 0, y: 0, z: 1 }, cylinder)).toBeNull();
    expect(rayCylinder({ x: 0, y: 8, z: -10 }, { x: 0, y: 0, z: 1 }, cylinder)).toBeNull();
  });
});
