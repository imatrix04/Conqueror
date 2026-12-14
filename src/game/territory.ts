// Les villages : chaque joueur a son hôtel de ville, qui délimite son terrain.
// En coop, deux joueurs construisent sur le terrain l'un de l'autre et partagent
// leurs entrepôts. Le serveur applique les mêmes règles : electron/server.cjs.
import type { Construction, Kind } from './constructions';
import type { RoadPoint } from './roads';

/** Rayon du terrain autour d'un hôtel de ville. */
export const TERRITORY_RADIUS = 35;

/** Qui construit : soi, et l'éventuel partenaire de coop. */
export interface Builder {
  me: number;
  partner?: number;
}

export function isAlly({ me, partner }: Builder, owner: number | undefined): boolean {
  return owner !== undefined && (owner === me || owner === partner);
}

export function townHallOf(constructions: readonly Construction[], owner: number): Construction | undefined {
  return constructions.find((c) => c.kind === 'townhall' && c.owner === owner);
}

/** Les hôtels de ville sur le terrain desquels on a le droit de construire. */
export function alliedHalls(constructions: readonly Construction[], builder: Builder): Construction[] {
  return constructions.filter((c) => c.kind === 'townhall' && isAlly(builder, c.owner));
}

const distance = ([ax, az]: RoadPoint, [bx, bz]: RoadPoint) => Math.hypot(ax - bx, az - bz);

/**
 * Ce qui interdit de construire ici au regard des villages, ou `null`.
 * `points` : tous les points qui doivent tenir dans le terrain ; pour un hôtel
 * de ville, les coins de son emprise.
 */
export function territoryProblem(
  kind: Kind,
  points: readonly RoadPoint[],
  constructions: readonly Construction[],
  builder: Builder,
): string | null {
  if (kind === 'townhall') {
    if (townHallOf(constructions, builder.me)) return 'tu as déjà un hôtel de ville';
    const center: RoadPoint = [
      points.reduce((sum, p) => sum + p[0], 0) / points.length,
      points.reduce((sum, p) => sum + p[1], 0) / points.length,
    ];
    // Deux villages sans lien ne se chevauchent pas.
    const tooClose = constructions.some(
      (c) => c.kind === 'townhall' && !isAlly(builder, c.owner) && distance(center, c.points[0]) < TERRITORY_RADIUS * 2,
    );
    return tooClose ? 'trop près du village d’un autre joueur' : null;
  }
  const halls = alliedHalls(constructions, builder);
  if (halls.length === 0) return 'construis d’abord ton hôtel de ville';
  const inside = points.every((p) => halls.some((hall) => distance(p, hall.points[0]) <= TERRITORY_RADIUS));
  return inside ? null : 'hors du terrain de ton village';
}
