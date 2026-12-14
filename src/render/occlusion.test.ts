import { describe, expect, it } from 'vitest';
import { hides } from './occlusion';

const camera = { x: 0, y: 10, z: -10 };
const target = { x: 0, y: 1, z: 0 };
const tree = { x: 0, z: -2, radius: 1.5, top: 7 };

describe('hides', () => {
  it('détecte un arbre entre la caméra et le personnage', () => {
    expect(hides(tree, camera, target)).toBe(true);
  });

  it('ignore un arbre derrière, à côté, ou trop bas', () => {
    expect(hides({ ...tree, z: 3 }, camera, target)).toBe(false);
    expect(hides({ ...tree, x: 4 }, camera, target)).toBe(false);
    expect(hides({ ...tree, top: 1.5 }, camera, target)).toBe(false);
  });
});
