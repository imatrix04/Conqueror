// Les gestes à la souris hors construction : couper un arbre, ramasser des
// bûches, déposer son bois à l'entrepôt.
import '@babylonjs/core/Culling/ray';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from './game/roads';
import { FARM_REACH } from './game/farming';
import { distanceToFootprint, footprint, STORE_REACH } from './game/storage';
import type { Terrain } from './game/terrain';
import type { Tree } from './game/trees';
import { CARRY_MAX, CHOP_REACH, HITS_TO_FELL, HITS_TO_UPROOT, LOGS_PER_TREE, pileCenter, WOOD_PER_STUMP } from './game/wood';
import { rayCylinder } from './render/picking';

/** Durée d'un coup de hache, et moment où la lame touche. */
const SWING = 0.55;
const IMPACT = 0.33;

interface ActionOptions {
  scene: Scene;
  camera: Camera;
  canvas: HTMLCanvasElement;
  terrain: Terrain;
  trees: readonly Tree[];
  standing(index: number): boolean;
  /** Vrai si l'arbre abattu a encore ses bûches au sol. */
  hasLogs(index: number): boolean;
  /** Vrai si l'arbre abattu a encore sa souche. */
  hasStump(index: number): boolean;
  storages(): readonly { id: number; points: RoadPoint[] }[];
  fields(): readonly { id: number; points: RoadPoint[] }[];
  /** Semer ou récolter : renvoie le message à afficher. */
  farm(id: number): string | null;
  carried(): number;
  player(): { x: number; z: number };
  /** Faux quand la souris sert à autre chose (menu construction ouvert). */
  enabled(): boolean;
  /** Le personnage se tourne vers l'arbre et lève sa hache. */
  swing(tree: Tree): void;
  shake(index: number): void;
  fell(index: number): void;
  take(index: number): void;
  uproot(index: number): void;
  /** Dépose ce qui rentre, et renvoie le message à afficher. */
  store(id: number): string;
  /** Nos maisons, et l\'ouverture de leur panneau. */
  houses(): readonly { id: number; points: RoadPoint[] }[];
  openHouse(id: number): void;
}

export interface Actions {
  update(dt: number): void;
}

interface Target {
  kind: 'tree' | 'stump' | 'logs' | 'storage' | 'field' | 'house';
  /** Numéro d'arbre, ou identifiant d'entrepôt ou de champ. */
  key: number;
  inReach: boolean;
  distance: number;
}

