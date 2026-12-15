// La petite végétation et les cailloux : un seul modèle de chaque, dessiné des
// milliers de fois. Rien de tout cela ne gêne le passage.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { MAP_SIZE } from '../game/core';
import { riverDistance, RIVER_HALF_WIDTH, type River } from '../game/rivers';
import { roadAt, type Road } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { settings } from '../settings';
import { applyTriangles, flatMaterial } from './lowpoly';

interface Spot {
  x: number;
  z: number;
  size: Vector3;
  /** Enfoncement dans le sol. */
  sink: number;
  color: Color3;
}

/** Brins en éventail : normales vers le haut, éclairés comme le sol des deux côtés. */
function blades(scene: Scene, name: string, heights: number[], spread: number, width: number): Mesh {
  const positions: number[] = [];
  heights.forEach((height, i) => {
    const angle = (i / heights.length) * Math.PI * 2;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    positions.push(
      dx * 0.05 - dz * width, 0, dz * 0.05 + dx * width,
      dx * 0.05 + dz * width, 0, dz * 0.05 - dx * width,
      dx * spread, height, dz * spread,
    );
  });
  const mesh = new Mesh(name, scene);
  applyTriangles(mesh, positions, positions.map((_, i) => (i % 3 === 1 ? 1 : 0)));
  return mesh;
}

/** Trois petites corolles plates, à des hauteurs différentes. */
function blossoms(scene: Scene): Mesh {
  const positions: number[] = [];
  for (const [x, y, z] of [[0, 0.3, 0], [0.22, 0.22, 0.12], [-0.1, 0.25, -0.2]]) {
    for (let k = 0; k < 5; k++) {
      const [a, b] = [(k / 5) * Math.PI * 2, ((k + 1) / 5) * Math.PI * 2];
      positions.push(x, y + 0.03, z, x + Math.cos(a) * 0.09, y, z + Math.sin(a) * 0.09, x + Math.cos(b) * 0.09, y, z + Math.sin(b) * 0.09);
    }
  }
  const mesh = new Mesh('blossoms', scene);
  applyTriangles(mesh, positions, positions.map((_, i) => (i % 3 === 1 ? 1 : 0)));
  return mesh;
}

