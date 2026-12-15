import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { LAMP_LIGHT_RADIUS } from '../game/lamps';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface LampLayer {
  show(lamps: readonly { points: RoadPoint[] }[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(point: RoadPoint | null, blocked?: boolean): void;
  /** `night` : de 0 (plein jour) à 1 (nuit noire). Les lanternes s'allument. */
  setNight(night: number): void;
}

/** Lampadaire en bois : un poteau, une potence et une lanterne qui luit la nuit. */
export function createLampLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): LampLayer {
  const timber = flatMaterial(scene, 'lamp-timber', '#5e3d25');
  const wood = flatMaterial(scene, 'lamp-wood', '#8a5d36');
  const stone = flatMaterial(scene, 'lamp-stone', '#8f8a80');
  const iron = flatMaterial(scene, 'lamp-iron', '#3d3a38');
  const glass = flatMaterial(scene, 'lamp-glass', '#f4c56a');
  // Tache de lumière sur le sol : pas de vraie lumière par lampadaire, ce serait trop lourd.
  const pool = flatMaterial(scene, 'lamp-pool', '#ffcf7a');
  pool.disableLighting = true;
  pool.emissiveColor = new Color3(1, 0.78, 0.4);
  pool.alpha = 0;
  pool.backFaceCulling = false;
  const free = flatMaterial(scene, 'lamp-free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = flatMaterial(scene, 'lamp-taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  const build = (lamps: readonly RoadPoint[], ghost?: StandardMaterial): Mesh[] => {
    const parts = createParts(scene);
    const { box, cylinder, add } = parts;
    for (const [x, z] of lamps) {
      const y = terrain.heightAt(x, z);
      // Socle de pierre à deux marches.
      add(box(0.52, 0.12, 0.52), stone, x, y + 0.06, z);
      add(box(0.36, 0.14, 0.36), stone, x, y + 0.19, z);
      // Poteau qui s'amincit vers le haut, cerclé de bois sombre.
      add(cylinder(2.5, 0.11, 0.17, 6), wood, x, y + 1.51, z);
      add(cylinder(0.1, 0.23, 0.23, 6), timber, x, y + 0.45, z);
      add(cylinder(0.08, 0.19, 0.19, 6), timber, x, y + 1.7, z);
      add(cylinder(0.1, 0.17, 0.17, 6), timber, x, y + 2.7, z);
      // Chapeau pointu au sommet.
      add(cylinder(0.26, 0, 0.26, 4), iron, x, y + 2.9, z).rotation.y = Math.PI / 4;
      add(box(0.05, 0.1, 0.05), iron, x, y + 3.1, z);
      // Potence tournée sur le côté, avec son jambage en biais et un enroulement au bout.
      const reach = 0.62;
      add(box(reach, 0.07, 0.07), timber, x + reach / 2, y + 2.56, z);
      add(box(0.52, 0.05, 0.06), timber, x + 0.19, y + 2.28, z).rotation.z = 0.78;
      add(parts.ball(0.06), iron, x + reach, y + 2.58, z);
      // Lanterne suspendue à une chaîne : cadre de fer, vitres, plateau et petit toit.
      const lx = x + reach;
      add(cylinder(0.2, 0.02, 0.02, 4), iron, lx, y + 2.46, z);
      add(cylinder(0.12, 0, 0.34, 4), iron, lx, y + 2.28, z).rotation.y = Math.PI / 4;
      add(box(0.26, 0.34, 0.26), glass, lx, y + 2.05, z);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(box(0.045, 0.38, 0.045), iron, lx + dx * 0.135, y + 2.05, z + dz * 0.135);
      add(box(0.32, 0.04, 0.32), iron, lx, y + 1.86, z);
      add(cylinder(0.08, 0.02, 0.1, 4), iron, lx, y + 1.8, z);
      // Tache de lumière sous la lanterne.
      add(cylinder(0.025, LAMP_LIGHT_RADIUS * 2, LAMP_LIGHT_RADIUS * 2, 18), pool, lx, y + 0.07, z);
    }
    return parts.merge(shadows, undefined, ghost);
  };

  let built: Mesh[] = [];
  let shown = '';
  let ghost: Mesh[] = [];
  let night = 0;
  const dispose = (meshes: Mesh[]) => {
    for (const mesh of meshes) {
      shadows.removeShadowCaster(mesh);
      mesh.dispose();
    }
  };

  const setNight = (value: number) => {
    night = value;
    glass.emissiveColor = new Color3(0.2, 0.13, 0.03).scale(1 - night).add(new Color3(1, 0.72, 0.28).scale(night));
    pool.alpha = night * 0.22;
    // Sans lueur au sol, de jour, inutile de dessiner la tache.
    for (const mesh of built) if (mesh.material === pool) mesh.isVisible = night > 0.02;
  };

  return {
    show(lamps) {
      // La hauteur du sol compte : des travaux voisins peuvent la changer.
      const key = lamps.map(({ points: [[x, z]] }) => `${x},${z},${terrain.heightAt(x, z).toFixed(2)}`).join(';');
      if (key === shown) return;
      shown = key;
      dispose(built);
      built = lamps.length > 0 ? build(lamps.map((l) => l.points[0])) : [];
      setNight(night);
    },
    preview(point, blocked) {
      dispose(ghost);
      ghost = point ? build([point], blocked ? taken : free) : [];
    },
    setNight,
  };
}
