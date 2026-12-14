import { describe, expect, it } from 'vitest';
import type { Construction } from './constructions';
import { footprint, storagePoints } from './storage';
import { TERRITORY_RADIUS, territoryProblem } from './territory';

const hall: Construction = { id: 1, kind: 'townhall', owner: 1, points: storagePoints([0, 0], 0) };
const alone = { me: 1 };
const stranger = { me: 2 };
const partner = { me: 2, partner: 1 };
const far = TERRITORY_RADIUS * 2 + 1;

describe('villages', () => {
  it('donne un hôtel de ville à chaque joueur, loin des autres', () => {
    expect(territoryProblem('townhall', [[0, 0]], [], alone)).toBeNull();
    expect(territoryProblem('townhall', [[far, 0]], [hall], alone)).toBe('tu as déjà un hôtel de ville');
    expect(territoryProblem('townhall', [[20, 0]], [hall], stranger)).toBe('trop près du village d’un autre joueur');
    expect(territoryProblem('townhall', [[far, 0]], [hall], stranger)).toBeNull();
    // En coop, les villages peuvent se toucher.
    expect(territoryProblem('townhall', [[20, 0]], [hall], partner)).toBeNull();
  });

  it('réserve le terrain à son propriétaire et à son partenaire', () => {
    expect(territoryProblem('road', [[5, 0]], [hall], alone)).toBeNull();
    expect(territoryProblem('road', [[5, 0]], [hall], stranger)).toBe('construis d’abord ton hôtel de ville');
    expect(territoryProblem('road', [[5, 0]], [hall], partner)).toBeNull();
    expect(territoryProblem('road', [[TERRITORY_RADIUS + 1, 0]], [hall], alone)).toBe('hors du terrain de ton village');
  });

  it('donne à l’hôtel de ville une emprise plus grande qu’à l’entrepôt', () => {
    expect(footprint(hall.points, 'townhall')).toMatchObject({ hx: 3, hz: 2.5 });
    expect(footprint(hall.points)).toMatchObject({ hx: 2, hz: 1.5 });
  });
});