/** Renvoie de quoi retirer le décor des routes et le reposer sur le sol après des travaux. */
export function createDecor(
  scene: Scene,
  terrain: Terrain,
  rivers: readonly River[],
  shadows: ShadowGenerator,
  random: () => number,
): (roads: readonly Road[]) => void {
  const hex = (list: string[]) => list.map((h) => Color3.FromHexString(h));
  const any = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const between = (min: number, max: number) => min + random() * (max - min);

  /** Un point au hasard dont la distance à l'eau est dans l'intervalle. */
  const somewhere = (nearest: number, farthest = Infinity): [number, number] => {
    for (;;) {
      const x = (random() - 0.5) * (MAP_SIZE - 1);
      const z = (random() - 0.5) * (MAP_SIZE - 1);
      const water = riverDistance(rivers, x, z) - RIVER_HALF_WIDTH;
      if (water >= nearest && water <= farthest) return [x, z];
    }
  };

  const layers: { mesh: Mesh; spots: Spot[]; matrices: Float32Array }[] = [];
  const scatter = (mesh: Mesh, spots: Spot[], cast = false) => {
    const material = flatMaterial(scene, mesh.name, '#ffffff');
    material.backFaceCulling = false;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.alwaysSelectAsActiveMesh = true;
    if (cast) shadows.addShadowCaster(mesh);

    const matrices = new Float32Array(spots.length * 16);
    const colors = new Float32Array(spots.length * 4);
    spots.forEach(({ x, z, size, sink, color }, i) => {
      const turn = Quaternion.RotationAxis(Vector3.Up(), random() * Math.PI * 2);
      Matrix.Compose(size, turn, new Vector3(x, terrain.heightAt(x, z) - sink, z)).copyToArray(matrices, i * 16);
      colors.set([color.r, color.g, color.b, 1], i * 4);
    });
    mesh.thinInstanceSetBuffer('matrix', matrices.slice(), 16, false);
    mesh.thinInstanceSetBuffer('color', colors, 4, true);
    layers.push({ mesh, spots, matrices });
  };

  const uniform = (scale: number) => new Vector3(scale, scale, scale);

  // Mode patate : moitié moins d'herbe et de buissons.
  const density = settings.lowResolution ? 0.5 : 1;

  // Herbe.
  const grass = hex(['#5f9a3c', '#74ad45', '#8abd4f', '#a9c653']);
  scatter(
    blades(scene, 'tuft', [0.42, 0.28, 0.4, 0.26, 0.36], 0.2, 0.06),
    Array.from({ length: Math.round(10400 * density) }, () => {
      const [x, z] = somewhere(0.8);
      return { x, z, size: uniform(between(0.7, 1.5)), sink: 0, color: any(grass) };
    }),
  );

  // Fleurs en massifs, d'une seule couleur par massif.
  const petals = hex(['#f4f1e4', '#f6cd3a', '#e8675a', '#a98be0', '#f19ac0']);
  const flowers: Spot[] = [];
  for (let patch = 0; patch < 170; patch++) {
    const [px, pz] = somewhere(2);
    const color = any(petals);
    for (let i = 0; i < 9; i++) {
      const [x, z] = [px + between(-1.6, 1.6), pz + between(-1.6, 1.6)];
      if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1) continue;
      flowers.push({ x, z, size: uniform(between(0.7, 1.2)), sink: 0, color });
    }
  }
  scatter(blossoms(scene), flowers);
  scatter(
    blades(scene, 'stems', [0.32, 0.22, 0.27], 0.12, 0.02),
    flowers.map((spot) => ({ ...spot, color: grass[0] })),
  );

  // Buissons : des boules de feuilles de trois tailles, isolés, en haies, ou en fourrés.
  const leaves = hex(['#3f7d38', '#4f8c3a', '#689c3e', '#57873a', '#7aa545']);
  const bush = Mesh.MergeMeshes(
    [
      [0.42, 0, 0.2, 0],
      [0.3, 0.38, 0.12, 0.1],
      [0.28, -0.3, 0.14, -0.22],
    ].map(([radius, x, y, z]) => {
      const blob = CreateIcoSphere('blob', { radius, subdivisions: 2, flat: true }, scene);
      blob.position.set(x, y, z);
      return blob;
    }),
    true,
  )!;
  bush.name = 'bush';
  const bushes: Spot[] = [];
  const shrub = (x: number, z: number, scale: number, color: Color3) =>
    bushes.push({ x, z, size: new Vector3(scale * between(0.9, 1.3), scale * between(0.85, 1.15), scale * between(0.9, 1.3)), sink: 0.06, color });
  // Buissons isolés, plus gros que les touffes pour se voir de loin.
  for (let i = 0; i < 700 * density; i++) {
    const [x, z] = somewhere(1.4);
    shrub(x, z, between(0.9, 1.7), any(leaves));
  }
  // Fourrés : un buisson au centre, d'autres plus petits autour, de la même teinte.
  const clusters = Math.round(130 * density);
  for (let cluster = 0; cluster < clusters; cluster++) {
    const [px, pz] = somewhere(2);
    const color = any(leaves);
    shrub(px, pz, between(1.4, 2.0), color);
    for (let i = 0; i < 2 + Math.floor(random() * 4); i++) {
      const [x, z] = [px + between(-1.6, 1.6), pz + between(-1.6, 1.6)];
      if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1.2) continue;
      shrub(x, z, between(0.7, 1.3), color);
    }
  }
  // Haies sauvages : une ligne de buissons serrés qui court dans le pré.
  const hedges = Math.round(28 * density);
  for (let hedge = 0; hedge < hedges; hedge++) {
    const [sx, sz] = somewhere(3);
    const angle = random() * Math.PI * 2;
    const color = any(leaves);
    for (let i = 0; i < 4 + Math.floor(random() * 6); i++) {
      const [x, z] = [sx + Math.cos(angle) * i * 0.95, sz + Math.sin(angle) * i * 0.95];
      if (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH + 1.2) break;
      shrub(x, z, between(1.0, 1.4), color);
    }
  }
  scatter(bush, bushes, true);

  // Baies sur quelques buissons : de petites boules rouges, bleues ou jaunes sur le dessus.
  const berryColors = hex(['#d6453a', '#3f5fb0', '#f0c43a', '#c43a7d']);
  const berryBush = Mesh.MergeMeshes(
    [[0.2, 0.46, 0.2], [-0.24, 0.4, 0.1], [0.05, 0.52, -0.22], [0.3, 0.3, -0.12], [-0.12, 0.34, -0.3], [-0.3, 0.26, 0.26]].map(([x, y, z]) => {
      const berry = CreateIcoSphere('berry', { radius: 0.06, subdivisions: 1, flat: true }, scene);
      berry.position.set(x, y, z);
      return berry;
    }),
    true,
  )!;
  berryBush.name = 'berries';
  scatter(
    berryBush,
    bushes.filter((_, i) => i % 4 === 0).map((spot) => ({ ...spot, color: any(berryColors) })),
  );

  // Cailloux : dans les prés, et serrés le long des berges.
  const stones = hex(['#9c9a92', '#85847e', '#b1aca0']);
  const rock = CreateIcoSphere('rock', { radius: 0.3, subdivisions: 1, flat: true }, scene);
  scatter(
    rock,
    Array.from({ length: 900 }, (_, i) => {
      const [x, z] = i < 450 ? somewhere(2) : somewhere(0.1, 1.1);
      const scale = between(0.35, i % 17 === 0 ? 1.6 : 0.9);
      const size = new Vector3(scale * between(0.8, 1.4), scale * between(0.5, 0.9), scale);
      return { x, z, size, sink: 0.04, color: any(stones) };
    }),
    true,
  );

  // Roseaux au ras de l'eau, par touffes.
  const reeds = hex(['#7f9a3e', '#97a747', '#b3a352']);
  const clumps: Spot[] = [];
  for (let clump = 0; clump < 240; clump++) {
    const [px, pz] = somewhere(-0.1, 0.5);
    for (let i = 0; i < 4; i++) {
      const [x, z] = [px + between(-0.6, 0.6), pz + between(-0.6, 0.6)];
      clumps.push({ x, z, size: uniform(between(0.8, 1.3)), sink: 0.05, color: any(reeds) });
    }
  }
  scatter(blades(scene, 'reeds', [1.1, 0.75, 0.95, 0.65], 0.16, 0.035), clumps);

  return (roads) => {
    for (const { mesh, spots, matrices } of layers) {
      const next = matrices.slice();
      spots.forEach(({ x, z, sink }, i) => {
        // Une matrice nulle rend l'élément invisible.
        if (roadAt(roads, x, z, 0.35)) next.fill(0, i * 16, i * 16 + 16);
        else next[i * 16 + 13] = terrain.heightAt(x, z) - sink;
      });
      mesh.thinInstanceSetBuffer('matrix', next, 16, false);
    }
  };
}
