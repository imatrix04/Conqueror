import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface MillView {
  id: number;
  points: RoadPoint[];
  /** Vrai s'il y a un meunier : les ailes tournent. */
  running: boolean;
}

export interface MillLayer {
  show(mills: readonly MillView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
  /** Fait tourner les ailes des moulins en marche. */
  update(dt: number): void;
}

/** Étirement en hauteur de la tour, et échelle d'ensemble : la porte doit dépasser un habitant (1,8 m). */
const HEIGHT = 1.2;
const SCALE = 1.8;
/** Tours par seconde des ailes. */
const TURN_SPEED = 0.6;

/** Moulin à vent : une tour de pierre, un toit pointu en bois, et quatre ailes à claies. */
export function createMillLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): MillLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `mill-${name}`, hex);
  const stones = [paint('stone', '#9a948a'), paint('stoneLight', '#b3ad9f')];
  const plaster = paint('plaster', '#d9cdb0');
  const timber = paint('timber', '#5e3d25');
  const wood = paint('wood', '#8a5d36');
  const roof = paint('roof', '#8f3f2e');
  const cloth = paint('cloth', '#eadfc2');
  const hole = paint('hole', '#2a1c12');
  const glow = paint('glow', '#f4c56a');
  const flour = paint('flour', '#f1ead8');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  interface Built {
    root: TransformNode;
    sails: TransformNode;
  }

  const build = (points: RoadPoint[], ghost?: StandardMaterial): Built => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('mill', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade (+z local) regarde vers le second point.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    // Uniforme : les ailes tournent sans se déformer. Seule la tour est étirée.
    root.scaling.setAll(SCALE);
    const shell = new TransformNode('shell', scene);
    shell.parent = root;
    shell.scaling.y = HEIGHT;
    const body = createParts(scene);
    const { box, cylinder, add } = body;

    // Soubassement de pierre, tour crépie qui s'affine, anneau de bois au sommet.
    add(cylinder(0.5, 2.9, 3.1, 10), stones[0], 0, -0.05, 0);
    add(cylinder(3.0, 1.7, 2.5, 10), plaster, 0, 1.7, 0);
    for (const [height, radius] of [[0.9, 2.25], [1.9, 2.1], [2.8, 1.85]]) add(cylinder(0.1, radius, radius, 10), timber, 0, height, 0);
    add(cylinder(0.3, 1.95, 1.8, 10), timber, 0, 3.3, 0);
    // Pierres d'angle apparentes autour de la porte.
    for (let i = 0; i < 4; i++) add(box(0.34, 0.2, 0.2), stones[i % 2], i % 2 ? -0.75 : 0.75, 0.25 + i * 0.3, 1.18 - i * 0.02);

    // Toit pointu en bois, et sa girouette.
    add(cylinder(1.5, 0, 2.05, 10), roof, 0, 4.2, 0);
    add(cylinder(0.5, 0.04, 0.04, 4), timber, 0, 5.2, 0);
    add(box(0.5, 0.2, 0.04), timber, 0.2, 5.35, 0);

    // Porte, petites fenêtres éclairées, et marches.
    add(box(0.8, 1.3, 0.12), timber, 0, 0.75, 1.17);
    add(box(0.6, 1.15, 0.12), wood, 0, 0.7, 1.2);
    add(box(0.08, 0.14, 0.06), glow, 0.2, 0.7, 1.27);
    add(box(1.2, 0.14, 0.4), stones[1], 0, 0.1, 1.5);
    for (const [wy, wx, wz, turn] of [[2.0, 0, 1.0, 0], [2.4, -1.0, 0.6, 0.9], [2.4, 1.0, 0.6, -0.9]]) {
      add(box(0.36, 0.5, 0.1), hole, wx, wy, wz).rotation.y = turn;
    }
    // Deux sacs de farine contre le mur et un petit tonneau.
    for (const sx of [-1, 1]) {
      add(box(0.5, 0.4, 0.38), flour, sx * 1.15, 0.2, 1.1);
      add(box(0.26, 0.1, 0.2), timber, sx * 1.15, 0.45, 1.1);
    }
    add(cylinder(0.5, 0.4, 0.4, 8), wood, -1.6, 0.25, 0.4);
    body.merge(shadows, shell, ghost);

    // Les ailes : un moyeu, quatre bras et leurs claies de toile, tournant autour de l'axe `z`.
    const sails = new TransformNode('sails', scene);
    sails.parent = root;
    sails.position.set(0, 3.0 * HEIGHT, 1.15);
    const blades = createParts(scene);
    blades.add(blades.cylinder(0.5, 0.35, 0.45, 8), timber, 0, 0, 0.05).rotation.x = Math.PI / 2;
    blades.add(blades.cylinder(0.2, 0.12, 0.2, 8), wood, 0, 0, 0.35).rotation.x = Math.PI / 2;
    for (let arm = 0; arm < 4; arm++) {
      const turn = (arm * Math.PI) / 2;
      const [dx, dy] = [-Math.sin(turn), Math.cos(turn)];
      // Une pièce posée `along` le long du bras et `across` de côté, tournée avec lui.
      const place = (mesh: ReturnType<typeof blades.box>, material: StandardMaterial, along: number, across = 0) => {
        blades.add(mesh, material, dx * along + dy * across, dy * along - dx * across, 0.1).rotation.z = turn;
      };
      place(blades.box(0.14, 3.7, 0.1), timber, 1.65);
      // La claie : sa toile, et ses traverses, sur un côté du bras.
      place(blades.box(0.62, 2.2, 0.05), cloth, 1.95, 0.4);
      for (const rung of [1.0, 1.7, 2.4]) place(blades.box(0.7, 0.07, 0.08), wood, rung, 0.4);
    }
    blades.merge(shadows, sails, ghost);
    return { root, sails };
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
      const key = mills.map(({ id, points: [[x, z]] }) => `${id}:${mills.find((m) => m.id === id)!.points.join()}:${terrain.heightAt(x, z).toFixed(2)}`).join(';');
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
      for (const { node, running } of built) if (running) node.sails.rotation.z -= dt * TURN_SPEED * Math.PI * 2;
    },
  };
}
