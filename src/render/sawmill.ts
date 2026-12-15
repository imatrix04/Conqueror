import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface SawmillView {
  id: number;
  points: RoadPoint[];
  /** Vrai s'il y a un bûcheron : la scie tourne. */
  running: boolean;
}

export interface SawmillLayer {
  show(mills: readonly SawmillView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
  /** Fait tourner la scie des scieries en activité. */
  update(dt: number): void;
}

/** Tours par seconde de la lame. */
const TURN_SPEED = 2.2;

/**
 * Scierie : un long hangar de planches ouvert sur le côté, un toit à deux pans,
 * une scie circulaire sur son établi avec un tronc à débiter, des planches empilées.
 */
export function createSawmillLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): SawmillLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `sawmill-${name}`, hex);
  const timber = paint('timber', '#5e3d25');
  const boards = [paint('boardA', '#9a6b3f'), paint('boardB', '#86592f')];
  const floor = paint('floor', '#a9824f');
  const roof = paint('roof', '#6b4a30');
  const roofEdge = paint('roofEdge', '#4c3220');
  const bark = paint('bark', '#6e4a2c');
  const heart = paint('heart', '#d9b078');
  const plank = paint('plank', '#e0be86');
  const dust = paint('dust', '#e6cf9c');
  const steel = paint('steel', '#c3cad2');
  const steelDark = paint('steelDark', '#6c737b');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  interface Built {
    root: TransformNode;
    blade: TransformNode;
  }

  const build = (points: RoadPoint[], ghost?: StandardMaterial): Built => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('sawmill', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade (+z local) regarde vers le second point.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    const shell = createParts(scene);
    const { box, cylinder, add } = shell;

    // Plancher, quatre gros poteaux et une cloison de planches au fond et sur un côté.
    add(box(6.6, 0.16, 4.6), floor, 0, 0.08, 0);
    for (const [px, pz] of [[-3.15, -2.1], [3.15, -2.1], [-3.15, 2.1], [3.15, 2.1]]) add(box(0.3, 3.2, 0.3), timber, px, 1.76, pz);
    for (let i = 0; i < 11; i++) add(box(0.58, 2.5, 0.1), boards[i % 2], -3.0 + i * 0.6, 1.4, -2.15);
    for (let i = 0; i < 7; i++) add(box(0.1, 1.3, 0.58), boards[i % 2], -3.2, 0.82, -1.8 + i * 0.6);
    // Traverses qui tiennent le hangar.
    add(box(6.6, 0.22, 0.24), timber, 0, 3.1, 2.1);
    add(box(6.6, 0.22, 0.24), timber, 0, 3.1, -2.1);
    add(box(0.24, 0.22, 4.4), timber, -3.15, 3.1, 0);
    add(box(0.24, 0.22, 4.4), timber, 3.15, 3.1, 0);

    // Toit à deux pans de bardeaux, faîtière et rives.
    for (const side of [-1, 1]) {
      const slope = add(box(7.5, 0.14, 3.0), roof, 0, 3.7, side * 1.32);
      slope.rotation.x = side * 0.42;
      // Rive basse, qui déborde de la pente.
      add(box(7.6, 0.1, 0.12), roofEdge, 0, 3.7 - Math.sin(0.42) * 1.5, side * (1.32 + Math.cos(0.42) * 1.5)).rotation.x = side * 0.42;
    }
    add(box(7.6, 0.2, 0.34), roofEdge, 0, 4.27, 0);
    // Établi de sciage : un bâti, son plateau, et la place de la lame au milieu.
    add(box(5.0, 0.2, 1.0), timber, 0, 0.95, 0.5);
    for (const px of [-2.2, -0.9, 0.9, 2.2]) add(box(0.22, 0.85, 0.9), timber, px, 0.55, 0.5);
    // Le tronc à débiter, posé en travers du plateau, et quelques planches déjà sciées.
    add(cylinder(4.3, 0.62, 0.66, 8), bark, -0.4, 1.35, 0.5).rotation.z = Math.PI / 2;
    add(cylinder(0.02, 0.58, 0.58, 8), heart, 1.76, 1.35, 0.5).rotation.z = Math.PI / 2;
    for (let i = 0; i < 4; i++) add(box(1.5, 0.07, 0.34), plank, 2.0 + i * 0.01, 1.08 + i * 0.075, 0.5 + (i % 2) * 0.02);

    // Piles de planches (séparées par des liteaux) et de rondins, une souche à hacher avec sa hache.
    for (let i = 0; i < 7; i++) {
      add(box(1.9, 0.1, 0.62), plank, 2.0, 0.26 + i * 0.16, -1.3);
      for (const lx of [-0.7, 0.7]) add(box(0.1, 0.06, 0.62), timber, 2.0 + lx, 0.34 + i * 0.16, -1.3);
    }
    for (const [lx, lz, layer] of [[-2.0, -1.4, 0], [-2.0, -0.7, 0], [-2.0, -0.35, 1], [-1.9, -1.05, 1], [-2.0, -1.05, 0]]) {
      add(cylinder(2.0, 0.5, 0.5, 7), bark, lx, 0.5 + layer * 0.44, lz).rotation.z = Math.PI / 2;
    }
    add(cylinder(0.6, 0.62, 0.7, 8), bark, -2.5, 0.46, 1.65);
    add(box(0.07, 0.07, 0.9), timber, -2.5, 0.92, 1.65).rotation.set(0.3, 0.4, 0);
    add(box(0.05, 0.28, 0.2), steel, -2.62, 1.12, 1.97).rotation.set(0.3, 0.4, 0);
    // Sciure devant la scie.
    add(cylinder(0.03, 2.4, 2.4, 10), dust, 0, 0.18, 1.5);
    shell.merge(shadows, root, ghost);

    // La lame : un disque d'acier à dents, sur un axe dirigé le long de l'établi.
    const blade = new TransformNode('blade', scene);
    blade.parent = root;
    blade.position.set(0, 1.55, 0.5);
    const disc = createParts(scene);
    disc.add(disc.cylinder(0.06, 1.7, 1.7, 20), steel, 0, 0, 0).rotation.z = Math.PI / 2;
    disc.add(disc.cylinder(0.1, 0.34, 0.34, 8), steelDark, 0, 0, 0).rotation.z = Math.PI / 2;
    for (let k = 0; k < 14; k++) {
      const angle = (k * Math.PI * 2) / 14;
      disc.add(disc.box(0.07, 0.17, 0.11), steelDark, 0, Math.cos(angle) * 0.88, Math.sin(angle) * 0.88).rotation.x = angle;
    }
    disc.merge(shadows, blade, ghost);
    return { root, blade };
  };

  let built: { id: number; node: Built; running: boolean }[] = [];
  let shown = '';
  let ghost: Built | undefined;
  const remove = ({ root }: Built) => {
    for (const mesh of root.getChildMeshes()) shadows.removeShadowCaster(mesh);
    root.dispose();
  };

  return {
    show(mills) {
      // La hauteur du sol compte : des travaux voisins peuvent la changer.
      const key = mills.map(({ id, points }) => `${id}:${points.join()}:${terrain.heightAt(points[0][0], points[0][1]).toFixed(2)}`).join(';');
      if (key !== shown) {
        shown = key;
        built.forEach(({ node }) => remove(node));
        built = mills.map((m) => ({ id: m.id, node: build(m.points), running: m.running }));
      }
      for (const entry of built) entry.running = mills.find((m) => m.id === entry.id)?.running ?? false;
    },
    preview(points, blocked) {
      if (ghost) remove(ghost);
      ghost = points ? build(points, blocked ? taken : free) : undefined;
    },
    update(dt) {
      for (const { node, running } of built) if (running) node.blade.rotation.x -= dt * TURN_SPEED * Math.PI * 2;
    },
  };
}
