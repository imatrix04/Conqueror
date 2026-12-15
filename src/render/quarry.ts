import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface QuarryView {
  id: number;
  points: RoadPoint[];
  /** Vrai s'il y a un mineur : le treuil tourne. */
  running: boolean;
}

export interface QuarryLayer {
  show(quarries: readonly QuarryView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
  /** Fait tourner le treuil des carrières en activité. */
  update(dt: number): void;
}

/** Tours par seconde de la roue du treuil. */
const TURN_SPEED = 0.6;

/**
 * Carrière : un front de taille en gradins, un abri de poutres au toit de planches,
 * un treuil à roue qui monte les blocs, des blocs taillés empilés, une brouette et une pioche.
 */
export function createQuarryLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): QuarryLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `quarry-${name}`, hex);
  const timber = paint('timber', '#5e3d25');
  const roof = paint('roof', '#7a5a3a');
  const roofEdge = paint('roofEdge', '#4c3220');
  const floor = paint('floor', '#b8b0a0');
  const wall = [paint('wallA', '#8c8a84'), paint('wallB', '#7b7973'), paint('wallC', '#9a978f')];
  const block = [paint('blockA', '#b9b5aa'), paint('blockB', '#a8a49a')];
  const rough = paint('rough', '#6f6d68');
  const rope = paint('rope', '#c9ae78');
  const steel = paint('steel', '#c3cad2');
  const steelDark = paint('steelDark', '#6c737b');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  interface Built {
    root: TransformNode;
    wheel: TransformNode;
  }

  const build = (points: RoadPoint[], ghost?: StandardMaterial): Built => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('quarry', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade (+z local) regarde vers le second point.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    const shell = createParts(scene);
    const { box, cylinder, add } = shell;

    // Dalle de pierre et front de taille au fond : trois gradins de blocs bruts.
    add(box(6.6, 0.16, 4.6), floor, 0, 0.08, 0);
    for (let step = 0; step < 3; step++) {
      for (let i = 0; i < 6 - step; i++) {
        add(box(1.05, 0.9, 1.0 - step * 0.2), wall[(i + step) % 3], -2.6 + step * 0.5 + i * 1.04, 0.6 + step * 0.9, -2.0 + step * 0.18);
      }
    }
    // Abri : quatre poteaux, une traverse et un toit à un pan, côté façade.
    for (const [px, pz] of [[-3.1, 0.4], [3.1, 0.4], [-3.1, 2.1], [3.1, 2.1]]) add(box(0.28, 2.9, 0.28), timber, px, 1.55, pz);
    add(box(6.9, 0.2, 0.26), timber, 0, 3.0, 0.4);
    add(box(6.9, 0.2, 0.26), timber, 0, 3.0, 2.1);
    const slope = add(box(7.2, 0.14, 2.3), roof, 0, 3.22, 1.25);
    slope.rotation.x = 0.1;
    add(box(7.3, 0.1, 0.12), roofEdge, 0, 3.12, 2.4).rotation.x = 0.1;

    // Blocs taillés empilés, sur le côté, et un bloc en cours de taille au milieu.
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 3 - layer; i++) {
        add(box(1.1, 0.46, 0.7), block[(i + layer) % 2], 2.0 - layer * 0.55 + i * 1.1 - 0.5, 0.39 + layer * 0.47, 1.35);
      }
    }
    add(box(1.2, 0.8, 0.9), rough, -1.7, 0.56, 1.3);
    add(box(0.07, 0.07, 0.95), timber, -1.2, 1.12, 1.6).rotation.set(0.5, 0.3, 0);
    add(box(0.22, 0.07, 0.07), steel, -1.28, 1.34, 1.98).rotation.set(0.5, 0.3, 0.2);
    // Brouette chargée de pierre.
    add(box(0.8, 0.22, 0.6), timber, 0.1, 0.45, 2.7);
    add(box(0.5, 0.3, 0.4), rough, 0.1, 0.66, 2.7);
    add(cylinder(0.08, 0.46, 0.46, 10), timber, 0.6, 0.28, 2.7).rotation.z = Math.PI / 2;

    // Potence du treuil, au bord du front de taille ; le tambour est ajouté à part.
    add(box(0.22, 2.6, 0.22), timber, -2.7, 1.4, -1.2);
    add(box(0.22, 2.6, 0.22), timber, -0.7, 1.4, -1.2);
    add(box(2.2, 0.2, 0.22), timber, -1.7, 2.7, -1.2);
    add(cylinder(1.3, 0.04, 0.04, 6), rope, -1.7, 1.9, -1.2);
    add(box(0.5, 0.4, 0.5), rough, -1.7, 1.15, -1.2);
    shell.merge(shadows, root, ghost);

    // La roue du treuil : jante, rayons et moyeu, sur un axe dirigé le long de la façade.
    const wheel = new TransformNode('wheel', scene);
    wheel.parent = root;
    wheel.position.set(-1.7, 2.3, -1.2);
    const disc = createParts(scene);
    disc.add(disc.cylinder(0.12, 0.9, 0.9, 16), steelDark, 0, 0, 0).rotation.z = Math.PI / 2;
    disc.add(disc.cylinder(0.14, 0.5, 0.5, 12), timber, 0, 0, 0).rotation.z = Math.PI / 2;
    for (let k = 0; k < 6; k++) {
      const angle = (k * Math.PI) / 6;
      disc.add(disc.box(0.1, 0.07, 0.95), timber, 0, 0, 0).rotation.x = angle;
    }
    disc.merge(shadows, wheel, ghost);
    return { root, wheel };
  };

  let built: { id: number; node: Built; running: boolean }[] = [];
  let shown = '';
  let ghost: Built | undefined;
  const remove = ({ root }: Built) => {
    for (const mesh of root.getChildMeshes()) shadows.removeShadowCaster(mesh);
    root.dispose();
  };

  return {
    show(quarries) {
      // La hauteur du sol compte : des travaux voisins peuvent la changer.
      const key = quarries.map(({ id, points }) => `${id}:${points.join()}:${terrain.heightAt(points[0][0], points[0][1]).toFixed(2)}`).join(';');
      if (key !== shown) {
        shown = key;
        built.forEach(({ node }) => remove(node));
        built = quarries.map((q) => ({ id: q.id, node: build(q.points), running: q.running }));
      }
      for (const entry of built) entry.running = quarries.find((q) => q.id === entry.id)?.running ?? false;
    },
    preview(points, blocked) {
      if (ghost) remove(ghost);
      ghost = points ? build(points, blocked ? taken : free) : undefined;
    },
    update(dt) {
      for (const { node, running } of built) if (running) node.wheel.rotation.x -= dt * TURN_SPEED * Math.PI * 2;
    },
  };
}
