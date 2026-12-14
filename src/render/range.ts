import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { BUILD_RANGE } from '../game/constructions';
import type { Terrain } from '../game/terrain';
import { applyTriangles, flatMaterial } from './lowpoly';

const SEGMENTS = 96;

export interface RangeCircle {
  /** Trace le cercle autour du joueur, ou le cache. */
  show(center: { x: number; z: number } | null): void;
}

/** Cercle posé sur le sol : la zone où l'on peut construire. */
export function createRangeCircle(
  scene: Scene,
  terrain: Terrain,
  size = BUILD_RANGE,
  color = new Color3(1, 0.93, 0.7),
): RangeCircle {
  const material = flatMaterial(scene, `range${size}`, '#000000');
  material.emissiveColor = color;
  material.disableLighting = true;
  material.backFaceCulling = false;
  material.alpha = 0.7;
  material.zOffset = -6;

  let mesh: Mesh | undefined;
  let drawn: { x: number; z: number } | null = null;

  return {
    show(center) {
      // Inutile de redessiner tant que le joueur n'a presque pas bougé.
      if (center && drawn && Math.hypot(center.x - drawn.x, center.z - drawn.z) < 0.25) return;
      mesh?.dispose();
      mesh = undefined;
      drawn = center && { x: center.x, z: center.z };
      if (!center) return;

      const positions: number[] = [];
      const point = (k: number, radius: number) => {
        const angle = (k / SEGMENTS) * Math.PI * 2;
        const x = center.x + Math.cos(angle) * radius;
        const z = center.z + Math.sin(angle) * radius;
        return [x, terrain.heightAt(x, z) + 0.12, z];
      };
      // Un segment sur deux : cercle en pointillés.
      for (let k = 0; k < SEGMENTS; k += 2) {
        const [a, b] = [point(k, size - 0.12), point(k, size + 0.12)];
        const [c, d] = [point(k + 1, size + 0.12), point(k + 1, size - 0.12)];
        positions.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
      mesh = new Mesh('rangeCircle', scene);
      applyTriangles(mesh, positions);
      mesh.material = material;
      mesh.isPickable = false;
    },
  };
}
