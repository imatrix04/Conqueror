import { describe, expect, it } from 'vitest';
import { applyRoads, makeRoadPath, roadAt, ROAD_HALF_WIDTH, type Road, type RoadPoint } from './roads';
import { riverDistance, riverPoint, riverLength, RIVER_HALF_WIDTH } from './rivers';
import { createWorld } from './world';

const world = createWorld(2);
const { terrain, rivers, spawn } = world;

describe('routes', () => {
  const stroke: RoadPoint[] = [
    [spawn.x, spawn.z],
    [spawn.x + 4, spawn.z + 8],
    [spawn.x, spawn.z + 16],
  ];
  const road: Road = { id: 1, points: makeRoadPath(stroke, rivers) };

  it('adoucit le trait et garde ses extrémités', () => {
    expect(road.points.length).toBeGreaterThan(10);
    expect(road.points[0]).toEqual([spawn.x, spawn.z]);
  });

  it("s'arrête avant l'eau", () => {
    const [river] = rivers;
    const middle = riverPoint(river, riverLength(river) / 2);
    const path = makeRoadPath([[spawn.x, spawn.z], middle], rivers);
    for (const [x, z] of path) expect(riverDistance(rivers, x, z)).toBeGreaterThanOrEqual(RIVER_HALF_WIDTH + 0.9);
  });

  it('aplanit le terrain, puis le restaure quand on efface', () => {
    const before = road.points.map(([x, z]) => terrain.heightAt(x, z));
    const roughness = (h: number[]) => h.slice(2).reduce((sum, v, i) => sum + Math.abs(v - 2 * h[i + 1] + h[i]), 0);

    applyRoads(terrain, [road], rivers);
    const flattened = road.points.map(([x, z]) => terrain.heightAt(x, z));
    expect(roughness(flattened)).toBeLessThan(roughness(before) * 0.6);

    applyRoads(terrain, [], rivers);
    expect(road.points.map(([x, z]) => terrain.heightAt(x, z))).toEqual(before);
  });

  it('se retrouve sous un point proche seulement', () => {
    const [x, z] = road.points[5];
    expect(roadAt([road], x, z)).toBe(road);
    expect(roadAt([road], x + ROAD_HALF_WIDTH + 6, z)).toBeUndefined();
  });
});
