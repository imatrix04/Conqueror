import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '../game/terrain';
import type { Tree } from '../game/world';
import { facet, flatMaterial } from './lowpoly';

const FOLIAGE_COLORS = ['#2f7040', '#3d8245', '#25603f'];

/** Trois cônes à sept pans, chacun tourné, fusionnés en un seul maillage. */
function createFoliage(scene: Scene, name: string, material: StandardMaterial): Mesh {
  const tiers = [
    { diameter: 2.3, height: 1.4, y: 1.6 },
    { diameter: 1.8, height: 1.3, y: 2.45 },
    { diameter: 1.25, height: 1.3, y: 3.25 },
  ];
  const cones = tiers.map(({ diameter, height, y }, i) => {
    const cone = CreateCylinder('tier', { height, diameterTop: 0, diameterBottom: diameter, tessellation: 7 }, scene);
    cone.position.y = y;
    cone.rotation.y = i * 0.45;
    return cone;
  });
  const foliage = Mesh.MergeMeshes(cones, true)!;
  foliage.name = name;
  return facet(foliage, material);
}

export function createTrees(scene: Scene, trees: readonly Tree[], terrain: Terrain, shadows: ShadowGenerator): void {
  // Des modèles (un tronc, trois teintes de feuillage) réutilisés pour chaque arbre.
  const trunk = CreateCylinder('trunk', { height: 1.2, diameterTop: 0.32, diameterBottom: 0.55, tessellation: 6 }, scene);
  trunk.position.y = 0.6;
  trunk.bakeCurrentTransformIntoVertices();
  facet(trunk, flatMaterial(scene, 'bark', '#7a5232'));

  const foliages = FOLIAGE_COLORS.map((color, i) =>
    createFoliage(scene, `foliage${i}`, flatMaterial(scene, `leaves${i}`, color)),
  );
  for (const source of [trunk, ...foliages]) source.isVisible = false;

  trees.forEach((tree, i) => {
    for (const source of [trunk, foliages[i % foliages.length]]) {
      const part = source.createInstance(`${source.name}-${i}`);
      // Un peu enfoncé pour ne pas flotter sur les pentes.
      part.position.set(tree.x, terrain.heightAt(tree.x, tree.z) - 0.1, tree.z);
      part.scaling.setAll(tree.scale);
      // Chaque arbre est tourné différemment pour casser la répétition.
      part.rotation.y = i * 2.4;
      shadows.addShadowCaster(part);
    }
  });
}
