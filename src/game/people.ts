// L'identité des habitants. Elle se déduit de la carte et de la maison : tous les
// joueurs connaissent les mêmes personnes, sans rien échanger.

import { WORK_JOBS, type WorkJob } from './workforce';

export interface Person {
  first: string;
  last: string;
  age: number;
  female: boolean;
  /** Aptitude de 0 à 1 pour chaque métier. */
  skills: Record<WorkJob, number>;
}

const WOMEN = ['Aliénor', 'Mathilde', 'Béatrice', 'Isabeau', 'Agnès', 'Jeanne', 'Clémence', 'Hersende', 'Ysabel', 'Blanche', 'Adèle', 'Margot'];
const MEN = ['Guillaume', 'Thibault', 'Aymeric', 'Renaud', 'Gauthier', 'Bertrand', 'Enguerrand', 'Hugues', 'Baudouin', 'Perrin', 'Jehan', 'Odon'];
const FAMILIES = ['Dubois', 'Lefèvre', 'Meunier', 'Charpentier', 'Tisserand', 'Fournier', 'Berger', 'Marchand', 'Vigneron', 'Boulanger', 'Deschamps', 'Moreau'];

const noise = (a: number, b: number) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;
const pick = <T>(list: readonly T[], value: number) => list[Math.floor(value * list.length)];

/** À quel point un habitant est doué pour un métier : tous les postes (et le serveur) s'accordent. */
export function skillOf(seed: number, house: number, resident: number, job: WorkJob): number {
  const family = (seed % 977) + house * 13;
  return noise(family * 5 + resident, 20 + WORK_JOBS.indexOf(job));
}

/** Un foyer : des gens qui portent le même nom, hommes ou femmes au hasard. */
export function personOf(seed: number, house: number, resident: number): Person {
  const family = (seed % 977) + house * 13;
  const female = noise(family, resident + 11) < 0.5;
  const names = female ? WOMEN : MEN;
  let first = pick(names, noise(family, resident + 1));
  // Deux personnes du même sexe dans la maison n'ont pas le même prénom.
  if (resident > 0 && personOf(seed, house, 0).first === first) first = names[(names.indexOf(first) + 1) % names.length];
  return {
    first,
    last: pick(FAMILIES, noise(family, 7)),
    age: 18 + Math.floor(noise(family, resident + 3) * 30),
    female,
    skills: Object.fromEntries(WORK_JOBS.map((job) => [job, skillOf(seed, house, resident, job)])) as Record<WorkJob, number>,
  };
}
