// Règles et données du monde, sans aucune dépendance à l'affichage :
// le futur serveur multijoueur pourra importer ce dossier tel quel.
import { generateRivers, riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import { generateRocks, onMountain, type Mountain, type Rock } from './rocks';
import { createTerrain, type Terrain } from './terrain';
import { generateTrees, type Tree } from './trees';

export interface World {
  seed: number;
  rivers: River[];
  trees: Tree[];
  /** Rochers à miner, et petites montagnes qui en portent plus. */
  rocks: Rock[];
  mountains: Mountain[];
  terrain: Terrain;
  spawn: { x: number; z: number };
}

/** Point de départ au sec, le plus près possible du centre. */
function findSpawn(rivers: readonly River[]): { x: number; z: number } {
  for (let step = 0; ; step++) {
    const offset = (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2);
    // On essaie le long des deux axes, en s'éloignant peu à peu du centre.
    for (const [x, z] of [[offset, 0], [0, offset], [offset, offset], [offset, -offset]]) {
      if (riverDistance(rivers, x, z) > RIVER_HALF_WIDTH + 4) return { x, z };
    }
  }
}

/** Tous les joueurs qui partagent la graine voient le même monde. */
export function createWorld(seed: number): World {
  const rivers = generateRivers(seed);
  const spawn = findSpawn(rivers);
  const { rocks, mountains } = generateRocks(seed, rivers, spawn);
  // Pas d'arbres sur le cœur d'une montagne.
  const trees = generateTrees(seed, rivers, spawn, (x, z) => onMountain(mountains, x, z, 0.7));
  return { seed, rivers, spawn, trees, rocks, mountains, terrain: createTerrain(seed, rivers, mountains) };
}
