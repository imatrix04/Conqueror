import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { MAP_SIZE, MARGIN, seededRandom } from '../game/core';
import {
  CURRENT_SPEED,
  riverLength,
  riverPoint,
  RIVER_HALF_WIDTH,
  sampleRiver,
  WATER_LEVEL,
  type River,
} from '../game/rivers';
import { applyTriangles, flatMaterial } from './lowpoly';

const CELL = 1;
/** L'eau est découpée en tuiles : seules celles proches du joueur sont animées. */
const TILE = 40;
const ANIMATED_RANGE = 70;
const REACH = RIVER_HALF_WIDTH + 1.2;
const FOAM_PER_RIVER = 320;
const hex = (list: string[]) => list.map((h) => Color3.FromHexString(h));
const DEEP_SHADES = hex(['#23709f', '#2a7fb0', '#3590bf', '#4aa6cf']);
const SHALLOW_SHADES = hex(['#4bb0bd', '#59bfc6', '#6ccdcd', '#8cdcd6']);

export interface Water {
  update(dt: number, focus: { x: number; z: number }): void;
}

interface WaterVertex {
  x: number;
  z: number;
  /** Près d'une berge : l'eau est peu profonde. */
  shallow: boolean;
  /** Rivières qui passent ici, avec leur poids dans le mélange. */
  flows: { along: number; across: number; weight: number }[];
}

export function createWater(scene: Scene, rivers: readonly River[]): Water {
  const surface = createSurface(scene, rivers);
  const foams = rivers.map((river, i) => createFoam(scene, river, i));
  let time = 0;
  return {
    update(dt, focus) {
      time += dt;
      surface(time, focus);
      for (const foam of foams) foam(time);
    },
  };
}

/**
 * Une seule surface pour toutes les rivières : les cases d'une grille proches
 * d'un tracé. Les croisements ne superposent donc jamais deux couches d'eau.
 */
function createSurface(
  scene: Scene,
  rivers: readonly River[],
): (time: number, focus: { x: number; z: number }) => void {
  // La surface couvre aussi le décor autour de la carte.
  const size = MAP_SIZE + MARGIN * 2;
  const cells = Math.round(size / CELL);
  const cache = new Map<number, WaterVertex>();
  const vertex = (column: number, row: number) => {
    const key = row * (cells + 1) + column;
    let found = cache.get(key);
    if (!found) {
      const x = column * CELL - size / 2;
      const z = row * CELL - size / 2;
      let nearest = Infinity;
      const flows = rivers.map((river) => {
        const { along, across, distance } = sampleRiver(river, x, z);
        nearest = Math.min(nearest, distance);
        return { along, across, weight: Math.max(0, REACH + CELL * 2 - distance) ** 3 };
      });
      found = { x, z, shallow: nearest > RIVER_HALF_WIDTH - 0.9, flows: flows.filter((f) => f.weight > 0) };
      cache.set(key, found);
    }
    return found;
  };

  const tiles = new Map<string, WaterVertex[]>();
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const x = (column + 0.5) * CELL - size / 2;
      const z = (row + 0.5) * CELL - size / 2;
      if (!rivers.some((river) => sampleRiver(river, x, z).distance < REACH)) continue;
      const a = vertex(column, row);
      const b = vertex(column + 1, row);
      const c = vertex(column + 1, row + 1);
      const d = vertex(column, row + 1);
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, (tile = []));
      tile.push(a, b, c, a, c, d);
    }
  }

  // Motif qui avance avec le courant, moyenné entre les rivières qui se mêlent.
  const flowWave = ({ flows }: WaterVertex, time: number, frequency: number, skew: number) => {
    let sum = 0;
    let total = 0;
    for (const { along, across, weight } of flows) {
      sum += weight * Math.sin((along - time * CURRENT_SPEED) * frequency + Math.sin(across * 1.9) * skew);
      total += weight;
    }
    return total > 0 ? sum / total : 0;
  };

  const material = flatMaterial(scene, 'water', '#ffffff');
  material.alpha = 0.78;
  material.emissiveColor = new Color3(0.04, 0.08, 0.1);

  const meshes = [...tiles].map(([key, grid]) => {
    const positions = new Array<number>(grid.length * 3);
    const colors = new Array<number>(grid.length * 4);
    const normals: number[] = [];
    const indices = grid.map((_, i) => i);
    const animate = (time: number) => {
      grid.forEach((point, i) => {
        positions[i * 3] = point.x;
        positions[i * 3 + 1] =
          WATER_LEVEL + flowWave(point, time, 1.7, 0) * 0.06 + flowWave(point, time, 0.9, 2) * 0.045;
        positions[i * 3 + 2] = point.z;
      });
      for (let i = 0; i < grid.length; i += 3) {
        let wave = 0;
        for (let k = i; k < i + 3; k++) wave += flowWave(grid[k], time, 0.8, 2) / 3;
        const shades = grid[i].shallow || grid[i + 1].shallow || grid[i + 2].shallow ? SHALLOW_SHADES : DEEP_SHADES;
        const index = Math.max(0, Math.min(Math.floor((wave + 1) * 2), shades.length - 1));
        const shade = shades[index];
        for (let k = i; k < i + 3; k++) {
          colors[k * 4] = shade.r;
          colors[k * 4 + 1] = shade.g;
          colors[k * 4 + 2] = shade.b;
          colors[k * 4 + 3] = 1;
        }
      }
    };

    animate(0);
    const mesh = new Mesh(`water ${key}`, scene);
    applyTriangles(mesh, positions, undefined, colors, true);
    mesh.material = material;
    const [column, row] = key.split(',').map(Number);
    const center = { x: (column + 0.5) * TILE, z: (row + 0.5) * TILE };

    return (time: number, focus: { x: number; z: number }) => {
      if (Math.hypot(center.x - focus.x, center.z - focus.z) > ANIMATED_RANGE) return;
      animate(time);
      VertexData.ComputeNormals(positions, indices, normals);
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
      mesh.updateVerticesData(VertexBuffer.ColorKind, colors);
    };
  });

  return (time, focus) => {
    for (const update of meshes) update(time, focus);
  };
}

