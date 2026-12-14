import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { CURRENT_SPEED, riverX, RIVER_HALF_WIDTH, WATER_LEVEL } from '../game/river';
import { MAP_SIZE, seededRandom } from '../game/world';
import { applyTriangles, flatMaterial } from './lowpoly';

const SEGMENTS = 100;
const COLUMNS = 6;
const HALF = RIVER_HALF_WIDTH + 1;
const FOAM_COUNT = 90;
const WATER_SHADES = ['#2f86b8', '#3796c6', '#45a6d2', '#62bbdd'].map((h) => Color3.FromHexString(h));

export interface Water {
  update(dt: number): void;
}

export function createWater(scene: Scene): Water {
  // Ruban de triangles qui suit les méandres : sommets (position en travers, z).
  const grid: [across: number, z: number][] = [];
  const vertex = (column: number, row: number): [number, number] => [
    (column / COLUMNS) * 2 * HALF - HALF,
    (row / SEGMENTS) * MAP_SIZE - MAP_SIZE / 2,
  ];
  for (let row = 0; row < SEGMENTS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const a = vertex(column, row);
      const b = vertex(column + 1, row);
      const c = vertex(column + 1, row + 1);
      const d = vertex(column, row + 1);
      grid.push(a, b, c, a, c, d);
    }
  }

  const positions = new Array<number>(grid.length * 3);
  const colors = new Array<number>(grid.length * 4);
  const normals: number[] = [];
  const indices = grid.map((_, i) => i);

  // « + time » dans les sinus fait avancer les motifs vers les z décroissants.
  const animate = (time: number) => {
    const flow = time * CURRENT_SPEED;
    grid.forEach(([across, z], i) => {
      positions[i * 3] = riverX(z) + across;
      positions[i * 3 + 1] =
        WATER_LEVEL + Math.sin((z + flow) * 1.7) * 0.06 + Math.sin((z + flow) * 0.9 + across * 2.3) * 0.045;
      positions[i * 3 + 2] = z;
    });
    for (let i = 0; i < grid.length; i += 3) {
      const across = (grid[i][0] + grid[i + 1][0] + grid[i + 2][0]) / 3;
      const z = (grid[i][1] + grid[i + 1][1] + grid[i + 2][1]) / 3;
      const wave = Math.sin((z + flow) * 0.8 + Math.sin(across * 1.9) * 2);
      const shade = WATER_SHADES[Math.min(Math.floor((wave + 1) * 2), WATER_SHADES.length - 1)];
      for (let k = i; k < i + 3; k++) colors.splice(k * 4, 4, shade.r, shade.g, shade.b, 1);
    }
  };

  animate(0);
  const surface = new Mesh('water', scene);
  applyTriangles(surface, positions, undefined, colors, true);
  const material = flatMaterial(scene, 'water', '#ffffff');
  material.alpha = 0.78;
  material.emissiveColor = new Color3(0.04, 0.08, 0.1);
  surface.material = material;

  // Écume : petits triangles blancs emportés par le courant.
  const random = seededRandom(11);
  const foam = new Mesh('foam', scene);
  applyTriangles(foam, [-0.22, 0, -0.1, 0.22, 0, -0.1, 0, 0, 0.3], [0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const foamMaterial = flatMaterial(scene, 'foam', '#e8f6fb');
  foamMaterial.backFaceCulling = false;
  foamMaterial.alpha = 0.85;
  foam.material = foamMaterial;
  const flakes = Array.from({ length: FOAM_COUNT }, () => ({
    across: (random() * 2 - 1) * (RIVER_HALF_WIDTH - 0.6),
    offset: random() * MAP_SIZE,
    // Plus rapide au milieu qu'au bord.
    speed: 0.8 + random() * 0.5,
    scale: 0.3 + random() * 0.6,
  }));
  const matrices = new Float32Array(FOAM_COUNT * 16);
  const rotation = Quaternion.Identity();
  const placeFoam = (time: number) => {
    flakes.forEach((flake, i) => {
      const travelled = flake.offset + time * CURRENT_SPEED * flake.speed;
      const z = MAP_SIZE / 2 - (travelled % MAP_SIZE);
      Matrix.Compose(
        new Vector3(flake.scale * 0.5, 1, flake.scale),
        rotation,
        new Vector3(riverX(z) + flake.across, WATER_LEVEL + 0.12, z),
      ).copyToArray(matrices, i * 16);
    });
  };
  placeFoam(0);
  foam.thinInstanceSetBuffer('matrix', matrices, 16, false);
  // La boîte englobante d'origine ne couvre pas les instances en mouvement.
  foam.alwaysSelectAsActiveMesh = true;

  let time = 0;
  return {
    update(dt) {
      time += dt;
      animate(time);
      VertexData.ComputeNormals(positions, indices, normals);
      surface.updateVerticesData(VertexBuffer.PositionKind, positions);
      surface.updateVerticesData(VertexBuffer.NormalKind, normals);
      surface.updateVerticesData(VertexBuffer.ColorKind, colors);
      placeFoam(time);
      foam.thinInstanceBufferUpdated('matrix');
    },
  };
}
