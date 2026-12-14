import { describe, expect, it } from 'vitest';
import { HOUSE_DEPTH, HOUSE_RESIDENTS, residentPose } from './house';
import type { RoadPoint } from './roads';

const house: RoadPoint[] = [[0, 0], [0, 1]];

describe('habitants', () => {
  it('restent devant la maison, sans entrer dedans', () => {
    for (let resident = 0; resident < HOUSE_RESIDENTS; resident++) {
      for (let time = 0; time < 120; time += 0.4) {
        const { x, z } = residentPose(house, 3, resident, time);
        expect(z).toBeGreaterThan(HOUSE_DEPTH / 2);
        expect(Math.hypot(x, z)).toBeLessThan(6);
      }
    }
  });

  it('marchent sans se téléporter', () => {
    let previous = residentPose(house, 1, 0, 0);
    for (let time = 0.05; time < 60; time += 0.05) {
      const pose = residentPose(house, 1, 0, time);
      expect(Math.hypot(pose.x - previous.x, pose.z - previous.z)).toBeLessThan(0.1);
      previous = pose;
    }
  });
});
