// L'identité des habitants. Elle se déduit de la carte et de la maison : tous les
// joueurs connaissent les mêmes personnes, sans rien échanger.

export interface Person {
  first: string;
  last: string;
  age: number;
  female: boolean;
}

const WOMEN = ['Aliénor', 'Mathilde', 'Béatrice', 'Isabeau', 'Agnès', 'Jeanne', 'Clémence', 'Hersende', 'Ysabel', 'Blanche', 'Adèle', 'Margot'];
const MEN = ['Guillaume', 'Thibault', 'Aymeric', 'Renaud', 'Gauthier', 'Bertrand', 'Enguerrand', 'Hugues', 'Baudouin', 'Perrin', 'Jehan', 'Odon'];
const FAMILIES = ['Dubois', 'Lefèvre', 'Meunier', 'Charpentier', 'Tisserand', 'Fournier', 'Berger', 'Marchand', 'Vigneron', 'Boulanger', 'Deschamps', 'Moreau'];

const noise = (a: number, b: number) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;
const pick = <T>(list: readonly T[], value: number) => list[Math.floor(value * list.length)];

/** Un foyer : une femme et un homme qui portent le même nom. */
export function personOf(seed: number, house: number, resident: number): Person {
  const family = (seed % 977) + house * 13;
  const female = resident % 2 === 0;
  return {
    first: pick(female ? WOMEN : MEN, noise(family, resident + 1)),
    last: pick(FAMILIES, noise(family, 7)),
    age: 18 + Math.floor(noise(family, resident + 3) * 30),
    female,
  };
}
