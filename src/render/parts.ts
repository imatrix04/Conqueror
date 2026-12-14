// Assembler un décor à partir de petites pièces, puis fondre celles de même
// matière : des centaines de morceaux ne coûtent qu'une poignée d'affichages.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { facet } from './lowpoly';

export interface Parts {
  box(width: number, height: number, depth: number): Mesh;
  cylinder(height: number, top: number, bottom: number, sides: number): Mesh;
  ball(radius: number): Mesh;
  /** Place la pièce ; on peut encore la tourner ensuite. */
  add(mesh: Mesh, material: StandardMaterial, x: number, y: number, z: number): Mesh;
  /** Fond les pièces. `ghost` : aperçu d'une seule teinte, sans ombres. */
  merge(shadows: ShadowGenerator, parent?: TransformNode, ghost?: StandardMaterial): Mesh[];
}

export function createParts(scene: Scene): Parts {
  const groups = new Map<StandardMaterial, Mesh[]>();
  return {
    box: (width, height, depth) => CreateBox('part', { width, height, depth }, scene),
    cylinder: (height, top, bottom, sides) =>
      CreateCylinder('part', { height, diameterTop: top, diameterBottom: bottom, tessellation: sides }, scene),
    ball: (radius) => CreateIcoSphere('part', { radius, subdivisions: 1, flat: true }, scene),
    add(mesh, material, x, y, z) {
      mesh.position.set(x, y, z);
      const list = groups.get(material);
      if (list) list.push(mesh);
      else groups.set(material, [mesh]);
      return mesh;
    },
    merge(shadows, parent, ghost) {
      return [...groups].map(([material, meshes]) => {
        const mesh = Mesh.MergeMeshes(meshes, true, true)!;
        facet(mesh, ghost ?? material);
        if (parent) mesh.parent = parent;
        mesh.isPickable = false;
        if (!ghost) {
          mesh.receiveShadows = true;
          shadows.addShadowCaster(mesh);
        }
        return mesh;
      });
    },
  };
}
