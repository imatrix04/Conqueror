import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';
import { settings } from '../settings';
import { simpleBuilding } from './simple';
import { thatchRoof } from './thatch';

export interface TownHallLayer {
  show(halls: readonly { points: RoadPoint[] }[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
}

/** Hôtel de ville d'un village médiéval : maison commune en rondins, sous un grand toit de chaume. */
export function createTownHallLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): TownHallLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `hall-${name}`, hex);
  const stones = [paint('stone', '#8f8a7e'), paint('stoneLight', '#a39d8f')];
  const logs = [paint('log', '#7a5232'), paint('logDark', '#65422a')];
  const timber = paint('timber', '#4a2f1c');
  const plank = paint('plank', '#97704a');
  const cut = paint('cut', '#c9a06a');
  const straw = [paint('straw', '#a2874e'), paint('strawDark', '#957b46'), paint('strawPale', '#ab9157')];
  const ridgeStraw = paint('strawRidge', '#6e5830');
  const hole = paint('hole', '#2a1c12');
  const iron = paint('iron', '#3d3a38');
  const brass = paint('brass', '#b8893a');
  const cloth = paint('cloth', '#9c3b2e');
  const flame = paint('flame', '#ffb02e');
  flame.emissiveColor = new Color3(0.8, 0.4, 0.05);
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  const build = (points: RoadPoint[], ghost?: StandardMaterial) => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('townhall', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade (+z local) regarde vers le second point.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    // À la taille des habitants, et toujours plus haut que les maisons.
    root.scaling.y = 1.25;
    const parts = createParts(scene);
    const { box, cylinder, add } = parts;
    const attach = add;

    // Mode patate : une maison commune à une dizaine de pièces.
    if (settings.simpleBuildings) {
      simpleBuilding(scene, parts, {
        width: 5.2,
        depth: 4,
        wallBottom: 0.3,
        eave: 2.4,
        ridge: 4.9,
        reach: 2.4,
        door: { x: 0, width: 1.3, height: 1.65 },
        paint: { base: stones[0], wall: logs[0], roof: straw[0], trim: timber, door: plank, glass: hole },
      });
      parts.merge(shadows, root, ghost);
      return root;
    }
    /** Rondin couché le long de la largeur (`x`) ou de la profondeur (`z`), coupes claires aux bouts. */
    const log = (axis: 'x' | 'z', length: number, diameter: number, material: StandardMaterial, px: number, py: number, pz: number) => {
      const turn = (mesh: Mesh) => {
        if (axis === 'x') mesh.rotation.z = Math.PI / 2;
        else mesh.rotation.x = Math.PI / 2;
      };
      turn(attach(cylinder(length, diameter, diameter, 7), material, px, py, pz));
      for (const end of [-1, 1]) {
        const along = (end * length) / 2;
        turn(attach(cylinder(0.04, diameter * 0.75, diameter * 0.75, 7), cut, px + (axis === 'x' ? along : 0), py, pz + (axis === 'z' ? along : 0)));
      }
    };

    // Murets de pierres sèches, enfoncés pour ne jamais flotter.
    attach(box(5.3, 0.7, 4), stones[0], 0, -0.1, 0);
    for (let i = 0; i < 11; i++) {
      const px = -2.5 + i * 0.5;
      for (const sz of [-2, 2]) attach(box(0.46, 0.26 + (i % 3) * 0.05, 0.3), stones[i % 2], px, 0.2, sz);
    }
    for (let i = 0; i < 7; i++) {
      for (const sx of [-2.6, 2.6]) attach(box(0.3, 0.26 + (i % 3) * 0.05, 0.5), stones[(i + 1) % 2], sx, 0.2, -1.5 + i * 0.5);
    }

    // Murs en rondins croisés aux angles.
    for (let i = 0; i < 7; i++) {
      const y = 0.47 + i * 0.29;
      for (const sz of [-1.85, 1.85]) log('x', 5.45, 0.31, logs[i % 2], 0, y, sz);
      for (const sx of [-2.45, 2.45]) log('z', 4.15, 0.29, logs[(i + 1) % 2], sx, y + 0.12, 0);
    }

    // Toit de chaume.
    const [ridge, eave, reach, width] = [4.9, 2.2, 2.4, 5.9];
    thatchRoof(parts, { width, ridge, eave, reach, layers: 5, bundles: 13, straw, crest: ridgeStraw, timber });
    const pitch = Math.atan2(ridge - eave, reach);
    const slope = Math.hypot(ridge - eave, reach);

    // Pignons en planches debout, et poutres de rive qui se croisent au sommet.
    for (const sx of [-1, 1]) {
      for (let i = -5; i <= 5; i++) {
        const pz = i * 0.34;
        const top = ridge - ((ridge - eave) * Math.abs(pz)) / reach - 0.15;
        attach(box(0.12, top - 2.4, 0.31), i % 2 === 0 ? plank : logs[0], sx * 2.5, (top + 2.4) / 2, pz);
      }
      attach(box(0.14, 0.5, 0.42), hole, sx * 2.53, 3.3, 0);
      for (const side of [-1, 1]) {
        const over = 0.35;
        attach(
          box(0.14, 0.18, slope + over * 2),
          timber,
          sx * (width / 2 + 0.02),
          (ridge + eave) / 2 + ((ridge - eave) / slope) * over + 0.12,
          side * (reach / 2 - (reach / slope) * over),
        ).rotation.x = side * pitch;
      }
    }

    // Porte à deux battants dans un cadre de gros bois, marches de pierre.
    attach(box(1.3, 1.65, 0.1), hole, 0, 1.15, 2);
    for (const sx of [-0.29, 0.29]) {
      attach(box(0.55, 1.55, 0.1), plank, sx, 1.12, 2.05);
      for (const height of [0.65, 1.55]) attach(box(0.5, 0.08, 0.05), iron, sx, height, 2.12);
      attach(box(0.08, 0.14, 0.06), brass, sx * 0.3, 1.1, 2.13);
    }
    for (const sx of [-0.75, 0.75]) attach(box(0.22, 1.9, 0.26), timber, sx, 1.15, 2.06);
    attach(box(1.85, 0.22, 0.28), timber, 0, 2.02, 2.07);
    attach(box(1.5, 0.16, 0.4), stones[1], 0, 0.3, 2.3);
    attach(box(1.9, 0.14, 0.35), stones[0], 0, 0.12, 2.52);

    // Petites fenêtres à volets, bannières et torches.
    for (const sx of [-1, 1]) {
      attach(box(0.6, 0.6, 0.1), timber, sx * 1.75, 1.35, 2.02);
      attach(box(0.42, 0.42, 0.11), hole, sx * 1.75, 1.35, 2.03);
      attach(box(0.05, 0.42, 0.13), timber, sx * 1.75, 1.35, 2.04);
      for (const shutter of [-0.43, 0.43]) attach(box(0.22, 0.55, 0.08), plank, sx * 1.75 + shutter, 1.35, 2.06);
      attach(box(0.34, 0.8, 0.05), cloth, sx * 2.38, 1.55, 2.08);
      attach(box(0.46, 0.07, 0.07), timber, sx * 2.38, 1.98, 2.09);
      attach(box(0.07, 0.4, 0.07), iron, sx * 1.05, 1.45, 2.14);
      attach(cylinder(0.24, 0.02, 0.18, 6), flame, sx * 1.05, 1.76, 2.14);
    }

    // La cloche du village sur sa potence, et un tonneau.
    for (const sx of [1.95, 2.85]) attach(box(0.13, 1.7, 0.13), timber, sx, 0.75, 2.45);
    attach(box(1.15, 0.13, 0.15), timber, 2.4, 1.62, 2.45);
    attach(cylinder(0.34, 0.14, 0.36, 8), brass, 2.4, 1.33, 2.45);
    attach(box(0.05, 0.1, 0.05), iron, 2.4, 1.11, 2.45);
    attach(cylinder(0.72, 0.46, 0.46, 9), logs[0], -2.45, 0.36, 2.4);
    for (const height of [0.16, 0.56]) attach(cylinder(0.07, 0.5, 0.5, 9), iron, -2.45, height, 2.4);
    parts.merge(shadows, root, ghost);
    return root;
  };

  let built: TransformNode[] = [];
  let ghost: TransformNode | undefined;
  const remove = (node: TransformNode) => {
    for (const mesh of node.getChildMeshes()) shadows.removeShadowCaster(mesh);
    node.dispose();
  };

  return {
    show(halls) {
      built.forEach(remove);
      built = halls.map(({ points }) => build(points));
    },
    preview(points, blocked) {
      if (ghost) remove(ghost);
      ghost = points ? build(points, blocked ? taken : free) : undefined;
    },
  };
}
