// La faim et la satisfaction des habitants. Le serveur refait le même calcul :
// voir electron/server.cjs.
import type { Crop, Food } from './farming';

/** Temps entre deux repas, en secondes (trois par journée de jeu). */
export const MEAL_SECONDS = 200;
/** Repas manqués d'affilée au bout desquels un habitant meurt. */
export const STARVE_AFTER = 5;
export const START_SATISFACTION = 70;

export interface Needs {
  /** De 0 à 100. */
  satisfaction: number;
  /** Repas manqués d'affilée. */
  missed: number;
  dead: boolean;
}

export const newNeeds = (): Needs => ({ satisfaction: START_SATISFACTION, missed: 0, dead: false });

const clamp = (value: number) => Math.max(0, Math.min(100, value));

/** Un repas, pris dans les réserves `food` (diminuées d'autant). */
export function serveMeal(needs: Needs, food: Food): Needs {
  if (needs.dead) return needs;
  // On puise dans la réserve la mieux fournie.
  const crop: Crop = food.potato > food.wheat ? 'potato' : 'wheat';
  if (food[crop] <= 0) {
    const missed = needs.missed + 1;
    return { satisfaction: clamp(needs.satisfaction - 20), missed, dead: missed >= STARVE_AFTER };
  }
  // Avoir le choix entre blé et patates fait plaisir.
  const variety = food.wheat > 0 && food.potato > 0;
  food[crop] -= 1;
  return { satisfaction: clamp(needs.satisfaction + (variety ? 10 : 5)), missed: 0, dead: false };
}

/** Satisfaction moyenne des vivants, ou `null` s'il n'y a personne. */
export function villageSatisfaction(needs: readonly Needs[]): number | null {
  const alive = needs.filter((n) => !n.dead);
  if (alive.length === 0) return null;
  return Math.round(alive.reduce((sum, n) => sum + n.satisfaction, 0) / alive.length);
}
