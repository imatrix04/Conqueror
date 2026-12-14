import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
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
const PINE_COLORS = ['#2f7040', '#3d8245', '#25603f'];
/** Feuillus : deux verts tendres, et de rares têtes dorées. */
const LEAF_COLORS = ['#5f9c3a', '#7dab3b', '#d09a35'];

export interface PlantedTree extends Tree {
  /** Hauteur du sol au pied de l'arbre. */
  y: number;
  /** Les arbres du décor, hors de la carte, ne projettent pas d'ombre. */
  decor: boolean;
}

export interface Forest {
  /** Rend transparents les arbres entre la caméra et le point regardé. */
  update(camera: Point3, target: Point3, dt: number): void;
  /** Après des travaux : abat ou replante les arbres et les repose sur le sol. */
  reshape(cleared: (index: number) => boolean, height: (tree: Tree) => number): void;
  /** Secoue un arbre qui vient de recevoir un coup. */
  shake(index: number): void;
  /** Fait basculer une copie de l'arbre, à l'opposé de `away`. */
  fell(index: number, away: number): void;
}

/** Houppier rond : quelques boules à facettes fusionnées. */
function createCrown(scene: Scene, name: string, material: StandardMaterial): Mesh {
  const blobs = [
    { size: 2.1, x: 0, y: 1.8, z: 0 },
    { size: 1.45, x: 0.62, y: 1.45, z: 0.2 },
    { size: 1.35, x: -0.55, y: 1.55, z: -0.35 },
    { size: 1.4, x: -0.1, y: 2.6, z: 0.15 },
  ];
  const spheres = blobs.map(({ size, x, y, z }, i) => {
    const sphere = CreateIcoSphere('blob', { radius: size / 2, subdivisions: 2, flat: true }, scene);
    sphere.position.set(x, y, z);
    // Un peu aplaties, pour ne pas ressembler à des billes.
    sphere.scaling.y = 0.82;
    sphere.rotation.y = i * 1.3;
    return sphere;
  });
  const crown = Mesh.MergeMeshes(spheres, true)!;
  crown.name = name;
  crown.material = material;
  return crown;
}

/** Valeur entre 0 et 1, toujours la même pour un même endroit. */
const chance = (x: number, z: number) => Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;

/** Quel feuillage pour cet arbre : les feuillus poussent en bosquets. */
function foliageOf({ x, z }: Tree): number {
  const grove = Math.sin(x / 13) + Math.cos(z / 11) + Math.sin((x + z) / 23);
  const roll = chance(x, z);
  if (grove < 0.7) return Math.floor(roll * PINE_COLORS.length);
  return PINE_COLORS.length + (roll > 0.9 ? 2 : roll > 0.45 ? 1 : 0);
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
  // Des modèles (un tronc, quelques feuillages) réutilisés pour chaque arbre.
  const trunk = CreateCylinder('trunk', { height: 1.2, diameterTop: 0.32, diameterBottom: 0.55, tessellation: 6 }, scene);
  trunk.position.y = 0.6;
  trunk.bakeCurrentTransformIntoVertices();
  facet(trunk, flatMaterial(scene, 'bark', '#7a5232'));

  const foliages = [
    ...PINE_COLORS.map((color, i) => createFoliage(scene, `pine${i}`, flatMaterial(scene, `needles${i}`, color))),
    ...LEAF_COLORS.map((color, i) => createCrown(scene, `crown${i}`, flatMaterial(scene, `leaves${i}`, color))),
  ];
  const sources = [trunk, ...foliages];
  for (const source of sources) {
    source.isVisible = false;
    // Un arbre transparent ne montre que ses faces avant, sans mélange confus.
    (source.material as StandardMaterial).needDepthPrePass = true;
  }
  // Un arbre devenu transparent garde son ombre.
  shadows.transparencyShadow = true;

  const planted = trees.map((tree, i) => {
    const models = [trunk, foliages[foliageOf(tree)]];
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
    return { tree, models, parts, occluder, decor: tree.decor, cleared: false };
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

  /** Remplace la copie transparente d'un arbre par ses instances. */
  const restore = (i: number) => {
    for (const mesh of ghosts.get(i) ?? []) {
      shadows.removeShadowCaster(mesh);
      mesh.dispose();
    }
    ghosts.delete(i);
    for (const part of planted[i].parts) part.isVisible = !planted[i].cleared;
  };

  const shaking = new Map<number, number>();
  const falling: { meshes: Mesh[]; time: number }[] = [];
  const tilt = (i: number, angle: number) => {
    for (const part of planted[i].parts) {
      part.unfreezeWorldMatrix();
      part.rotation.z = angle;
      part.freezeWorldMatrix();
    }
    for (const ghost of ghosts.get(i) ?? []) ghost.rotation.z = angle;
  };

  const animate = (dt: number) => {
    for (const [i, time] of shaking) {
      const left = time - dt;
      tilt(i, left > 0 ? Math.sin(left * 40) * left * 0.25 : 0);
      if (left > 0) shaking.set(i, left);
      else shaking.delete(i);
    }
    for (let k = falling.length - 1; k >= 0; k--) {
      const tree = falling[k];
      tree.time += dt;
      // De plus en plus vite, jusqu'à toucher le sol.
      const angle = Math.min(1, tree.time / 0.9) ** 2 * 1.5;
      for (const mesh of tree.meshes) mesh.rotation.x = angle;
      if (tree.time < 1.3) continue;
      for (const mesh of tree.meshes) {
        shadows.removeShadowCaster(mesh);
        mesh.dispose();
      }
      falling.splice(k, 1);
    }
  };

  return {
    shake(index) {
      shaking.set(index, 0.35);
    },
    fell(index, away) {
      const { models, parts } = planted[index];
      const meshes = models.map((source, i) => {
        const copy = source.clone(`falling-${parts[i].name}`);
        copy.makeGeometryUnique();
        copy.position.copyFrom(parts[i].position);
        copy.scaling.copyFrom(parts[i].scaling);
        copy.rotation.set(0, away, 0);
        copy.isVisible = true;
        shadows.addShadowCaster(copy);
        return copy;
      });
      falling.push({ meshes, time: 0 });
    },
    reshape(cleared, height) {
      planted.forEach((entry, i) => {
        if (entry.decor) return;
        const gone = cleared(i);
        const y = height(entry.tree);
        if (gone === entry.cleared && Math.abs(y - entry.tree.y) < 0.001) return;
        entry.cleared = gone;
        entry.tree.y = y;
        entry.occluder.top = y + entry.tree.scale * TREE_HEIGHT * 3.9;
        for (const part of entry.parts) {
          part.unfreezeWorldMatrix();
          part.position.y = y - 0.1;
          part.freezeWorldMatrix();
          if (gone) shadows.removeShadowCaster(part);
          else shadows.addShadowCaster(part);
        }
        restore(i);
      });
    },
    update(camera, target, dt) {
      animate(dt);
      const step = dt * 4;
      planted.forEach(({ models, parts, occluder, decor, cleared }, i) => {
        if (cleared) return;
        const hidden = hides(occluder, camera, target);
        let ghost = ghosts.get(i);
        if (!ghost) {
          if (!hidden) return;
          ghost = ghostOf(parts, models, decor);
          ghosts.set(i, ghost);
        }
        const opacity = Math.max(FADED, Math.min(1, ghost[0].visibility + (hidden ? -step : step)));
        for (const mesh of ghost) mesh.visibility = opacity;
        if (opacity === 1) restore(i);
      });
    },
  };
}
