import { describe, expect, it } from 'vitest';
import { relativeToCamera } from './camera';

const forward = { x: 0, z: 1 };
const right = { x: 1, z: 0 };
const close = (actual: { x: number; z: number }, x: number, z: number) => {
  expect(actual.x).toBeCloseTo(x);
  expect(actual.z).toBeCloseTo(z);
};

describe('déplacements relatifs à la caméra', () => {
  it('ne change rien dans la vue de départ', () => {
    close(relativeToCamera(forward, -Math.PI / 2), 0, 1);
    close(relativeToCamera(right, -Math.PI / 2), 1, 0);
  });

  it('suit la caméra quand elle tourne', () => {
    // Vue tournée d'un quart de tour à droite : le haut de l'écran est vers +x.
    close(relativeToCamera(forward, -Math.PI), 1, 0);
    close(relativeToCamera(right, -Math.PI), 0, -1);
  });
});
