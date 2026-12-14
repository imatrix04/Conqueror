// Un toit de chaume à deux pans, faîtage le long de la largeur.
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Parts } from './parts';

interface Thatch {
  width: number;
  /** Hauteur du faîte et du bord du toit, et avancée de chaque pan. */
  ridge: number;
  eave: number;
  reach: number;
  /** Rangs de paille, et bottes par rang. */
  layers: number;
  bundles: number;
  /** Trois teintes de paille. */
  straw: readonly StandardMaterial[];
  crest: StandardMaterial;
  timber: StandardMaterial;
}

/** Tirage fixe entre 0 et 1 : le même toit à chaque fois, sans motif qui se répète. */
const chance = (a: number, b: number) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

export function thatchRoof(parts: Parts, roof: Thatch): void {
  const { width, ridge, eave, reach, layers, bundles, straw, crest, timber } = roof;
  const { box, cylinder, add } = parts;
  const pitch = Math.atan2(ridge - eave, reach);
  const slope = Math.hypot(ridge - eave, reach);
  const step = width / bundles;
  const tufts = Math.round(width * 5);
  for (const side of [-1, 1]) {
    for (let i = 0; i < layers; i++) {
      const t = (i + 0.5) / layers;
      // Un rang de bottes serrées, chacune un peu de travers et d'une teinte à elle.
      for (let k = 0; k < bundles; k++) {
        const jitter = Math.floor(chance(k + side * 3, i) * 6);
        const bundle = add(
          box(step + 0.05, 0.2 + (jitter % 3) * 0.04, slope / layers + 0.12 + jitter * 0.025),
          straw[jitter < 3 ? 0 : jitter < 5 ? 1 : 2],
          -width / 2 + step * (k + 0.5),
          eave + (ridge - eave) * t + 0.04 + (jitter % 3) * 0.015,
          side * reach * (1 - t),
        );
        bundle.rotation.x = side * (pitch - 0.07);
        bundle.rotation.y = (jitter - 2.5) * 0.018;
      }
      // Au bas du rang, des brins inégaux qui débordent : la paille n'a pas de bord net.
      const low = i / layers;
      for (let k = 0; k < tufts; k++) {
        const jitter = (k * 7 + i * 3) % 5;
        const length = 0.22 + jitter * 0.06;
        const tuft = add(
          cylinder(length, 0.17, 0.02, 4),
          straw[(k * 3 + i) % 4 === 0 ? 0 : 1],
          -width / 2 + 0.12 + (k * (width - 0.24)) / (tufts - 1),
          eave + (ridge - eave) * low + 0.14 - length * 0.35,
          side * (reach * (1 - low) + 0.09 + jitter * 0.012),
        );
        tuft.rotation.x = -side * (Math.PI / 2 - pitch);
        tuft.rotation.z = (jitter - 2) * 0.09;
      }
    }
  }
  add(cylinder(width + 0.1, 0.46, 0.46, 7), crest, 0, ridge + 0.04, 0).rotation.z = Math.PI / 2;
  // Liens de bois croisés qui retiennent le faîte.
  const ties = Math.round(width / 0.8);
  for (let i = 0; i < ties; i++) {
    for (const side of [-1, 1]) {
      const x = -width / 2 + 0.5 + (i * (width - 1)) / (ties - 1);
      add(box(0.09, 0.85, 0.09), timber, x, ridge + 0.12, side * 0.06).rotation.x = side * 0.75;
    }
  }
}
