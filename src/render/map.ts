import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { MAP_SIZE, MARGIN, seededRandom } from '../game/core';
import { riverDistance, RIVER_HALF_WIDTH, WATER_LEVEL, type River } from '../game/rivers';
import type { Road } from '../game/roads';
import { onMountain, type Mountain } from '../game/rocks';
import { createNoise, type Terrain, type Triangle } from '../game/terrain';
import type { World } from '../game/world';
import { applyTriangles, flatMaterial } from './lowpoly';
import { createDecor } from './decor';
import { createTrees, type Forest, type PlantedTree } from './trees';

const DECOR_TREES = 1500;
const hex = (list: string[]) => list.map((h) => Color3.FromHexString(h));
/** Du creux à la butte : herbe grasse, puis herbe fraîche, et prés dorés. */
const LUSH_SHADES = hex(['#4a8238', '#55903a', '#629d3d', '#70aa42']);
const GRASS_SHADES = hex(['#5d9a3c', '#6fa843', '#80b449', '#93c052']);
const MEADOW_SHADES = hex(['#8aac42', '#9cb847', '#b0c24e', '#c2c958']);
/** Sol de sous-bois, au pied des arbres. */
const FOREST_SHADES = hex(['#3f6c32', '#487634', '#527f36']);
const SLOPE_SHADES = hex(['#7d8a45', '#8b8a50']);
/** Cœur d'une montagne : roche nue. */
const ROCK_SHADES = hex(['#8c8a84', '#9a978f', '#a8a59b', '#b6b2a6']);
const SAND_SHADES = hex(['#dcc483', '#d2b876']);
const WET_SAND_SHADE = Color3.FromHexString('#ab925f');
const RIVER_BED_SHADE = Color3.FromHexString('#6f6a4c');

/** Couleur de chaque triangle du sol, selon l'eau, les arbres, la pente et la hauteur. */
function createPalette(rivers: readonly River[], trees: readonly PlantedTree[], mountains: readonly Mountain[], random: () => number) {
  const noise = createNoise(random);
  // Les arbres rangés par cases, pour retrouver vite les voisins d'un point.
  const cell = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  const woods = new Map<string, PlantedTree[]>();
  for (const tree of trees) {
    const key = cell(tree.x, tree.z);
    woods.set(key, [...(woods.get(key) ?? []), tree]);
  }
  const shaded = (x: number, z: number) => {
    let count = 0;
    for (const dx of [-4, 0, 4]) {
      for (const dz of [-4, 0, 4]) {
        for (const tree of woods.get(cell(x + dx, z + dz)) ?? []) {
          if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < (2.4 * tree.scale) ** 2) count++;
        }
      }
    }
    return count;
  };
  const pick = (shades: Color3[], level: number) => shades[Math.max(0, Math.min(shades.length - 1, Math.floor(level * shades.length)))];

  return ([a, b, c]: Triangle): Color3 => {
    const x = (a[0] + b[0] + c[0]) / 3;
    const y = (a[1] + b[1] + c[1]) / 3;
    const z = (a[2] + b[2] + c[2]) / 3;
    const grain = random();
    const water = riverDistance(rivers, x, z);
    if (water < RIVER_HALF_WIDTH + 1.4 && y < -0.02) {
      if (y < WATER_LEVEL - 0.35) return RIVER_BED_SHADE;
      return y < WATER_LEVEL + 0.08 ? WET_SAND_SHADE : pick(SAND_SHADES, grain);
    }
    if (onMountain(mountains, x, z)) return pick(ROCK_SHADES, grain);
    if (shaded(x, z) > 0) return pick(FOREST_SHADES, grain);
    // Pente : la composante verticale de la normale du triangle.
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const up = uz * vx - ux * vz;
    if (Math.abs(up) / (Math.hypot(uy * vz - uz * vy, up, ux * vy - uy * vx) || 1) < 0.86) return pick(SLOPE_SHADES, grain);
    // De grandes plaques, plutôt qu'un damier de triangles tirés au hasard.
    const region = noise(x / 19, z / 19) + (noise(x / 5, z / 5) - 0.5) * 0.25;
    const shades = region < 0.4 ? LUSH_SHADES : region > 0.62 ? MEADOW_SHADES : GRASS_SHADES;
    return pick(shades, (y + 1.5) / 4 + (grain - 0.5) * 0.22);
  };
}

/** Sol facetté, une couleur par triangle. */
function createGround(scene: Scene, triangles: readonly Triangle[], shadeOf: (triangle: Triangle) => Color3): Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const triangle of triangles) {
    const shade = shadeOf(triangle);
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

export function createMap(scene: Scene, { seed, terrain, rivers, trees, mountains }: World, shadows: ShadowGenerator): MapView {
  const random = seededRandom(seed + 1);
  const inside = trees.map((tree) => ({ ...tree, y: terrain.heightAt(tree.x, tree.z), decor: false }));
  const planted = [...inside, ...plantDecor(terrain, rivers, random)];
  const shadeOf = createPalette(rivers, planted, mountains, random);
  const ground = createGround(scene, terrain.triangles, shadeOf);
  createGround(scene, terrain.surroundings, shadeOf);
  const reshapeDecor = createDecor(scene, terrain, rivers, shadows, random);
  const forest = createTrees(scene, planted, shadows);
  return {
    forest,
    reshape(roads) {
      refreshGround(ground, terrain.triangles);
      reshapeDecor(roads);
    },
  };
}
