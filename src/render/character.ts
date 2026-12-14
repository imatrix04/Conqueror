import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { PlayerState } from '../game/movement';
import { facet, flatMaterial } from './lowpoly';

export interface Character {
  root: TransformNode;
  update(state: PlayerState, groundHeight: number, walking: boolean, dt: number): void;
}

export function createCharacter(scene: Scene, shadows: ShadowGenerator): Character {
  const root = new TransformNode('character', scene);
  const tunic = flatMaterial(scene, 'tunic', '#c8433a');
  const cape = flatMaterial(scene, 'cape', '#8e2b30');
  const skin = flatMaterial(scene, 'skin', '#eab98c');
  const leather = flatMaterial(scene, 'leather', '#6e4a2e');
  const pants = flatMaterial(scene, 'pants', '#3f3a4d');
  const metal = flatMaterial(scene, 'metal', '#b9c2cf');
  const gold = flatMaterial(scene, 'gold', '#e2b447');
  const dark = flatMaterial(scene, 'dark', '#2b2430');

  const attach = (mesh: Mesh, material: StandardMaterial, parent: TransformNode, x: number, y: number, z: number) => {
    facet(mesh, material);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    shadows.addShadowCaster(mesh);
    return mesh;
  };
  const box = (width: number, height: number, depth: number) => CreateBox('box', { width, height, depth }, scene);
  const prism = (height: number, top: number, bottom: number, sides = 6) =>
    CreateCylinder('prism', { height, diameterTop: top, diameterBottom: bottom, tessellation: sides }, scene);
  const gem = (radius: number) => CreateIcoSphere('gem', { radius, subdivisions: 1 }, scene);

  /** Membre qui pivote depuis son point d'attache (hanche ou épaule). */
  const limb = (x: number, y: number) => {
    const pivot = new TransformNode('limb', scene);
    pivot.parent = root;
    pivot.position.set(x, y, 0);
    return pivot;
  };

  // Buste, ceinture et épaulières.
  attach(prism(0.6, 0.62, 0.46), tunic, root, 0, 0.93, 0).scaling.z = 0.75;
  attach(prism(0.12, 0.5, 0.52), leather, root, 0, 0.67, 0).scaling.z = 0.8;
  attach(box(0.12, 0.1, 0.05), gold, root, 0, 0.67, 0.2);
  for (const x of [-0.31, 0.31]) attach(gem(0.14), metal, root, x, 1.17, 0).scaling.y = 0.75;

  // Cape, écartée du dos vers le bas.
  const capeMesh = attach(box(0.48, 0.78, 0.05), cape, root, 0, 0.84, -0.27);
  capeMesh.rotation.x = 0.16;

  // Tête, yeux, nez et casque à pointe dorée.
  attach(gem(0.25), skin, root, 0, 1.46, 0);
  for (const x of [-0.09, 0.09]) attach(box(0.05, 0.07, 0.04), dark, root, x, 1.47, 0.22);
  attach(gem(0.05), skin, root, 0, 1.41, 0.24);
  attach(prism(0.22, 0.3, 0.56, 8), metal, root, 0, 1.69, 0);
  attach(prism(0.06, 0.58, 0.58, 8), gold, root, 0, 1.58, 0);
  attach(prism(0.16, 0, 0.1), gold, root, 0, 1.87, 0);

  const legs = [-0.13, 0.13].map((x) => {
    const hip = limb(x, 0.64);
    attach(box(0.18, 0.4, 0.2), pants, hip, 0, -0.2, 0);
    attach(box(0.22, 0.24, 0.3), leather, hip, 0, -0.52, 0.04);
    return hip;
  });

  const arms = [-1, 1].map((side) => {
    const shoulder = limb(side * 0.36, 1.14);
    shoulder.rotation.z = side * 0.14;
    attach(prism(0.42, 0.17, 0.13), tunic, shoulder, 0, -0.2, 0);
    attach(gem(0.09), skin, shoulder, 0, -0.47, 0);
    return shoulder;
  });

  let stride = 0;
  return {
    root,
    update(state, groundHeight, walking, dt) {
      stride = walking ? stride + dt * 12 : 0;
      const swing = Math.sin(stride);
      // Petit rebond à chaque pas.
      root.position.set(state.x, groundHeight + Math.abs(swing) * 0.06, state.z);
      root.rotation.y = state.heading;
      legs[0].rotation.x = swing * 0.6;
      legs[1].rotation.x = -swing * 0.6;
      arms[0].rotation.x = -swing * 0.5;
      arms[1].rotation.x = swing * 0.5;
      capeMesh.rotation.x = walking ? 0.4 : 0.16;
    },
  };
}
