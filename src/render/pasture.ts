// Le pré : herbe grasse, clôture basse de piquets et de lisses avec une barrière
// ouverte devant, abreuvoir et botte de foin.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from '../game/roads';
import { footprint, footprintPoint } from '../game/storage';
import type { Terrain } from '../game/terrain';
import { applyTriangles, flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface PastureLayer {
  show(pastures: readonly { points: RoadPoint[] }[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
}

/** Largeur de l'ouverture devant, entre deux piquets. */
const GATE = 2.2;
const SPACING = 1.7;
const jitter = (i: number, j: number) => (Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) - 0.5;
const GRASS = ['#79ad4b', '#6fa244', '#84b655'].map((hex) => Color3.FromHexString(hex));

export function createPastureLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): PastureLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `pasture-${name}`, hex);
  const turf = paint('turf', '#ffffff');
  turf.zOffset = -2;
  const post = paint('post', '#6e4a2c');
  const rail = paint('rail', '#a2764a');
  const trough = paint('trough', '#7a5232');
  const water = paint('water', '#6aa8cf');
  const hay = paint('hay', '#d7b552');
  const hayDark = paint('hayDark', '#b8963c');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.55;
  free.zOffset = -4;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.55;
  taken.zOffset = -4;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  /** L'herbe : un quadrillage qui épouse le sol, en trois verts. */
  const ground = (points: RoadPoint[], ghost?: StandardMaterial) => {
    const area = footprint(points, 'pasture');
    const positions: number[] = [];
    const colors: number[] = [];
    const vertex = (across: number, out: number) => {
      const [px, pz] = footprintPoint(area, across, out);
      return [px, terrain.heightAt(px, pz) + 0.04, pz];
    };
    const [columns, rows] = [Math.round(area.hw * 2), Math.round(area.hd * 2)];
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        const [x0, x1] = [-area.hw + (i / columns) * area.hw * 2, -area.hw + ((i + 1) / columns) * area.hw * 2];
        const [z0, z1] = [-area.hd + (j / rows) * area.hd * 2, -area.hd + ((j + 1) / rows) * area.hd * 2];
        const [a, b, c, d] = [vertex(x0, z0), vertex(x1, z0), vertex(x1, z1), vertex(x0, z1)];
        positions.push(...a, ...b, ...c, ...a, ...c, ...d);
        const shade = GRASS[Math.floor((jitter(i, j) + 0.5) * GRASS.length) % GRASS.length];
        for (let k = 0; k < 6; k++) colors.push(shade.r, shade.g, shade.b, 1);
      }
    }
    const mesh = new Mesh('turf', scene);
    applyTriangles(mesh, positions, undefined, colors);
    mesh.material = ghost ?? turf;
    mesh.useVertexColors = !ghost;
    mesh.isPickable = false;
    mesh.receiveShadows = !ghost;
    return mesh;
  };

  const build = (points: RoadPoint[]): Mesh[] => {
    const area = footprint(points, 'pasture');
    const { hw, hd } = area;
    const turn = Math.atan2(area.fx, area.fz);
    const parts = createParts(scene);
    const { box, cylinder } = parts;
    const at = (across: number, out: number): RoadPoint => footprintPoint(area, across, out);
    const place = (mesh: Mesh, material: StandardMaterial, across: number, lift: number, out: number) => {
      const [x, z] = at(across, out);
      mesh.rotation.y = turn;
      return parts.add(mesh, material, x, terrain.heightAt(x, z) + lift, z);
    };

    /** Un côté : des piquets régulièrement répartis, et deux lisses entre eux. */
    const side = (from: [number, number], to: [number, number]) => {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const count = Math.max(1, Math.round(length / SPACING));
      const stops = Array.from({ length: count + 1 }, (_, i): [number, number] => [
        from[0] + ((to[0] - from[0]) * i) / count,
        from[1] + ((to[1] - from[1]) * i) / count,
      ]);
      stops.forEach((stop, i) => {
        place(cylinder(0.7, 0.12, 0.15, 5), post, stop[0], 0.35, stop[1]);
        const next = stops[i + 1];
        if (!next) return;
        for (const lift of [0.28, 0.52]) {
          const [mx, mz] = [(stop[0] + next[0]) / 2, (stop[1] + next[1]) / 2];
          const along = Math.hypot(next[0] - stop[0], next[1] - stop[1]);
          // Les lisses suivent le côté : le long de la façade, ou en profondeur.
          const horizontal = stop[1] === next[1];
          const piece = place(horizontal ? box(along, 0.07, 0.05) : box(0.05, 0.07, along), rail, mx, lift, mz);
          piece.rotation.y = turn;
        }
      });
    };
    // Devant, la barrière reste ouverte.
    side([-hw, hd], [-GATE / 2, hd]);
    side([GATE / 2, hd], [hw, hd]);
    side([-hw, -hd], [hw, -hd]);
    side([-hw, -hd], [-hw, hd]);
    side([hw, -hd], [hw, hd]);

    // Abreuvoir dans un coin, et une botte de foin.
    place(box(1.5, 0.3, 0.55), trough, -hw + 1.2, 0.15, -hd + 0.9);
    place(box(1.3, 0.04, 0.38), water, -hw + 1.2, 0.3, -hd + 0.9);
    place(cylinder(0.55, 0.8, 0.8, 9), hay, hw - 1.3, 0.27, -hd + 1.1).rotation.z = Math.PI / 2;
    place(cylinder(0.56, 0.4, 0.4, 9), hayDark, hw - 1.3, 0.27, -hd + 1.1).rotation.z = Math.PI / 2;
    return [ground(points), ...parts.merge(shadows)];
  };

  const built = new Map<string, Mesh[]>();
  let ghost: Mesh | undefined;
  const keyOf = ({ points }: { points: RoadPoint[] }) => {
    const area = footprint(points, 'pasture');
    const heights = [-1, 1].flatMap((i) => [-1, 1].map((j) => terrain.heightAt(...footprintPoint(area, i * area.hw, j * area.hd)).toFixed(2)));
    return `${points.join()}:${heights.join()}`;
  };

  return {
    show(pastures) {
      const wanted = new Map(pastures.map((pasture) => [keyOf(pasture), pasture]));
      for (const [key, meshes] of built) {
        if (wanted.has(key)) continue;
        for (const mesh of meshes) {
          shadows.removeShadowCaster(mesh);
          mesh.dispose();
        }
        built.delete(key);
      }
      for (const [key, pasture] of wanted) if (!built.has(key)) built.set(key, build(pasture.points));
    },
    preview(points, blocked) {
      ghost?.dispose();
      ghost = points ? ground(points, blocked ? taken : free) : undefined;
    },
  };
}
