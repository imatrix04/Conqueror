import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { HOUSE_DEPTH, HOUSE_RESIDENTS, HOUSE_WIDTH } from '../game/house';
import type { Villager } from '../village';
import type { RoadPoint } from '../game/roads';
import type { Terrain } from '../game/terrain';
import { createCharacter, type Character } from './character';
import { createNameTag } from './others';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Person } from '../game/people';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';
import { settings } from '../settings';
import { simpleBuilding } from './simple';
import { thatchRoof } from './thatch';

/** Couleurs des habits : une par habitant. */
const CLOTHES = ['#7a5c8e', '#a8793a', '#4f7a8c', '#8c4a4a', '#5c7a4f', '#6b6b78'];

export interface HouseView {
  id: number;
  points: RoadPoint[];
  people: (Person & { dead?: boolean })[];
}

/** Couleur qui désigne chaque habitant d'une maison sélectionnée. */
export const MARKS = ['#ffd34d', '#5fd0ff'];

export interface HouseLayer {
  show(houses: readonly HouseView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
  /** Anime les habitants là où `pose` les place. */
  update(dt: number, pose: (house: number, resident: number) => Villager): void;
  /** Met en valeur les habitants d'une maison, avec leurs noms. */
  highlight(house: number | null): void;
  /** Après le rendu : les noms suivent les têtes. */
  placeTags(): void;
}

/** Étirement en hauteur : un habitant doit passer la porte. */
const HEIGHT = 1.3;

/** Chaumière médiévale : pierre, colombages, grand toit de chaume et cheminée. */
export function createHouseLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): HouseLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `house-${name}`, hex);
  const stones = [paint('stone', '#8f8a80'), paint('stoneLight', '#a8a296')];
  // Chaque maison a son enduit, ses volets et ses fleurs.
  const daubs = [paint('daub', '#dccba5'), paint('daubRose', '#d6b293'), paint('daubPale', '#ead7ac')];
  const paints = [paint('shutterRed', '#8a3f34'), paint('shutterGreen', '#4f6b3c'), paint('shutterBlue', '#3f5f7a')];
  const petals = [paint('petalRed', '#e0564a'), paint('petalYellow', '#f2c53d'), paint('petalPink', '#ee93bb')];
  const timber = paint('timber', '#5e3d25');
  const wood = paint('wood', '#8a5d36');
  const cut = paint('cut', '#d3a86e');
  const straw = [paint('straw', '#a2874e'), paint('strawDark', '#957b46'), paint('strawPale', '#ab9157')];
  const crest = paint('crest', '#6e5830');
  const iron = paint('iron', '#3d3a38');
  const brass = paint('brass', '#c29a45');
  const glow = paint('glow', '#f4c56a');
  glow.emissiveColor = new Color3(0.45, 0.3, 0.08);
  const leaf = paint('leaf', '#4c8a3a');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.5;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.5;
  taken.emissiveColor = new Color3(0.4, 0, 0);

  const build = (points: RoadPoint[], variant: number, ghost?: StandardMaterial) => {
    const [[x, z], [fx, fz]] = points;
    const root = new TransformNode('house', scene);
    root.position.set(x, terrain.heightAt(x, z), z);
    // La façade (+z local) regarde vers le second point.
    root.rotation.y = Math.atan2(fx - x, fz - z);
    root.scaling.y = HEIGHT;
    const parts = createParts(scene);
    const { box, cylinder, ball, add } = parts;
    const [w, d] = [HOUSE_WIDTH / 2 - 0.3, HOUSE_DEPTH / 2 - 0.3];
    const daub = daubs[variant % daubs.length];
    const shutter = paints[(variant >> 1) % paints.length];
    const petal = petals[(variant + 1) % petals.length];

    // Mode patate : une chaumière à une dizaine de pièces.
    if (settings.simpleBuildings) {
      simpleBuilding(scene, parts, {
        width: w * 2,
        depth: d * 2,
        wallBottom: 0.35,
        eave: 2.1,
        ridge: 4.1,
        reach: d + 0.45,
        door: { x: -0.6, width: 0.8, height: 1.4 },
        window: { x: 0.93, y: 1.42, size: 0.55 },
        paint: { base: stones[0], wall: daub, roof: straw[0], trim: timber, door: wood, glass: glow },
      });
      parts.merge(shadows, root, ghost);
      return root;
    }

    // Muret de pierres, enfoncé pour ne jamais flotter.
    add(box(w * 2 + 0.1, 0.8, d * 2 + 0.1), stones[0], 0, -0.1, 0);
    for (let i = 0; i < 10; i++) {
      const px = -w + 0.22 + i * ((w * 2 - 0.44) / 9);
      for (const sz of [-d, d]) add(box(0.42, 0.24 + (i % 3) * 0.05, 0.26), stones[i % 2], px, 0.24, sz);
    }
    for (let i = 0; i < 7; i++) {
      const pz = -d + 0.24 + i * ((d * 2 - 0.48) / 6);
      for (const sx of [-w, w]) add(box(0.26, 0.24 + (i % 3) * 0.05, 0.46), stones[(i + 1) % 2], sx, 0.24, pz);
    }

    // Murs de torchis et colombages, avec leurs écharpes en biais.
    add(box(w * 2, 1.75, d * 2), daub, 0, 1.22, 0);
    for (const sz of [-d, d]) {
      for (const sx of [-w, -1.25, 0.05, 1.3, w]) add(box(0.14, 1.75, 0.12), timber, sx, 1.22, sz);
      for (const height of [0.4, 2.1]) add(box(w * 2 + 0.18, 0.15, 0.15), timber, 0, height, sz);
      for (const [sx, lean] of [[-1.73, -0.55], [1.76, 0.55]]) add(box(0.1, 1.85, 0.1), timber, sx, 1.22, sz).rotation.z = lean;
    }
    for (const sx of [-w, w]) {
      for (const pz of [-d, 0, d]) add(box(0.12, 1.75, 0.14), timber, sx, 1.22, pz);
      for (const height of [0.4, 2.1]) add(box(0.15, 0.15, d * 2 + 0.12), timber, sx, height, 0);
      for (const side of [-1, 1]) add(box(0.1, 2, 0.1), timber, sx, 1.22, (side * d) / 2).rotation.x = side * 0.72;
    }

    // Toit de chaume, pignons en planches et poutres de rive croisées au sommet.
    const [ridge, eave, reach, width] = [4.1, 2.1, d + 0.45, w * 2 + 0.55];
    thatchRoof(parts, { width, ridge, eave, reach, layers: 4, bundles: 10, straw, crest, timber });
    const pitch = Math.atan2(ridge - eave, reach);
    const slope = Math.hypot(ridge - eave, reach);
    for (const sx of [-1, 1]) {
      for (let i = -4; i <= 4; i++) {
        const pz = i * 0.34;
        const top = ridge - ((ridge - eave) * Math.abs(pz)) / reach - 0.14;
        add(box(0.1, top - 2.15, 0.31), i % 2 === 0 ? wood : timber, sx * (w - 0.04), (top + 2.15) / 2, pz);
      }
      add(box(0.12, 0.34, 0.34), glow, sx * (w + 0.02), 2.85, 0);
      for (const side of [-1, 1]) {
        const over = 0.3;
        add(
          box(0.13, 0.16, slope + over * 2),
          timber,
          sx * (width / 2 + 0.02),
          (ridge + eave) / 2 + ((ridge - eave) / slope) * over + 0.12,
          side * (reach / 2 - (reach / slope) * over),
        ).rotation.x = side * pitch;
      }
    }

    // Porte dans son cadre, lanterne et pas de pierre.
    add(box(0.8, 1.4, 0.1), wood, -0.6, 1.04, d + 0.04);
    for (const px of [-0.82, -0.6, -0.38]) add(box(0.02, 1.38, 0.03), timber, px, 1.04, d + 0.1);
    for (const height of [0.62, 1.46]) add(box(0.62, 0.07, 0.04), iron, -0.63, height, d + 0.11);
    add(box(0.08, 0.12, 0.07), brass, -0.33, 1, d + 0.13);
    for (const px of [-1.06, -0.14]) add(box(0.14, 1.52, 0.18), timber, px, 1.08, d + 0.05);
    add(box(1.14, 0.16, 0.22), timber, -0.6, 1.83, d + 0.07);
    add(box(1.05, 0.14, 0.4), stones[1], -0.6, 0.2, d + 0.26);
    add(box(1.3, 0.12, 0.3), stones[0], -0.6, 0.07, d + 0.52);
    add(box(0.15, 0.2, 0.15), glow, 0.14, 1.5, d + 0.14);
    add(cylinder(0.12, 0, 0.26, 4), iron, 0.14, 1.66, d + 0.14);

    // Fenêtre de façade : lumière chaude, volets peints et jardinière.
    add(box(0.62, 0.58, 0.08), glow, 0.93, 1.42, d + 0.03);
    add(box(0.05, 0.58, 0.05), timber, 0.93, 1.42, d + 0.09);
    add(box(0.62, 0.05, 0.05), timber, 0.93, 1.42, d + 0.09);
    for (const side of [-1, 1]) add(box(0.22, 0.68, 0.07), shutter, 0.93 + side * 0.45, 1.42, d + 0.08);
    for (const height of [1.09, 1.76]) add(box(0.76, 0.09, 0.14), timber, 0.93, height, d + 0.08);
    add(box(0.74, 0.16, 0.2), wood, 0.93, 0.97, d + 0.18);
    for (let i = 0; i < 5; i++) {
      add(ball(0.08), leaf, 0.67 + i * 0.13, 1.08, d + 0.2);
      add(ball(0.05), petal, 0.67 + i * 0.13, 1.15 + (i % 2) * 0.04, d + 0.23);
    }

    // Cheminée de pierres empilées.
    for (let i = 0; i < 9; i++) {
      const size = 0.56 - (i % 2) * 0.05;
      add(box(size, 0.21, size), stones[i % 2], w - 0.55, 2.7 + i * 0.2, -0.45).rotation.y = (i % 3) * 0.06 - 0.06;
    }
    add(box(0.7, 0.12, 0.7), stones[0], w - 0.55, 4.55, -0.45);
    for (const sx of [-0.12, 0.12]) add(cylinder(0.22, 0.15, 0.18, 6), shutter, w - 0.55 + sx, 4.71, -0.45);

    // Devant : un banc, et un tonneau à l'angle. Sur le côté : la réserve de bûches.
    add(box(0.82, 0.09, 0.3), wood, 0.9, 0.46, d + 0.34);
    for (const side of [-0.32, 0.32]) add(box(0.09, 0.3, 0.26), timber, 0.9 + side, 0.27, d + 0.34);
    add(cylinder(0.64, 0.4, 0.4, 9), wood, w - 0.05, 0.36, d + 0.25);
    for (const height of [0.18, 0.54]) add(cylinder(0.07, 0.44, 0.44, 9), iron, w - 0.05, height, d + 0.25);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 6 - row; i++) {
        const pz = -0.75 + i * 0.25 + row * 0.125;
        add(cylinder(0.34, 0.23, 0.23, 7), timber, -w - 0.17, 0.14 + row * 0.21, pz).rotation.z = Math.PI / 2;
        add(cylinder(0.03, 0.18, 0.18, 7), cut, -w - 0.35, 0.14 + row * 0.21, pz).rotation.z = Math.PI / 2;
      }
    }

    parts.merge(shadows, root, ghost);
    return root;
  };

  /** Les maisons déjà dessinées : on ne refait que celles qui ont changé. */
  const built = new Map<string, TransformNode>();
  let ghost: TransformNode | undefined;
  const remove = (node: TransformNode) => {
    for (const mesh of node.getChildMeshes()) shadows.removeShadowCaster(mesh);
    node.dispose();
  };

  let houses: readonly HouseView[] = [];
  const residents = new Map<string, Character>();
  /** Temps avant le prochain geste de chaque habitant au travail. */
  const gestures = new Map<string, number>();
  let selected: number | null = null;
  let marks: { key: string; ring: Mesh; tag: ReturnType<typeof createNameTag> }[] = [];
  const ringMaterials = MARKS.map((hex, i) => {
    const material = flatMaterial(scene, `mark${i}`, hex);
    material.emissiveColor = Color3.FromHexString(hex);
    material.disableLighting = true;
    return material;
  });
  const highlight = (id: number | null) => {
    selected = id;
    for (const { ring, tag } of marks) {
      ring.dispose();
      tag.dispose();
    }
    const house = houses.find((h) => h.id === id);
    marks = (house?.people ?? []).flatMap((person, i) => {
      if (person.dead) return [];
      const ring = CreateTorus(`ring${i}`, { diameter: 1.15, thickness: 0.1, tessellation: 24 }, scene);
      ring.material = ringMaterials[i];
      ring.isPickable = false;
      return [{ key: `${id}-${i}`, ring, tag: createNameTag(scene, `${person.first} ${person.last}`) }];
    });
  };

  return {
    show(next) {
      houses = next;
      const wanted = new Map(
        houses.map((house) => {
          const [[x, z]] = house.points;
          // La hauteur du sol compte : des travaux voisins peuvent la changer.
          return [`${house.id}:${house.points.join()}:${terrain.heightAt(x, z).toFixed(2)}` as string, house] as const;
        }),
      );
      for (const [key, node] of built) {
        if (wanted.has(key)) continue;
        remove(node);
        built.delete(key);
      }
      for (const [key, { id, points }] of wanted) if (!built.has(key)) built.set(key, build(points, id));
      const present = new Set<string>();
      for (const { id, people } of houses) {
        for (let i = 0; i < people.length; i++) {
          const key = `${id}-${i}`;
          present.add(key);
          if (!residents.has(key)) {
            const color = CLOTHES[(id * HOUSE_RESIDENTS + i) % CLOTHES.length];
            residents.set(key, createCharacter(scene, shadows, color, people[i]?.female));
          }
        }
      }
      for (const [key, character] of residents) {
        if (present.has(key)) continue;
        character.dispose();
        residents.delete(key);
      }
      highlight(selected);
    },
    highlight,
    placeTags() {
      for (const { key, tag } of marks) {
        const character = residents.get(key);
        if (!character) continue;
        if (character.root.isEnabled()) tag.place(character.root.position);
        else tag.hide();
      }
    },
    preview(points, blocked) {
      if (ghost) remove(ghost);
      ghost = points ? build(points, 0, blocked ? taken : free) : undefined;
    },
    update(dt, pose) {
      for (const { id, people } of houses) {
        for (let i = 0; i < people.length; i++) {
          const key = `${id}-${i}`;
          const character = residents.get(key);
          if (!character) continue;
          // Mort de faim : il ne reparaît plus.
          if (people[i]?.dead) {
            character.root.setEnabled(false);
            continue;
          }
          const at = pose(id, i);
          const wait = (gestures.get(key) ?? 0) - dt;
          if (at.working && wait <= 0) character.chop();
          gestures.set(key, at.working && wait <= 0 ? 0.6 : wait);
          character.update(at, terrain.heightAt(at.x, at.z), at.walking, dt);
          character.root.setEnabled(!at.asleep);
          for (const mark of marks) {
            if (mark.key !== key) continue;
            mark.ring.position.set(at.x, terrain.heightAt(at.x, at.z) + 0.12, at.z);
            mark.ring.setEnabled(!at.asleep);
          }
        }
      }
    },
  };
}
