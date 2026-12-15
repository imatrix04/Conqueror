// La carrière : les mineurs y ont leur poste. Elle délimite une zone d'extraction :
// ils ne tirent de la pierre que des rochers de cette zone.
// Le serveur refait les mêmes calculs : voir electron/server.cjs.
import type { RoadPoint } from './roads';

/** Rayon de la zone d'extraction autour d'une carrière. */
export const QUARRY_RADIUS = 18;

/** Vrai si le point est dans la zone d'une de ces carrières. `slack` : marge pour le décalage réseau. */
export function inQuarry(quarries: readonly { points: readonly RoadPoint[] }[], x: number, z: number, slack = 0): boolean {
  return quarries.some(({ points: [[qx, qz]] }) => Math.hypot(x - qx, z - qz) <= QUARRY_RADIUS + slack);
}
