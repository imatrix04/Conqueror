// La scierie : les bûcherons y ont leur poste. Elle délimite une forêt entretenue :
// ils n'abattent que les arbres de cette zone, et ceux-ci sont vite replantés.
// Le serveur refait les mêmes calculs : voir electron/server.cjs.
import type { RoadPoint } from './roads';

/** Rayon de la forêt entretenue autour d'une scierie. */
export const SAWMILL_RADIUS = 16;
/** Temps avant qu'un arbre abattu dans cette forêt soit replanté (contre REGROW_SECONDS ailleurs). */
export const FOREST_REGROW_SECONDS = 40;

/** Vrai si le point est dans la forêt d'une de ces scieries. `slack` : marge pour le décalage réseau. */
export function inForest(sawmills: readonly { points: readonly RoadPoint[] }[], x: number, z: number, slack = 0): boolean {
  return sawmills.some(({ points: [[sx, sz]] }) => Math.hypot(x - sx, z - sz) <= SAWMILL_RADIUS + slack);
}
