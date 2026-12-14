// Les cultures des champs. Le serveur refait les mêmes calculs : voir electron/server.cjs.

export type Crop = 'wheat' | 'potato';

export const CROPS: Record<Crop, { name: string; seconds: number; yield: number }> = {
  wheat: { name: 'Blé', seconds: 90, yield: 4 },
  potato: { name: 'Patates', seconds: 120, yield: 6 },
};

/** Distance au bord du champ à laquelle on peut semer ou récolter. */
export const FARM_REACH = 1.5;

/** 0 semé, 1 germé, 2 en pousse, 3 mûr. */
export type Stage = 0 | 1 | 2 | 3;

export function stageOf(crop: Crop, age: number): Stage {
  const grown = age / CROPS[crop].seconds;
  return grown >= 1 ? 3 : grown >= 0.55 ? 2 : grown >= 0.2 ? 1 : 0;
}

/** Secondes avant la récolte, arrondies vers le haut. */
export function timeLeft(crop: Crop, age: number): number {
  return Math.max(0, Math.ceil(CROPS[crop].seconds - age));
}

export type Food = Record<Crop, number>;
