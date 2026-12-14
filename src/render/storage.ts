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
  const roof = flatMaterial(scene, 'storageRoof', '#9c4a33');
  const floor = flatMaterial(scene, 'storageFloor', '#b39366');
  const bark = flatMaterial(scene, 'storedBark', '#7a5232');
  const cut = flatMaterial(scene, 'storedCut', '#d9b078');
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
    const [w, d] = [STORAGE_WIDTH / 2, STORAGE_DEPTH / 2];

    attach(box(STORAGE_WIDTH, 0.18, STORAGE_DEPTH), floor, 0, 0.04, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Façade (+z) plus haute que l'arrière : le toit est en pente.
        const height = sz > 0 ? 2.3 : 1.8;
        attach(box(0.22, height, 0.22), wood, sx * (w - 0.2), height / 2, sz * (d - 0.2));
      }
    }
    attach(box(STORAGE_WIDTH + 0.5, 0.16, STORAGE_DEPTH + 0.6), roof, 0, 2.2, 0).rotation.x = -Math.atan2(0.5, STORAGE_DEPTH - 0.4);
    attach(box(STORAGE_WIDTH - 0.3, 1.1, 0.1), wood, 0, 0.7, -d + 0.2);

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
