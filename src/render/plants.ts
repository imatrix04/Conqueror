import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { PlantKind } from '../game/plants';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface PlantView {
  kind: PlantKind;
  points: RoadPoint[];
}

export interface PlantLayer {
  show(plants: readonly PlantView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(kind: PlantKind | null, point?: RoadPoint, blocked?: boolean): void;
}

/** Petit tirage fixe entre 0 et 1 propre à chaque endroit : deux plantes ne se ressemblent pas tout à fait. */
const chance = (x: number, z: number, salt: number) => Math.abs(Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453) % 1;

/** Plantes décoratives : hortensia, fougère, lavande, tournesol, rosier. */
export function createPlantLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): PlantLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `plant-${name}`, hex);
  const leaf = paint('leaf', '#4f8a3a');
  const leafDark = paint('leafDark', '#3a6b2c');
  const leafLight = paint('leafLight', '#7bb552');
  const stem = paint('stem', '#5a8f3c');
  const blue = paint('blue', '#6f8fe0');
  const pink = paint('pink', '#e08fc0');
  const violet = paint('violet', '#8a6bc9');
  const yellow = paint('yellow', '#f2c632');
  const brown = paint('brown', '#5a3b1f');
  const red = paint('red', '#cf2f45');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  const grow = (parts: ReturnType<typeof createParts>, { kind, points: [[x, z]] }: PlantView) => {
    const { box, cylinder, ball, add } = parts;
    const y = terrain.heightAt(x, z);
    const r = (salt: number) => chance(x, z, salt);
    const turn = r(1) * Math.PI * 2;
    if (kind === 'hydrangea') {
      // Un buisson rond de feuilles, coiffé de grosses boules de fleurs.
      add(ball(0.42), leaf, x, y + 0.3, z).scaling.y = 0.8;
      for (const [dx, dz, h, color] of [[0, 0, 0.74, blue], [0.28, 0.1, 0.58, pink], [-0.26, 0.14, 0.56, blue], [0.04, -0.28, 0.58, r(2) > 0.5 ? pink : blue]] as const) {
        add(ball(0.22), color, x + dx, y + h, z + dz);
      }
    } else if (kind === 'fern') {
      // Des frondes arquées qui partent du centre.
      const fronds = 8;
      for (let i = 0; i < fronds; i++) {
        const angle = turn + (i / fronds) * Math.PI * 2;
        const frond = add(box(0.1, 0.03, 0.72 + r(i) * 0.2), i % 2 ? leaf : leafLight, x + Math.sin(angle) * 0.3, y + 0.28, z + Math.cos(angle) * 0.3);
        frond.rotation.y = angle;
        frond.rotation.x = -0.6;
        const tip = add(box(0.2, 0.025, 0.28), leafDark, x + Math.sin(angle) * 0.56, y + 0.16, z + Math.cos(angle) * 0.56);
        tip.rotation.y = angle;
        tip.rotation.x = 0.4;
      }
      add(cylinder(0.12, 0.1, 0.14, 5), leafDark, x, y + 0.06, z);
    } else if (kind === 'lavender') {
      // Une touffe de tiges fines, chacune avec son épi violet.
      for (let i = 0; i < 7; i++) {
        const angle = turn + i * 0.9;
        const dx = Math.cos(angle) * (0.08 + (i % 3) * 0.07);
        const dz = Math.sin(angle) * (0.08 + (i % 3) * 0.07);
        const h = 0.55 + r(i) * 0.25;
        add(cylinder(h, 0.02, 0.03, 4), stem, x + dx, y + h / 2, z + dz);
        add(cylinder(0.26, 0.09, 0.07, 5), violet, x + dx, y + h + 0.08, z + dz);
      }
      add(ball(0.2), leafDark, x, y + 0.1, z).scaling.y = 0.5;
    } else if (kind === 'sunflower') {
      // Une grande tige, deux feuilles, une corolle jaune autour d'un cœur sombre.
      const h = 1.25 + r(3) * 0.2;
      add(cylinder(h, 0.05, 0.07, 5), stem, x, y + h / 2, z);
      for (const side of [-1, 1]) {
        const blade = add(box(0.3, 0.03, 0.14), leaf, x + side * 0.16, y + h * 0.35 + (side > 0 ? 0.14 : 0), z);
        blade.rotation.z = side * 0.4;
      }
      const head = add(cylinder(0.05, 0.4, 0.4, 8), yellow, x, y + h, z);
      head.rotation.x = Math.PI / 2 - 0.35;
      head.rotation.y = turn;
      const core = add(cylinder(0.08, 0.24, 0.24, 8), brown, x, y + h, z + 0.03);
      core.rotation.x = Math.PI / 2 - 0.35;
    } else {
      // Un rosier : un bouquet de rameaux feuillus parsemé de roses rouges.
      add(ball(0.36), leafDark, x, y + 0.34, z).scaling.y = 0.9;
      add(ball(0.26), leaf, x + 0.2, y + 0.46, z - 0.08);
      for (const [dx, dz, h] of [[0.12, 0.28, 0.5], [-0.24, 0.1, 0.62], [0.26, -0.12, 0.72], [-0.08, -0.26, 0.58], [0.0, 0.0, 0.8]] as const) {
        add(ball(0.09), red, x + dx, y + h, z + dz);
        add(ball(0.05), pink, x + dx, y + h + 0.05, z + dz);
      }
    }
  };

  const build = (plants: readonly PlantView[], ghost?: StandardMaterial): Mesh[] => {
    const parts = createParts(scene);
    for (const plant of plants) grow(parts, plant);
    return parts.merge(shadows, undefined, ghost);
  };

  let built: Mesh[] = [];
  let shown = '';
  let ghost: Mesh[] = [];
  const dispose = (meshes: Mesh[]) => {
    for (const mesh of meshes) {
      shadows.removeShadowCaster(mesh);
      mesh.dispose();
    }
  };

  return {
    show(plants) {
      // La hauteur du sol compte : des travaux voisins peuvent la changer.
      const key = plants.map(({ kind, points: [[x, z]] }) => `${kind},${x},${z},${terrain.heightAt(x, z).toFixed(2)}`).join(';');
      if (key === shown) return;
      shown = key;
      dispose(built);
      built = plants.length > 0 ? build(plants) : [];
    },
    preview(kind, point, blocked) {
      dispose(ghost);
      ghost = kind && point ? build([{ kind, points: [point, point] }], blocked ? taken : free) : [];
    },
  };
}
