import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { STORAGE_DEPTH, STORAGE_WIDTH } from '../game/storage';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { facet, flatMaterial } from './lowpoly';

/** Au-delà, le tas ne grossit plus à l'écran. */
const SHOWN_LOGS = 36;

/** Étirement en hauteur, à la taille des habitants. */
const HEIGHT = 1.35;

export interface StorageView {
  id: number;
  points: RoadPoint[];
  stock: number;
}

export interface StorageLayer {
  show(storages: readonly StorageView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
}

export function createStorageLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): StorageLayer {
  const wood = flatMaterial(scene, 'storageWood', '#8a5d36');
  const darkWood = flatMaterial(scene, 'storageDarkWood', '#5e3d25');
  const roof = flatMaterial(scene, 'storageRoof', '#9c4a33');
  const shingle = flatMaterial(scene, 'storageShingle', '#7f3a29');
  const floor = flatMaterial(scene, 'storageFloor', '#b39366');
  const plank = flatMaterial(scene, 'storagePlank', '#a6855a');
  const stone = flatMaterial(scene, 'storageStone', '#9a968c');
  const bark = flatMaterial(scene, 'storedBark', '#7a5232');
  const cut = flatMaterial(scene, 'storedCut', '#d9b078');
  // Sous le toit, les coupes resteraient dans l'ombre : un peu de lumière propre.
  cut.emissiveColor = new Color3(0.28, 0.2, 0.11);
  const free = flatMaterial(scene, 'storageFree', '#e9d9a8');
  free.alpha = 0.5;
  const taken = flatMaterial(scene, 'storageTaken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  /** Construit un entrepôt ; `stock` bûches sont empilées dessous. */
  const build = (points: RoadPoint[], stock: number, ghost?: StandardMaterial) => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('storage', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade regarde vers le second point.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    root.scaling.y = HEIGHT;
    const attach = (mesh: Mesh, material: StandardMaterial, px: number, py: number, pz: number) => {
      facet(mesh, ghost ?? material);
      mesh.parent = root;
      mesh.position.set(px, py, pz);
      mesh.isPickable = false;
      if (!ghost) {
        mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh);
      }
      return mesh;
    };
    const box = (width: number, height: number, depth: number) => CreateBox('part', { width, height, depth }, scene);
    const cylinder = (height: number, diameter: number) =>
      CreateCylinder('part', { height, diameter, tessellation: 7 }, scene);
    const [w, d] = [STORAGE_WIDTH / 2, STORAGE_DEPTH / 2];
    const [postX, postZ] = [w - 0.15, d - 0.15];

    // Plancher : des planches de deux teintes, sur des dés de pierre aux angles.
    const boards = 8;
    for (let i = 0; i < boards; i++) {
      const step = STORAGE_WIDTH / boards;
      attach(box(step - 0.03, 0.16, STORAGE_DEPTH), i % 2 ? plank : floor, -w + step * (i + 0.5), 0.05, 0);
    }

    // Charpente : quatre poteaux, les sablières et des jambes de force.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        attach(box(0.42, 0.26, 0.42), stone, sx * postX, 0.1, sz * postZ);
        attach(box(0.24, 1.95, 0.24), darkWood, sx * postX, 1.1, sz * postZ);
        attach(box(0.55, 0.11, 0.11), darkWood, sx * (postX - 0.22), 1.82, sz * postZ).rotation.z = (-sx * Math.PI) / 4;
      }
      attach(box(0.2, 0.18, STORAGE_DEPTH), darkWood, sx * postX, 2.08, 0);
      attach(box(STORAGE_WIDTH, 0.18, 0.2), darkWood, 0, 2.08, sx * postZ);
    }

    // Fond en rondins, et deux lisses basses sur les côtés pour voir le tas.
    for (let i = 0; i < 6; i++) {
      attach(cylinder(STORAGE_WIDTH - 0.1, 0.27), i % 2 ? wood : darkWood, 0, 0.29 + i * 0.26, -postZ).rotation.z = Math.PI / 2;
    }
    for (const sx of [-1, 1]) {
      for (const y of [0.45, 0.95]) {
        attach(cylinder(STORAGE_DEPTH - 0.3, 0.16), wood, sx * postX, y, 0).rotation.x = Math.PI / 2;
      }
    }

    // Toit à deux pans, avec ses rangs de bardeaux et sa faîtière.
    const [ridge, eave, reach] = [2.95, 2.1, d + 0.3];
    const pitch = Math.atan2(ridge - eave, reach);
    const slope = Math.hypot(ridge - eave, reach);
    for (const side of [-1, 1]) {
      attach(box(STORAGE_WIDTH + 0.4, 0.12, slope), roof, 0, (ridge + eave) / 2, (side * reach) / 2).rotation.x = side * pitch;
      for (const t of [0.34, 0.66, 0.97]) {
        attach(box(STORAGE_WIDTH + 0.46, 0.07, 0.16), shingle, 0, ridge - (ridge - eave) * t + 0.08, side * reach * t).rotation.x =
          side * pitch;
      }
      // Pignons : des planches de plus en plus courtes sous la pente.
      [2.6, 1.7, 0.75].forEach((depth, i) => attach(box(0.1, 0.23, depth), i % 2 ? plank : floor, side * postX, 2.28 + i * 0.23, 0));
    }
    attach(box(STORAGE_WIDTH + 0.55, 0.16, 0.22), darkWood, 0, ridge + 0.06, 0);

    // Enseigne en façade : trois bûches vues en bout.
    const front = postZ + 0.13;
    attach(box(1.05, 0.46, 0.07), floor, 0, 1.56, front);
    for (const [px, py] of [[-0.14, 1.48], [0.14, 1.48], [0, 1.67]]) {
      attach(cylinder(0.05, 0.27), bark, px, py, front + 0.05).rotation.x = Math.PI / 2;
      attach(cylinder(0.05, 0.19), cut, px, py, front + 0.08).rotation.x = Math.PI / 2;
    }

    // Bûches couchées, coupe claire vers la façade, en rangées superposées.
    for (let i = 0; i < Math.min(stock, SHOWN_LOGS); i++) {
      const column = i % 9;
      const row = Math.floor(i / 9);
      const px = -w + 0.55 + column * 0.36 + (row % 2) * 0.1;
      const py = 0.3 + row * 0.31;
      const log = CreateCylinder('log', { height: 2, diameter: 0.32, tessellation: 7 }, scene);
      log.rotation.x = Math.PI / 2;
      attach(log, bark, px, py, 0);
      const end = CreateCylinder('logEnd', { height: 0.04, diameter: 0.27, tessellation: 7 }, scene);
      end.rotation.x = Math.PI / 2;
      attach(end, cut, px, py, 1.01);
    }
    return root;
  };

  let built: TransformNode[] = [];
  let ghost: TransformNode | undefined;
  const remove = (node: TransformNode) => {
    for (const mesh of node.getChildMeshes()) shadows.removeShadowCaster(mesh);
    node.dispose();
  };

  return {
    show(storages) {
      built.forEach(remove);
      built = storages.map(({ points, stock }) => build(points, stock));
    },
    preview(points, blocked) {
      if (ghost) remove(ghost);
      ghost = points ? build(points, 0, blocked ? taken : free) : undefined;
    },
  };
}
