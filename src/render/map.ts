import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { MAP_SIZE, MARGIN, seededRandom } from '../game/core';
import { riverDistance, RIVER_HALF_WIDTH, WATER_LEVEL, type River } from '../game/rivers';
import { roadAt, type Road } from '../game/roads';
import type { Terrain, Triangle } from '../game/terrain';
import type { World } from '../game/world';
import { applyTriangles, flatMaterial } from './lowpoly';
import { createTrees, type Forest, type PlantedTree } from './trees';

const TUFT_COUNT = 10400;
const DECOR_TREES = 1500;
const GROUND_SHADES = ['#548a3a', '#619a40', '#6fa846', '#7cb44d', '#90bd55'].map((h) => Color3.FromHexString(h));
const SAND_SHADE = Color3.FromHexString('#cdb574');
const RIVER_BED_SHADE = Color3.FromHexString('#8c7a55');
const TUFT_SHADES = ['#5f9a3c', '#74ad45', '#8abd4f'].map((h) => Color3.FromHexString(h));

/** Sol facetté : sable près de l'eau, vert sombre dans les creux, clair sur les hauteurs. */
function createGround(scene: Scene, triangles: readonly Triangle[], rivers: readonly River[], random: () => number): Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const triangle of triangles) {
    const x = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3;
    const y = (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3;
    const z = (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3;
    let shade: Color3;
    if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1 && y < -0.1) {
      shade = y < WATER_LEVEL - 0.35 ? RIVER_BED_SHADE : SAND_SHADE;
    } else {
      const level = (y + 1.5) / 4 + (random() - 0.5) * 0.18;
      const index = Math.floor(level * GROUND_SHADES.length);
      shade = GROUND_SHADES[Math.max(0, Math.min(index, GROUND_SHADES.length - 1))];
    }
    for (const corner of triangle) {
      positions.push(...corner);
      colors.push(shade.r, shade.g, shade.b, 1);
    }
  }

  const ground = new Mesh('ground', scene);
  applyTriangles(ground, positions, undefined, colors, true);
  ground.material = flatMaterial(scene, 'ground', '#ffffff');
  ground.receiveShadows = true;
  return ground;
}

/** Recopie dans le maillage les sommets du terrain après des travaux. */
function refreshGround(ground: Mesh, triangles: readonly Triangle[]): void {
  const positions = triangles.flatMap((t) => [...t[0], ...t[1], ...t[2]]);
  const indices = Array.from({ length: positions.length / 3 }, (_, i) => i);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  ground.updateVerticesData(VertexBuffer.PositionKind, positions);
  ground.updateVerticesData(VertexBuffer.NormalKind, normals);
}

/** Touffes d'herbe : un seul modèle de brins, dessiné des milliers de fois. */
/** Renvoie de quoi retirer les touffes des routes et les reposer sur le sol. */
function createGrass(
  scene: Scene,
  terrain: Terrain,
  rivers: readonly River[],
  random: () => number,
): (roads: readonly Road[]) => void {
  const positions: number[] = [];
  const blades = 5;
  for (let i = 0; i < blades; i++) {
    const angle = (i / blades) * Math.PI * 2;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    const height = i % 2 === 0 ? 0.42 : 0.28;
    positions.push(
      dx * 0.05 - dz * 0.06, 0, dz * 0.05 + dx * 0.06,
      dx * 0.05 + dz * 0.06, 0, dz * 0.05 - dx * 0.06,
      dx * 0.2, height, dz * 0.2,
    );
  }
  // Normales vers le haut : les brins sont éclairés comme le sol, des deux côtés.
  const normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));

  const tuft = new Mesh('tuft', scene);
  applyTriangles(tuft, positions, normals);
  const material = flatMaterial(scene, 'grass', '#ffffff');
  material.backFaceCulling = false;
  tuft.material = material;
  tuft.receiveShadows = true;

  const matrices = new Float32Array(TUFT_COUNT * 16);
  const colors = new Float32Array(TUFT_COUNT * 4);
  for (let i = 0; i < TUFT_COUNT; i++) {
    let x: number;
    let z: number;
    do {
      x = (random() - 0.5) * (MAP_SIZE - 1);
      z = (random() - 0.5) * (MAP_SIZE - 1);
    } while (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 0.8);
    const scale = 0.7 + random() * 0.8;
    Matrix.Compose(
      new Vector3(scale, scale, scale),
      Quaternion.RotationAxis(Vector3.Up(), random() * Math.PI * 2),
      new Vector3(x, terrain.heightAt(x, z), z),
    ).copyToArray(matrices, i * 16);
    const shade = TUFT_SHADES[Math.floor(random() * TUFT_SHADES.length)];
    colors.set([shade.r, shade.g, shade.b, 1], i * 4);
  }
  tuft.thinInstanceSetBuffer('matrix', matrices, 16, false);
  tuft.thinInstanceSetBuffer('color', colors, 4, true);

  const original = matrices.slice();
  return (roads) => {
    for (let i = 0; i < TUFT_COUNT; i++) {
      const x = original[i * 16 + 12];
      const z = original[i * 16 + 14];
      // Une matrice nulle rend la touffe invisible.
      if (roadAt(roads, x, z, 0.35)) matrices.fill(0, i * 16, i * 16 + 16);
      else {
        matrices.set(original.subarray(i * 16, i * 16 + 16), i * 16);
        matrices[i * 16 + 13] = terrain.heightAt(x, z);
      }
    }
    tuft.thinInstanceBufferUpdated('matrix');
  };
}

/** Forêt dense autour de la carte, pour masquer son bord. */
function plantDecor(terrain: Terrain, rivers: readonly River[], random: () => number): PlantedTree[] {
  const half = MAP_SIZE / 2;
  const reach = half + MARGIN - 4;
  const trees: PlantedTree[] = [];
  while (trees.length < DECOR_TREES) {
    const x = (random() * 2 - 1) * reach;
    const z = (random() * 2 - 1) * reach;
    if (Math.max(Math.abs(x), Math.abs(z)) < half + 1) continue;
    if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 2) continue;
    if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 6)) continue;
    // Enfoncés davantage : le sol du décor est moins précis que sa forme théorique.
    trees.push({ x, z, scale: 0.9 + random() * 0.8, y: terrain.shape(x, z) - 0.5, decor: true });
  }
  return trees;
}

export interface MapView {
  forest: Forest;
  /** Met le sol et l'herbe à jour après des travaux sur le terrain. */
  reshape(roads: readonly Road[]): void;
}

export function createMap(scene: Scene, { seed, terrain, rivers, trees }: World, shadows: ShadowGenerator): MapView {
  const random = seededRandom(seed + 1);
  const ground = createGround(scene, terrain.triangles, rivers, random);
  createGround(scene, terrain.surroundings, rivers, random);
  const reshapeGrass = createGrass(scene, terrain, rivers, random);
  const inside = trees.map((tree) => ({ ...tree, y: terrain.heightAt(tree.x, tree.z), decor: false }));
  const forest = createTrees(scene, [...inside, ...plantDecor(terrain, rivers, random)], shadows);
  return {
    forest,
    reshape(roads) {
      refreshGround(ground, terrain.triangles);
      reshapeGrass(roads);
    },
  };
}
