// La maison : sa taille, ses habitants, et leurs allées et venues devant la porte.
import type { RoadPoint } from './roads';

export const HOUSE_WIDTH = 5;
export const HOUSE_DEPTH = 4;
/** Adultes logés par maison. Évoluera (agrandissements, familles). */
export const HOUSE_RESIDENTS = 2;
/** Attente moyenne avant qu'un nouvel habitant s'installe. Voir aussi electron/server.cjs. */
export const ARRIVAL_SECONDS = 90;

/** Vitesse de promenade, et durée d'une pause entre deux trajets. */
const STROLL_SPEED = 0.8;
const PAUSE = 3;

export interface ResidentPose {
  x: number;
  z: number;
  heading: number;
  walking: boolean;
}

/** Valeur entre 0 et 1, toujours la même pour les mêmes nombres. */
const noise = (a: number, b: number) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

/**
 * Où se trouve un habitant à l'instant `time`. Il flâne d'un point à l'autre
 * devant sa façade ; le calcul ne dépend que de la maison et de l'heure.
 * `points` : centre de la maison, puis un point à une unité devant la porte.
 */
export function residentPose(points: readonly RoadPoint[], house: number, resident: number, time: number): ResidentPose {
  const [[x, z], [px, pz]] = points;
  const length = Math.hypot(px - x, pz - z) || 1;
  const [fx, fz] = [(px - x) / length, (pz - z) / length];
  const seed = house * 31 + resident * 7;
  // Chacun reste de son côté de la porte, pour ne pas marcher l'un sur l'autre.
  const side = resident % 2 === 0 ? -1 : 1;
  const waypoint = (step: number): RoadPoint => {
    const across = side * (0.4 + noise(seed, step) * 1.8);
    const out = HOUSE_DEPTH / 2 + 0.8 + noise(step, seed) * 1.2;
    return [x + fz * across + fx * out, z - fx * across + fz * out];
  };

  const period = 6;
  const local = time + noise(seed, 1) * period;
  const step = Math.floor(local / period);
  const [ax, az] = waypoint(step);
  const [bx, bz] = waypoint(step + 1);
  const distance = Math.hypot(bx - ax, bz - az);
  const travel = Math.min(distance / STROLL_SPEED, period - PAUSE);
  const t = travel > 0 ? Math.min(1, (local - step * period) / travel) : 1;
  return {
    x: ax + (bx - ax) * t,
    z: az + (bz - az) * t,
    heading: Math.atan2(bx - ax, bz - az),
    walking: t < 1,
  };
}
