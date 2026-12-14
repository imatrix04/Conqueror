import { CURRENT_SPEED, isInWater, riverX } from './river';
import { MAP_SIZE, TREE_RADIUS, type Tree } from './world';

export const PLAYER_SPEED = 6;
export const PLAYER_RADIUS = 0.4;
/** Dans l'eau, on avance moins vite. */
export const WADING_FACTOR = 0.55;

export interface PlayerState {
  x: number;
  z: number;
  /** Orientation en radians, 0 = vers +z. */
  heading: number;
}

/** Direction demandée par le joueur, chaque axe entre -1 et 1. */
export interface MoveInput {
  x: number;
  z: number;
}

export function movePlayer(
  player: PlayerState,
  input: MoveInput,
  dt: number,
  trees: readonly Tree[],
): PlayerState {
  const length = Math.hypot(input.x, input.z);
  const wading = isInWater(player.x, player.z);
  if (length === 0 && !wading) return player;

  const speed = PLAYER_SPEED * (wading ? WADING_FACTOR : 1);
  const step = length === 0 ? 0 : (speed * dt) / length;
  let x = player.x + input.x * step;
  let z = player.z + input.z * step;

  // Le courant entraîne vers l'aval (z décroissant) en suivant les méandres.
  if (wading) {
    const downstream = z - CURRENT_SPEED * dt;
    x += riverX(downstream) - riverX(z);
    z = downstream;
  }

  // Repousse le joueur hors des troncs : il glisse autour au lieu de s'arrêter net.
  for (const tree of trees) {
    const minimum = PLAYER_RADIUS + TREE_RADIUS * tree.scale;
    const dx = x - tree.x;
    const dz = z - tree.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0 && distance < minimum) {
      x = tree.x + (dx / distance) * minimum;
      z = tree.z + (dz / distance) * minimum;
    }
  }

  const limit = MAP_SIZE / 2 - PLAYER_RADIUS;
  return {
    x: Math.max(-limit, Math.min(limit, x)),
    z: Math.max(-limit, Math.min(limit, z)),
    heading: length === 0 ? player.heading : Math.atan2(input.x, input.z),
  };
}
