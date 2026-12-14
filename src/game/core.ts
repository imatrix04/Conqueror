export const MAP_SIZE = 160;
/** Largeur du décor qui entoure la carte, hors d'atteinte du joueur. */
export const MARGIN = 70;

/** Générateur pseudo-aléatoire : une même graine donne la même suite. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
