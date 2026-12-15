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

/** Tours par seconde des ailes. */
const TURN_SPEED = 0.5;
/** Hauteur de l'axe des ailes, et distance des ailes à l'axe de la tour. */
const HUB_HEIGHT = 5.5;
const HUB_OUT = 1.95;
/** Longueur d'un bras : les ailes balaient un disque de 6 m, dans l'emprise du moulin. */
const ARM_REACH = 3.0;
/** Rayon de la tour à la hauteur `y` : elle s'affine du pied (2,15 m) au sommet (1,5 m). */
const towerRadius = (y: number) => 2.15 - ((y - 0.5) / 5.2) * 0.65;

/** Moulin à vent : une tour de pierre crépie, un toit pointu en bois, et quatre ailes à claies. */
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
    // La façade (+z local) regarde vers le second point. Tailles réelles : la porte fait 2 m.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    const body = createParts(scene);
    const { box, cylinder, add } = body;

    // Soubassement de pierre, tour crépie qui s'affine, cerclée de bois, couronne au sommet.
    add(cylinder(0.5, 4.8, 4.95, 10), stones[0], 0, 0.25, 0);
    add(cylinder(5.2, 2 * towerRadius(5.7), 2 * towerRadius(0.5), 10), plaster, 0, 3.1, 0);
    for (const y of [1.6, 3.0, 4.4]) add(cylinder(0.14, 2 * towerRadius(y) + 0.12, 2 * towerRadius(y) + 0.12, 10), timber, 0, y, 0);
    add(cylinder(0.3, 3.3, 3.3, 10), timber, 0, 5.85, 0);

    // Toit pointu en bois, débordant, et sa girouette.
    add(cylinder(2.0, 0.1, 3.7, 10), roof, 0, 7.0, 0);
    add(cylinder(0.7, 0.05, 0.05, 4), timber, 0, 8.3, 0);
    add(box(0.55, 0.22, 0.04), timber, 0.22, 8.5, 0);

    // Porte dans son encadrement, éclairée, et sa marche.
    add(box(1.25, 2.15, 0.12), timber, 0, 1.58, towerRadius(1.5) - 0.04);
    add(box(1.0, 1.95, 0.12), wood, 0, 1.5, towerRadius(1.5) + 0.02);
    add(box(0.08, 0.14, 0.06), glow, 0.32, 1.5, towerRadius(1.5) + 0.09);
    add(box(1.6, 0.25, 0.6), stones[1], 0, 0.125, 2.75);
    // Fenêtres sur la tour : chacune suit le mur, à son angle.
    for (const [wy, angle] of [[3.4, 0], [2.6, 1.1], [2.6, -1.1], [4.4, 0.9], [4.4, -0.9]]) {
      const r = towerRadius(wy);
      const window = add(box(0.4, 0.6, 0.12), hole, Math.sin(angle) * (r + 0.01), wy, Math.cos(angle) * (r + 0.01));
      window.rotation.y = angle;
    }
    // Deux sacs de farine sur le soubassement, contre la tour, et un tonneau à côté.
    for (const sx of [-1, 1]) {
      add(box(0.5, 0.4, 0.38), flour, sx * 1.5, 0.7, 1.7).rotation.y = sx * 0.55;
      add(box(0.26, 0.1, 0.2), timber, sx * 1.5, 0.95, 1.7).rotation.y = sx * 0.55;
    }
    add(cylinder(0.7, 0.55, 0.65, 8), wood, -1.9, 0.35, 2.55);
    // L'arbre des ailes sort de la tour, sous la couronne.
    add(cylinder(0.9, 0.3, 0.3, 8), timber, 0, HUB_HEIGHT, towerRadius(HUB_HEIGHT) + 0.2).rotation.x = Math.PI / 2;
    body.merge(shadows, root, ghost);

    // Les ailes : un moyeu, quatre bras et leurs claies de toile, tournant autour de l'axe `z`.
    const sails = new TransformNode('sails', scene);
    sails.parent = root;
    sails.position.set(0, HUB_HEIGHT, HUB_OUT);
    const blades = createParts(scene);
    blades.add(blades.cylinder(0.4, 0.5, 0.6, 8), timber, 0, 0, 0).rotation.x = Math.PI / 2;
    blades.add(blades.cylinder(0.15, 0.25, 0.25, 8), wood, 0, 0, 0.25).rotation.x = Math.PI / 2;
    for (let arm = 0; arm < 4; arm++) {
      const turn = (arm * Math.PI) / 2;
      const [dx, dy] = [-Math.sin(turn), Math.cos(turn)];
      // Une pièce posée `along` le long du bras et `across` de côté, tournée avec lui.
      const place = (mesh: ReturnType<typeof blades.box>, material: StandardMaterial, along: number, across = 0) => {
        blades.add(mesh, material, dx * along + dy * across, dy * along - dx * across, 0.08).rotation.z = turn;
      };
      place(blades.box(0.14, ARM_REACH - 0.2, 0.1), timber, (ARM_REACH + 0.2) / 2);
      // La claie : sa toile, et ses traverses, sur un côté du bras.
      place(blades.box(0.62, 1.9, 0.04), cloth, 1.95, 0.4);
      for (const rung of [1.15, 1.9, 2.65]) place(blades.box(0.7, 0.07, 0.07), wood, rung, 0.4);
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
