import { pushOutOfFences } from './constructions';
import { MAP_SIZE } from './core';
import { currentAt } from './rivers';
import { TREE_RADIUS } from './trees';
import type { Road } from './roads';
import { pushOutOfStorages, type Building } from './storage';
import type { World } from './world';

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
  {
    trees,
    rivers,
    fences = [],
    storages = [],
  }: Pick<World, 'trees' | 'rivers'> & { fences?: readonly Road[]; storages?: readonly Building[] },
): PlayerState {
  const length = Math.hypot(input.x, input.z);
  const current = currentAt(rivers, player.x, player.z);
  const wading = current !== undefined;
  if (length === 0 && !wading) return player;

  const speed = PLAYER_SPEED * (wading ? WADING_FACTOR : 1);
  const step = length === 0 ? 0 : (speed * dt) / length;
  let x = player.x + input.x * step;
  let z = player.z + input.z * step;

  // Le courant entraîne vers l'aval.
  if (current) {
    x += current[0] * dt;
    z += current[1] * dt;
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

  [x, z] = pushOutOfFences(fences, x, z, PLAYER_RADIUS);
  [x, z] = pushOutOfStorages(storages, x, z, PLAYER_RADIUS);

  const limit = MAP_SIZE / 2 - PLAYER_RADIUS;
  return {
    x: Math.max(-limit, Math.min(limit, x)),
    z: Math.max(-limit, Math.min(limit, z)),
    heading: length === 0 ? player.heading : Math.atan2(input.x, input.z),
  };
}
