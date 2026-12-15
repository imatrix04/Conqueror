// Les rochers à miner : un seul modèle, dessiné pour chacun d'eux. Un rocher rétrécit
// à mesure qu'on en tire de la pierre, et disparaît quand il est vide.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { ROCK_RADIUS, type Rock } from '../game/rocks';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';

export interface RockLayer {
  /** Redessine les rochers ; `left(i)` : pierre restant dans le rocher numéro i. */
  show(left: (index: number) => number): void;
}

/** Tirage fixe entre 0 et 1, propre à chaque rocher. */
const chance = (a: number, b: number) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

const PLAIN_SHADES = ['#9c9a92', '#8f8d86', '#a7a398'].map((h) => Color3.FromHexString(h));
const MOUNTAIN_SHADES = ['#7d7f86', '#6f7279', '#8a8c92'].map((h) => Color3.FromHexString(h));

export function createRockLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator, rocks: readonly Rock[]): RockLayer {
  // Un bloc principal et deux éclats collés contre lui.
  const mesh = Mesh.MergeMeshes(
    [
      [ROCK_RADIUS, 0, 0.36, 0],
      [ROCK_RADIUS * 0.68, 0.46, 0.2, 0.12],
      [ROCK_RADIUS * 0.55, -0.36, 0.17, -0.3],
    ].map(([radius, x, y, z]) => {
      const blob = CreateIcoSphere('blob', { radius, subdivisions: 1, flat: true }, scene);
      blob.position.set(x, y, z);
      return blob;
    }),
    true,
  )!;
  mesh.name = 'ore-rock';
  const material = flatMaterial(scene, 'ore-rock', '#ffffff');
  material.backFaceCulling = false;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  mesh.alwaysSelectAsActiveMesh = true;
  shadows.addShadowCaster(mesh);

  const colors = new Float32Array(rocks.length * 4);
  rocks.forEach((rock, i) => {
    const shades = rock.mountain ? MOUNTAIN_SHADES : PLAIN_SHADES;
    const shade = shades[Math.floor(chance(i, 3) * shades.length)];
    colors.set([shade.r, shade.g, shade.b, 1], i * 4);
  });
  mesh.thinInstanceSetBuffer('color', colors, 4, true);

  return {
    show(left) {
      const matrices = new Float32Array(rocks.length * 16);
      rocks.forEach((rock, i) => {
        const remaining = left(i);
        // Une matrice nulle rend le rocher invisible.
        if (remaining <= 0) return;
        const size = rock.scale * (0.55 + 0.45 * Math.min(1, remaining / rock.stone));
        const stretch = new Vector3(size * (0.9 + chance(i, 1) * 0.4), size * (rock.mountain ? 1.15 : 0.85), size * (0.9 + chance(i, 2) * 0.4));
        const turn = Quaternion.RotationAxis(Vector3.Up(), chance(i, 5) * Math.PI * 2);
        Matrix.Compose(stretch, turn, new Vector3(rock.x, terrain.heightAt(rock.x, rock.z) - 0.08 * size, rock.z)).copyToArray(matrices, i * 16);
      });
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
    },
  };
}
