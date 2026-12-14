import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '../game/terrain';
import type { Tree } from '../game/trees';
import { logsOf } from '../game/wood';
import { facet, flatMaterial } from './lowpoly';

const LOG_LENGTH = 1.3;
const LOG_DIAMETER = 0.36;

export interface LogLayer {
  /** Souches et bûches des arbres abattus. */
  show(felled: readonly { tree: Tree; index: number; logs: boolean; stump: boolean }[]): void;
}

export function createLogLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): LogLayer {
  const piece = (name: string, height: number, top: number, bottom: number, color: string): Mesh => {
    const mesh = CreateCylinder(name, { height, diameterTop: top, diameterBottom: bottom, tessellation: 7 }, scene);
    facet(mesh, flatMaterial(scene, name, color));
    mesh.isPickable = false;
    mesh.isVisible = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.receiveShadows = true;
    shadows.addShadowCaster(mesh);
    return mesh;
  };
  const bark = piece('logBark', LOG_LENGTH, LOG_DIAMETER, LOG_DIAMETER, '#7a5232');
  // Bois clair des coupes : aux deux bouts des bûches et sur les souches.
  const cut = piece('cutWood', 0.04, 1, 1, '#d9b078');
  const stump = piece('stump', 0.4, 0.46, 0.6, '#6b4a2b');

  const apply = (mesh: Mesh, matrices: number[]) => {
    mesh.isVisible = matrices.length > 0;
    mesh.thinInstanceSetBuffer('matrix', matrices.length > 0 ? new Float32Array(matrices) : null, 16, true);
  };

  return {
    show(felled) {
      const barks: number[] = [];
      const cuts: number[] = [];
      const stumps: number[] = [];
      const add = (list: number[], size: Vector3, rotation: Quaternion, position: Vector3) =>
        Matrix.Compose(size, rotation, position).toArray(list, list.length);
      const upright = Quaternion.Identity();

      for (const { tree, index, logs, stump: rooted } of felled) {
        const ground = terrain.heightAt(tree.x, tree.z);
        if (rooted) {
          add(stumps, Vector3.One().scale(tree.scale), upright, new Vector3(tree.x, ground + 0.12, tree.z));
          const top = 0.12 + 0.2 * tree.scale;
          add(cuts, new Vector3(0.44 * tree.scale, 1, 0.44 * tree.scale), upright, new Vector3(tree.x, ground + top, tree.z));
        }

        for (const log of logs ? logsOf(tree, index) : []) {
          // Couchée : l'axe du cylindre passe à l'horizontale, selon l'angle du tas.
          const lying = Quaternion.RotationYawPitchRoll(log.angle + Math.PI / 2, Math.PI / 2, 0);
          const axis = new Vector3(Math.sin(log.angle + Math.PI / 2), 0, Math.cos(log.angle + Math.PI / 2));
          const center = new Vector3(log.x, terrain.heightAt(log.x, log.z) + LOG_DIAMETER * (0.45 + log.layer * 0.8), log.z);
          add(barks, Vector3.One(), lying, center);
          for (const end of [-1, 1]) {
            const face = center.add(axis.scale((end * LOG_LENGTH) / 2));
            add(cuts, new Vector3(LOG_DIAMETER * 0.85, 1, LOG_DIAMETER * 0.85), lying, face);
          }
        }
      }
      apply(bark, barks);
      apply(cut, cuts);
      apply(stump, stumps);
    },
  };
}