/** Écume : petits triangles blancs emportés par le courant. */
function createFoam(scene: Scene, river: River, index: number): (time: number) => void {
  const random = seededRandom(11 + index);
  const foam = new Mesh(`foam${index}`, scene);
  applyTriangles(foam, [-0.22, 0, -0.1, 0.22, 0, -0.1, 0, 0, 0.3], [0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const material = flatMaterial(scene, `foam${index}`, '#e8f6fb');
  material.backFaceCulling = false;
  material.alpha = 0.85;
  foam.material = material;

  const length = riverLength(river);
  const flakes = Array.from({ length: FOAM_PER_RIVER }, () => ({
    across: (random() * 2 - 1) * (RIVER_HALF_WIDTH - 0.6),
    offset: random() * length,
    speed: 0.8 + random() * 0.5,
    scale: 0.3 + random() * 0.6,
  }));
  const matrices = new Float32Array(FOAM_PER_RIVER * 16);
  const place = (time: number) => {
    flakes.forEach((flake, i) => {
      const along = (flake.offset + time * CURRENT_SPEED * flake.speed) % length;
      const [x, z] = riverPoint(river, along, flake.across);
      const [aheadX, aheadZ] = riverPoint(river, along + 0.5, flake.across);
      // Le tracé dépasse de la carte : pas d'écume dans le vide.
      const scale = Math.max(Math.abs(x), Math.abs(z)) < MAP_SIZE / 2 ? flake.scale : 0;
      Matrix.Compose(
        new Vector3(scale * 0.5, 1, scale),
        // La pointe du triangle regarde vers l'aval.
        Quaternion.RotationAxis(Vector3.Up(), Math.atan2(aheadX - x, aheadZ - z)),
        new Vector3(x, WATER_LEVEL + 0.12, z),
      ).copyToArray(matrices, i * 16);
    });
  };
  place(0);
  foam.thinInstanceSetBuffer('matrix', matrices, 16, false);
  // La boîte englobante d'origine ne couvre pas les instances en mouvement.
  foam.alwaysSelectAsActiveMesh = true;

  return (time) => {
    place(time);
    foam.thinInstanceBufferUpdated('matrix');
  };
}
