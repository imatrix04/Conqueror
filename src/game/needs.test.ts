import { describe, expect, it } from 'vitest';
import { newNeeds, serveMeal, STARVE_AFTER, villageSatisfaction } from './needs';

describe('faim et satisfaction', () => {
  it('nourrit depuis la réserve la mieux fournie, et la variété fait plaisir', () => {
    const food = { wheat: 3, potato: 5 };
    const fed = serveMeal(newNeeds(), food);
    expect(food).toEqual({ wheat: 3, potato: 4 });
    expect(fed.satisfaction).toBe(80);
    expect(serveMeal(newNeeds(), { wheat: 1, potato: 0 }).satisfaction).toBe(75);
  });

  it('fait mourir après trop de repas manqués, pas avant', () => {
    let needs = newNeeds();
    for (let i = 1; i < STARVE_AFTER; i++) needs = serveMeal(needs, { wheat: 0, potato: 0 });
    expect(needs.dead).toBe(false);
    expect(serveMeal(needs, { wheat: 1, potato: 0 }).missed).toBe(0);
    expect(serveMeal(needs, { wheat: 0, potato: 0 }).dead).toBe(true);
  });

  it('fait la moyenne des vivants seulement', () => {
    expect(villageSatisfaction([])).toBeNull();
    expect(villageSatisfaction([{ satisfaction: 40, missed: 1, dead: false }, newNeeds(), { satisfaction: 0, missed: 5, dead: true }])).toBe(55);
  });
});
