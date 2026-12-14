import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Tree } from '../game/trees';
import { facet, flatMaterial } from './lowpoly';
import { hides, type Occluder, type Point3 } from './occlusion';

/** Étirement en hauteur : les arbres dominent nettement les personnages. */
const TREE_HEIGHT = 1.9;
const TREE_WIDTH = 1.15;
/** Opacité d'un arbre qui cache le personnage. */
const FADED = 0.22;
const FOLIAGE_COLORS = ['#2f7040', '#3d8245', '#25603f'];

export interface PlantedTree extends Tree {
  /** Hauteur du sol au pied de l'arbre. */
  y: number;
  /** Les arbres du décor, hors de la carte, ne projettent pas d'ombre. */
  decor: boolean;
}

export interface Forest {
  /** Rend transparents les arbres entre la caméra et le point regardé. */
  update(camera: Point3, target: Point3, dt: number): void;
}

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

export function createTrees(scene: Scene, trees: readonly PlantedTree[], shadows: ShadowGenerator): Forest {
  // Des modèles (un tronc, trois teintes de feuillage) réutilisés pour chaque arbre.
  const trunk = CreateCylinder('trunk', { height: 1.2, diameterTop: 0.32, diameterBottom: 0.55, tessellation: 6 }, scene);
  trunk.position.y = 0.6;
  trunk.bakeCurrentTransformIntoVertices();
  facet(trunk, flatMaterial(scene, 'bark', '#7a5232'));

  const foliages = FOLIAGE_COLORS.map((color, i) =>
    createFoliage(scene, `foliage${i}`, flatMaterial(scene, `leaves${i}`, color)),
  );
  const sources = [trunk, ...foliages];
  for (const source of sources) {
    source.isVisible = false;
    // Un arbre transparent ne montre que ses faces avant, sans mélange confus.
    (source.material as StandardMaterial).needDepthPrePass = true;
  }
  // Un arbre devenu transparent garde son ombre.
  shadows.transparencyShadow = true;

  const planted = trees.map((tree, i) => {
    const models = [trunk, foliages[i % foliages.length]];
    const parts = models.map((source) => {
      const part = source.createInstance(`${source.name}-${i}`);
      // Un peu enfoncé pour ne pas flotter sur les pentes.
      part.position.set(tree.x, tree.y - 0.1, tree.z);
      part.scaling.set(tree.scale * TREE_WIDTH, tree.scale * TREE_HEIGHT, tree.scale * TREE_WIDTH);
      // Chaque arbre est tourné différemment pour casser la répétition.
      part.rotation.y = i * 2.4;
      part.freezeWorldMatrix();
      if (!tree.decor) shadows.addShadowCaster(part);
      return part;
    });
    const occluder: Occluder = {
      x: tree.x,
      z: tree.z,
      radius: tree.scale * TREE_WIDTH * 1.15 + 0.3,
      top: tree.y + tree.scale * TREE_HEIGHT * 3.9,
    };
    return { models, parts, occluder, decor: tree.decor };
  });

  // Une instance ne peut pas être transparente à elle seule : on la remplace
  // le temps nécessaire par une copie dont on règle l'opacité.
  const ghosts = new Map<number, Mesh[]>();
  const ghostOf = (parts: InstancedMesh[], models: Mesh[], decor: boolean) =>
    models.map((source, i) => {
      const ghost = source.clone(`ghost-${parts[i].name}`);
      ghost.makeGeometryUnique();
      ghost.position.copyFrom(parts[i].position);
      ghost.rotation.copyFrom(parts[i].rotation);
      ghost.scaling.copyFrom(parts[i].scaling);
      ghost.isVisible = true;
      parts[i].isVisible = false;
      if (!decor) shadows.addShadowCaster(ghost);
      return ghost;
    });

  return {
    update(camera, target, dt) {
      const step = dt * 4;
      planted.forEach(({ models, parts, occluder, decor }, i) => {
        const hidden = hides(occluder, camera, target);
        let ghost = ghosts.get(i);
        if (!ghost) {
          if (!hidden) return;
          ghost = ghostOf(parts, models, decor);
          ghosts.set(i, ghost);
        }
        const opacity = Math.max(FADED, Math.min(1, ghost[0].visibility + (hidden ? -step : step)));
        for (const mesh of ghost) mesh.visibility = opacity;
        if (opacity === 1) {
          for (const mesh of ghost) {
            shadows.removeShadowCaster(mesh);
            mesh.dispose();
          }
          for (const part of parts) part.isVisible = true;
          ghosts.delete(i);
        }
      });
    },
  };
}
