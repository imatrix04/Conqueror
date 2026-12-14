import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { resample, ROAD_HALF_WIDTH, type Road, type RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { applyTriangles, flatMaterial } from './lowpoly';

const DIRT_SHADES = ['#9a7147', '#a67c4f', '#b08857'].map((h) => Color3.FromHexString(h));
/** Positions en travers de la route, de -1 (bord gauche) à 1 (bord droit). */
const ACROSS = [-1, -0.55, 0, 0.55, 1];
const CAP_SIDES = 10;

/** Valeur entre 0 et 1, toujours la même pour un même endroit. */
const noise = (x: number, z: number) => Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;

/** Ruban de terre posé sur le terrain, arrondi aux deux bouts. */
function ribbon(terrain: Terrain, path: readonly RoadPoint[], lift: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const points = resample(path, 0.6);

  const vertex = (x: number, z: number) => [x, terrain.heightAt(x, z) + lift, z];
  const triangle = (a: number[], b: number[], c: number[]) => {
    const shade = DIRT_SHADES[Math.floor(noise(a[0] + b[0], c[2] + b[2]) * DIRT_SHADES.length)];
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(shade.r, shade.g, shade.b, 1);
  };

  const rows = points.map(([x, z], i) => {
    const [ax, az] = points[Math.max(0, i - 1)];
    const [bx, bz] = points[Math.min(points.length - 1, i + 1)];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    const side = [(bz - az) / length, -(bx - ax) / length];
    return ACROSS.map((across) => {
      // Bords légèrement irréguliers, pour un aspect de terre battue.
      const ragged = Math.abs(across) === 1 ? (noise(x * across, z) - 0.5) * 0.3 : 0;
      const offset = across * (ROAD_HALF_WIDTH + ragged);
      return vertex(x + side[0] * offset, z + side[1] * offset);
    });
  });
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < ACROSS.length - 1; j++) {
      triangle(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]);
      triangle(rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]);
    }
  }
  for (const [x, z] of [points[0], points[points.length - 1]]) {
    const rim = (k: number) => {
      const angle = (k / CAP_SIDES) * Math.PI * 2;
      return vertex(x + Math.cos(angle) * ROAD_HALF_WIDTH, z + Math.sin(angle) * ROAD_HALF_WIDTH);
    };
    for (let k = 0; k < CAP_SIDES; k++) triangle(vertex(x, z), rim(k), rim(k + 1));
  }
  return { positions, colors };
}

export interface RoadLayer {
  show(roads: readonly Road[]): void;
  /** Aperçu du tracé en cours de dessin, ou rien. */
  preview(path: readonly RoadPoint[] | null, blocked?: boolean): void;
}

export function createRoadLayer(scene: Scene, terrain: Terrain): RoadLayer {
  const material = flatMaterial(scene, 'dirt', '#ffffff');
  // Passe devant le sol là où les deux surfaces se touchent.
  material.zOffset = -2;
  const ghostMaterial = flatMaterial(scene, 'dirtPreview', '#ffffff');
  ghostMaterial.emissiveColor = new Color3(0.3, 0.25, 0.15);
  ghostMaterial.alpha = 0.6;
  ghostMaterial.zOffset = -4;

  let built: Mesh | undefined;
  let ghost: Mesh | undefined;
  const createMesh = (name: string, positions: number[], colors: number[]) => {
    const mesh = new Mesh(name, scene);
    applyTriangles(mesh, positions, undefined, colors);
    mesh.isPickable = false;
    return mesh;
  };

  return {
    show(roads) {
      built?.dispose();
      built = undefined;
      if (roads.length === 0) return;
      const positions: number[] = [];
      const colors: number[] = [];
      for (const road of roads) {
        // Décalage infime d'une route à l'autre : pas de scintillement aux carrefours.
        const part = ribbon(terrain, road.points, 0.05 + (road.id % 7) * 0.003);
        for (const value of part.positions) positions.push(value);
        for (const value of part.colors) colors.push(value);
      }
      built = createMesh('roads', positions, colors);
      built.material = material;
      built.receiveShadows = true;
    },
    preview(path, blocked) {
      // Rouge quand un obstacle empêche de construire.
      ghostMaterial.emissiveColor = blocked ? new Color3(0.8, 0, 0) : new Color3(0.3, 0.25, 0.15);
      ghostMaterial.diffuseColor = blocked ? new Color3(0.6, 0.1, 0.1) : Color3.White();
      ghost?.dispose();
      ghost = undefined;
      if (!path || path.length === 0) return;
      const { positions, colors } = ribbon(terrain, path, 0.12);
      ghost = createMesh('roadPreview', positions, colors);
      ghost.material = ghostMaterial;
    },
  };
}
