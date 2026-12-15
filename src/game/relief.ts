// Le terrassement : monter, creuser ou aplanir le sol, dans le terrain de son village.
// Chaque coup de pelle est une construction (un point au sol), rejouée dans l'ordre
// sur le relief naturel : tous les joueurs obtiennent donc le même sol.
import { MAP_SIZE } from './core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import type { RoadPoint } from './roads';
import type { Terrain } from './terrain';

export type ReliefKind = 'raise' | 'lower' | 'level';

export const RELIEF_KINDS: readonly ReliefKind[] = ['raise', 'lower', 'level'];

export const isRelief = (kind: string): kind is ReliefKind => (RELIEF_KINDS as readonly string[]).includes(kind);

/** Rayon d'un coup de pelle. */
export const RELIEF_RADIUS = 4;
/** Hauteur gagnée ou perdue au centre par un coup de pelle. */
export const RELIEF_STEP = 0.4;
/** Écart maximal avec le relief naturel : pas de tour ni de gouffre. */
export const RELIEF_LIMIT = 5;

export interface Stamp {
  id: number;
  kind: ReliefKind;
  points: RoadPoint[];
}

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * Une construction décrit toujours deux points : ici, le centre du coup de pelle,
 * puis un point d'une unité plus loin, sans effet.
 */
export function reliefPoints([x, z]: RoadPoint): RoadPoint[] {
  const round = (value: number) => Math.round(value * 100) / 100;
  return [[round(x), round(z)], [round(x), round(z - 1)]];
}

/** Ce qui empêche de remuer la terre ici, ou `null`. */
export function reliefObstacle([x, z]: RoadPoint, rivers: readonly River[]): string | null {
  const limit = MAP_SIZE / 2 - RELIEF_RADIUS;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return 'trop près du bord de la carte';
  if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1.5) return 'trop près de l’eau';
  return null;
}

/**
 * Rejoue les coups de pelle sur le terrain, qui doit être dans son état naturel
 * (`natural` : hauteur d'origine de chaque sommet de `terrain.movable`).
 */
export function applyRelief(terrain: Terrain, stamps: readonly Stamp[], rivers: readonly River[], natural: readonly number[]): void {
  const ordered = [...stamps].sort((a, b) => a.id - b.id);
  for (const { kind, points } of ordered) {
    const [cx, cz] = points[0];
    const target = terrain.heightAt(cx, cz);
    terrain.movable.forEach((vertex, i) => {
      const [x, , z] = vertex;
      if (Math.abs(x - cx) > RELIEF_RADIUS || Math.abs(z - cz) > RELIEF_RADIUS) return;
      const distance = Math.hypot(x - cx, z - cz);
      if (distance >= RELIEF_RADIUS || riverDistance(rivers, x, z) <= RIVER_HALF_WIDTH + 1) return;
      // Plein effet au centre, puis de plus en plus doux jusqu'au bord.
      const weight = 1 - smoothstep(0.3, 1, distance / RELIEF_RADIUS);
      const wanted =
        kind === 'raise' ? vertex[1] + RELIEF_STEP * weight : kind === 'lower' ? vertex[1] - RELIEF_STEP * weight : vertex[1] + (target - vertex[1]) * weight;
      vertex[1] = Math.max(natural[i] - RELIEF_LIMIT, Math.min(natural[i] + RELIEF_LIMIT, wanted));
    });
  }
}