export function createActions(options: ActionOptions): Actions {
  const { scene, camera, canvas, terrain, trees, standing, hasLogs, storages, carried, player, enabled } = options;
  const { hasStump, uproot, fields, farm } = options;
  const { swing, shake, fell, take, store, houses, openHouse } = options;
  const message = document.querySelector<HTMLElement>('#message')!;
  let messageTime = 0;
  const say = (text: string) => {
    message.textContent = text;
    message.hidden = false;
    messageTime = 2;
  };

  const hits = new Map<number, number>();
  let mouse = { x: 0, y: 0 };
  let holding = false;
  let cooldown = 0;
  let impact: { kind: 'tree' | 'stump'; index: number; time: number } | null = null;
  const stumpHits = new Map<number, number>();

  /** Ce qui est sous la souris : d'abord ce qui est à portée, puis le plus proche. */
  const aimed = (): Target | null => {
    const { origin, direction } = scene.createPickingRay(mouse.x, mouse.y, Matrix.Identity(), camera);
    const from = player();
    let best: Target | null = null;
    const consider = (
      kind: Target['kind'],
      key: number,
      x: number,
      z: number,
      radius: number,
      height: number,
      inReach: boolean,
    ) => {
      if (best?.inReach && !inReach) return;
      const bottom = terrain.heightAt(x, z);
      const distance = rayCylinder(origin, direction, { x, z, radius, bottom, top: bottom + height });
      if (distance === null) return;
      if (!best || (inReach && !best.inReach) || distance < best.distance) best = { kind, key, inReach, distance };
    };

    for (const { id, points } of storages()) {
      const area = footprint(points);
      consider('storage', id, area.x, area.z, 2.1, 4, distanceToFootprint(area, from.x, from.z) <= STORE_REACH);
    }
    for (const { id, points } of houses()) {
      const area = footprint(points, 'house');
      consider('house', id, area.x, area.z, 2.4, 3.8, distanceToFootprint(area, from.x, from.z) <= STORE_REACH);
    }
    for (const { id, points } of fields()) {
      const area = footprint(points, 'field');
      consider('field', id, area.x, area.z, 2, 0.5, distanceToFootprint(area, from.x, from.z) <= FARM_REACH);
    }
    trees.forEach((tree, index) => {
      const near = Math.hypot(tree.x - from.x, tree.z - from.z);
      if (standing(index)) consider('tree', index, tree.x, tree.z, tree.scale * 1.2, tree.scale * 7, near <= CHOP_REACH);
      else {
        if (hasStump(index)) consider('stump', index, tree.x, tree.z, 0.45, 0.55, near <= CHOP_REACH);
        if (hasLogs(index)) {
          const [x, z] = pileCenter(tree, index);
          consider('logs', index, x, z, 0.7, 0.8, Math.hypot(x - from.x, z - from.z) <= CHOP_REACH);
        }
      }
    });
    return best;
  };

  /** Agit sur la cible. Seule la coupe continue tant que le clic est maintenu. */
  const act = () => {
    const target = aimed();
    if (!target) return;
    if (!target.inReach) {
      holding = false;
      return say('Trop loin : approche-toi.');
    }
    if (target.kind === 'tree' || target.kind === 'stump') {
      if (target.kind === 'stump' && carried() + WOOD_PER_STUMP > CARRY_MAX) {
        holding = false;
        return say('Tu es trop chargé : dépose ton bois à l’entrepôt.');
      }
      cooldown = SWING;
      impact = { kind: target.kind, index: target.key, time: IMPACT };
      swing(trees[target.key]);
      return;
    }
    holding = false;
    if (target.kind === 'house') {
      openHouse(target.key);
    } else if (target.kind === 'field') {
      const text = farm(target.key);
      if (text) say(text);
    } else if (target.kind === 'logs') {
      if (carried() + LOGS_PER_TREE > CARRY_MAX) return say('Tu es trop chargé : dépose ton bois à l’entrepôt.');
      say(`+${LOGS_PER_TREE} bois`);
      take(target.key);
    } else if (carried() === 0) {
      say('Tu ne portes pas de bois.');
    } else {
      say(store(target.key));
    }
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !enabled()) return;
    mouse = { x: event.offsetX, y: event.offsetY };
    holding = true;
    if (cooldown <= 0) act();
  });
  canvas.addEventListener('pointermove', (event) => {
    mouse = { x: event.offsetX, y: event.offsetY };
    if (enabled()) canvas.style.cursor = aimed()?.inReach ? 'pointer' : '';
  });
  window.addEventListener('pointerup', () => (holding = false));
  window.addEventListener('blur', () => (holding = false));

  return {
    update(dt) {
      cooldown -= dt;
      if (messageTime > 0 && (messageTime -= dt) <= 0) message.hidden = true;
      if (impact && (impact.time -= dt) <= 0) {
        const { kind, index } = impact;
        impact = null;
        if (kind === 'stump' && hasStump(index)) {
          const count = (stumpHits.get(index) ?? 0) + 1;
          stumpHits.set(index, count);
          if (count < HITS_TO_UPROOT) say(`Souche : ${count}/${HITS_TO_UPROOT}`);
          else {
            say(`Souche arrachée : +${WOOD_PER_STUMP} bois`);
            stumpHits.delete(index);
            holding = false;
            uproot(index);
          }
        }
        // Un autre joueur a pu l'abattre entre-temps.
        if (kind === 'tree' && standing(index)) {
          const count = (hits.get(index) ?? 0) + 1;
          hits.set(index, count);
          shake(index);
          if (count < HITS_TO_FELL) say(`Coup de hache ${count}/${HITS_TO_FELL}`);
          else {
            say('L’arbre tombe !');
            // Repoussé, il faudra de nouveau tous ses coups.
            hits.delete(index);
            // Il faut recliquer : le clic maintenu ne passe pas à l'arbre suivant.
            holding = false;
            fell(index);
          }
        }
      }
      // Clic maintenu : les coups s'enchaînent.
      if (holding && cooldown <= 0 && enabled()) act();
    },
  };
}
