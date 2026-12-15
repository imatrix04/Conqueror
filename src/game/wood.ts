// Abattage des arbres et bois laissé au sol.
import type { Tree } from './trees';

/** Distance maximale au tronc pour donner un coup de hache. Voir aussi electron/server.cjs. */
export const CHOP_REACH = 3.8;
export const HITS_TO_FELL = 4;
/** Bois porté au maximum. Voir aussi electron/server.cjs. */
export const CARRY_MAX = 9;
export const LOGS_PER_TREE = 3;
/** Coups de hache pour arracher une souche, et le bois qu'elle donne. */
export const HITS_TO_UPROOT = 2;
export const WOOD_PER_STUMP = 1;
/** Temps avant qu'une souche laissée en place redonne un arbre. Voir aussi electron/server.cjs. */
export const REGROW_SECONDS = 180;

export interface Log {
  x: number;
  z: number;
  /** Orientation de la bûche, en radians. */
  angle: number;
  /** 0 au sol, 1 posée sur les autres. */
  layer: number;
}

/** Milieu du tas de bûches, là où l'on clique pour les ramasser. */
export function pileCenter(tree: Tree, index: number): [x: number, z: number] {
  const angle = index * 2.4;
  return [tree.x + Math.sin(angle), tree.z + Math.cos(angle)];
}

/**
 * Les bûches d'un arbre abattu, en petit tas à côté de la souche. Elles se
 * déduisent de l'arbre : tous les joueurs les voient au même endroit.
 */
export function logsOf(tree: Tree, index: number): Log[] {
  const angle = index * 2.4;
  const [sideX, sideZ] = [Math.sin(angle), Math.cos(angle)];
  return [
    { offset: 0.8, layer: 0 },
    { offset: 1.2, layer: 0 },
    { offset: 1, layer: 1 },
  ].map(({ offset, layer }) => ({ x: tree.x + sideX * offset, z: tree.z + sideZ * offset, angle, layer }));
}
