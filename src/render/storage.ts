import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { STORAGE_DEPTH, STORAGE_WIDTH } from '../game/storage';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { applyTriangles, facet, flatMaterial } from './lowpoly';

/** Étirement en hauteur, à la taille des habitants. */
const HEIGHT = 1.35;

export interface StorageView {
  id: number;
  points: RoadPoint[];
}

export interface StorageLayer {
  show(storages: readonly StorageView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
}

export function createStorageLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): StorageLayer {
  const stone = flatMaterial(scene, 'storageStone', '#9a968c');
  const plank = flatMaterial(scene, 'storagePlank', '#b8925f');
  const batten = flatMaterial(scene, 'storageBatten', '#8f6a42');
  const timber = flatMaterial(scene, 'storageTimber', '#5e3d25');
  const door = flatMaterial(scene, 'storageDoor', '#7a5232');
  const iron = flatMaterial(scene, 'storageIron', '#3a3a3e');
  const hole = flatMaterial(scene, 'storageHole', '#2a2218');
  const roof = flatMaterial(scene, 'storageRoof', '#9c4a33');
  const shingle = flatMaterial(scene, 'storageShingle', '#7f3a29');
  const free = flatMaterial(scene, 'storageFree', '#e9d9a8');
  free.alpha = 0.5;
  const taken = flatMaterial(scene, 'storageTaken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  /** Construit un entrepôt fermé : une grange de planches, grande porte à deux battants, toit à deux pans. */
  const build = (points: RoadPoint[], ghost?: StandardMaterial) => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('storage', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade (le pignon et la porte) regarde vers le second point.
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
    const [w, d] = [STORAGE_WIDTH, STORAGE_DEPTH];
    const [hw, hd] = [w / 2, d / 2];
    const [base, eave, ridge] = [0.3, 2.1, 3.0];

    // Socle de pierre, puis murs de planches.
    attach(box(w + 0.24, base, d + 0.24), stone, 0, base / 2, 0);
    attach(box(w, eave - base, d), plank, 0, (base + eave) / 2, 0);
    const wallHeight = eave - base - 0.2;
    const wallY = (base + eave) / 2;
    // Couvre-joints verticaux sur les côtés, le fond et les flancs de la porte.
    for (const side of [-1, 1]) {
      for (const pz of [-1.2, -0.8, 0.8, 1.2]) attach(box(0.05, wallHeight, 0.1), batten, side * (hw + 0.02), wallY, pz);
    }
    for (const px of [-1.4, -0.7, 0, 0.7, 1.4]) attach(box(0.1, wallHeight, 0.05), batten, px, wallY, -hd - 0.02);
    for (const side of [-1, 1]) attach(box(0.1, wallHeight, 0.05), batten, side * 1.45, wallY, hd + 0.02);
    // Poteaux d'angle et sablières.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) attach(box(0.26, eave - base + 0.05, 0.26), timber, sx * hw, wallY, sz * hd);
      attach(box(0.16, 0.16, d + 0.1), timber, sx * hw, eave - 0.05, 0);
      attach(box(w + 0.1, 0.16, 0.16), timber, 0, eave - 0.05, sx * hd);
    }

    // Une fenêtre à volets sur chaque flanc.
    for (const side of [-1, 1]) {
      const wx = side * (hw + 0.03);
      attach(box(0.08, 0.62, 0.62), timber, wx, 1.5, 0);
      attach(box(0.09, 0.44, 0.44), hole, wx + side * 0.01, 1.5, 0);
      attach(box(0.16, 0.07, 0.76), stone, side * (hw + 0.06), 1.15, 0);
      for (const shutter of [-1, 1]) attach(box(0.06, 0.5, 0.2), door, side * (hw + 0.07), 1.5, shutter * 0.43);
    }

    // Grande porte à deux battants contreventés, sous un linteau.
    attach(box(1.9, 1.62, 0.12), timber, 0, base + 0.81, hd);
    for (const side of [-1, 1]) {
      const leaf = side * 0.43;
      attach(box(0.82, 1.5, 0.1), door, leaf, base + 0.75, hd + 0.07);
      attach(box(0.07, 1.72, 0.05), timber, leaf, base + 0.75, hd + 0.13).rotation.z = side * 0.5;
      attach(box(0.07, 1.72, 0.05), timber, leaf, base + 0.75, hd + 0.135).rotation.z = -side * 0.5;
      attach(box(0.06, 0.2, 0.06), iron, side * 0.1, base + 0.75, hd + 0.15);
      for (const height of [0.35, 1.15]) attach(box(0.3, 0.07, 0.04), iron, side * 0.65, base + height, hd + 0.125);
    }
    attach(box(2.1, 0.2, 0.2), timber, 0, base + 1.72, hd);
    attach(box(2.2, 0.12, 0.5), stone, 0, 0.06, hd + 0.3);

    // Pignons pleins (avant et arrière), avec une trappe de grenier à l'avant.
    const gable = (pz: number) => {
      const mesh = new Mesh('gable', scene);
      // Les deux sens : le pignon se voit de dehors comme de dedans, quel que soit l'enroulement.
      const front = [-hw, eave, pz, hw, eave, pz, 0, ridge, pz];
      const back = [-hw, eave, pz, 0, ridge, pz, hw, eave, pz];
      applyTriangles(mesh, [...front, ...back]);
      return mesh;
    };
    attach(gable(hd - 0.01), plank, 0, 0, 0);
    attach(gable(-hd + 0.01), plank, 0, 0, 0);
    attach(box(0.6, 0.5, 0.06), timber, 0, 2.5, hd + 0.01);
    attach(box(0.44, 0.34, 0.07), iron, 0, 2.5, hd + 0.02);

    // Toit à deux pans, avec ses rangs de bardeaux et sa faîtière.
    const reach = hw + 0.3;
    const pitch = Math.atan2(ridge - eave, reach);
    const slope = Math.hypot(ridge - eave, reach);
    for (const side of [-1, 1]) {
      attach(box(slope, 0.12, d + 0.5), roof, (side * reach) / 2, (ridge + eave) / 2 + 0.03, 0).rotation.z = -side * pitch;
      for (const t of [0.35, 0.68, 0.98]) {
        attach(box(0.16, 0.07, d + 0.56), shingle, side * reach * t, ridge - (ridge - eave) * t + 0.1, 0).rotation.z = -side * pitch;
      }
    }
    attach(box(0.24, 0.14, d + 0.6), timber, 0, ridge + 0.08, 0);
    // Planches de rive le long des pignons.
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        attach(box(slope + 0.06, 0.18, 0.08), timber, (side * reach) / 2, (ridge + eave) / 2 - 0.02, end * (hd + 0.27)).rotation.z = -side * pitch;
      }
    }
    // Poutre de levage sous le faîte, avec sa poulie.
    attach(box(0.14, 0.14, 0.9), timber, 0, 2.75, hd + 0.9);
    attach(box(0.1, 0.16, 0.1), iron, 0, 2.6, hd + 1.2);
    return root;
  };

  let built: TransformNode[] = [];
  let shown = '';
  let ghost: TransformNode | undefined;
  const remove = (node: TransformNode) => {
    for (const mesh of node.getChildMeshes()) shadows.removeShadowCaster(mesh);
    node.dispose();
  };

  return {
    show(storages) {
      const key = JSON.stringify(storages.map((s) => s.points));
      // Le contenu ne se voit pas : on ne reconstruit que si un entrepôt change de place.
      if (key === shown) return;
      shown = key;
      built.forEach(remove);
      built = storages.map(({ points }) => build(points));
    },
    preview(points, blocked) {
      if (ghost) remove(ghost);
      ghost = points ? build(points, blocked ? taken : free) : undefined;
    },
  };
}
