import { describe, expect, it } from 'vitest';
import { DAY_SECONDS, daylightAt, hourAt } from './daytime';

describe('cycle jour et nuit', () => {
  it('fait le tour du cadran en une journée de jeu', () => {
    expect(hourAt(0)).toBe(0);
    expect(hourAt(DAY_SECONDS / 2)).toBe(12);
    expect(hourAt(DAY_SECONDS * 3.25)).toBe(6);
  });

  it('passe de la nuit au jour sans à-coup', () => {
    expect(daylightAt(1).night).toBe(1);
    expect(daylightAt(12).night).toBe(0);
    expect(daylightAt(12).sunStrength).toBeGreaterThan(daylightAt(1).sunStrength);
    for (let hour = 0; hour < 24; hour += 0.1) {
      expect(Math.abs(daylightAt(hour + 0.1).night - daylightAt(hour).night)).toBeLessThan(0.1);
    }
  });
});
