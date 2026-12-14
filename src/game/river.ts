/** La rivière serpente du haut (z positif) vers le bas de la carte. */
export const RIVER_HALF_WIDTH = 2.6;
export const WATER_LEVEL = -0.45;
export const CURRENT_SPEED = 1.6;

/** Position du milieu de la rivière à une hauteur z de la carte. */
export function riverX(z: number): number {
  return 11 + 5 * Math.sin(z * 0.09) + 2.5 * Math.sin(z * 0.23 + 1);
}

/** Distance (mesurée en x) au milieu de la rivière. */
export function riverDistance(x: number, z: number): number {
  return Math.abs(x - riverX(z));
}

export function isInWater(x: number, z: number): boolean {
  return riverDistance(x, z) < RIVER_HALF_WIDTH - 0.3;
}
