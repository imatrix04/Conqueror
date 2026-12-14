import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { FENCE_SECTION } from '../game/economy';
import { resample, type Road, type RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { facet, flatMaterial } from './lowpoly';

const POST_HEIGHT = 1.05;
const RAIL_HEIGHTS = [0.45, 0.82];

export interface FenceLayer {
  show(fences: readonly Road[]): void;
  /** Aperçu de la clôture en cours de pose, ou rien. */
  preview(path: readonly RoadPoint[] | null, blocked?: boolean): void;
}

/** Des poteaux et deux lisses : chaque pièce est une copie d'un même pavé étiré. */
function createPieces(scene: Scene, name: string, color: string) {
  const mesh = CreateBox(name, { size: 1 }, scene);
  facet(mesh, flatMaterial(scene, name, color));
  mesh.isPickable = false;
  mesh.isVisible = false;
  // La boîte englobante d'origine ne couvre pas les copies.
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

export function createFenceLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): FenceLayer {
  const built = createPieces(scene, 'fences', '#9a6a3c');
  built.receiveShadows = true;
  shadows.addShadowCaster(built);
  const ghost = createPieces(scene, 'fencePreview', '#e0b47a');
  ghost.visibility = 0.6;
  const ghostMaterial = ghost.material as StandardMaterial;
  const normalColor = ghostMaterial.diffuseColor.clone();

  const fill = (mesh: Mesh, paths: readonly (readonly RoadPoint[])[]) => {
    const matrices: number[] = [];
    const add = (size: Vector3, position: Vector3, rotation = Quaternion.Identity()) => {
      Matrix.Compose(size, rotation, position).toArray(matrices, matrices.length);
    };
    for (const path of paths) {
      const posts = resample(path, FENCE_SECTION).map(([x, z]) => new Vector3(x, terrain.heightAt(x, z), z));
      posts.forEach((post, i) => {
        add(new Vector3(0.18, POST_HEIGHT, 0.18), post.add(new Vector3(0, POST_HEIGHT / 2 - 0.05, 0)));
        const next = posts[i + 1];
        if (!next) return;
        const delta = next.subtract(post);
        const flat = Math.hypot(delta.x, delta.z);
        // La lisse suit la pente d'un poteau à l'autre.
        const rotation = Quaternion.RotationYawPitchRoll(Math.atan2(delta.x, delta.z), -Math.atan2(delta.y, flat), 0);
        for (const height of RAIL_HEIGHTS) {
          const middle = post.add(delta.scale(0.5));
          middle.y += height;
          add(new Vector3(0.08, 0.12, delta.length()), middle, rotation);
        }
      });
    }
    mesh.isVisible = matrices.length > 0;
    mesh.thinInstanceSetBuffer('matrix', matrices.length > 0 ? new Float32Array(matrices) : null, 16, true);
  };

  return {
    show: (fences) => fill(built, fences.map((f) => f.points)),
    preview: (path, blocked) => {
      ghostMaterial.diffuseColor = blocked ? new Color3(0.9, 0.15, 0.1) : normalColor;
      fill(ghost, path && path.length > 1 ? [path] : []);
    },
  };
}
