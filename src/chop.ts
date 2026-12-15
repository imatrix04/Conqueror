// Les gestes à la souris hors construction : couper un arbre, ramasser des
// bûches, ouvrir l'entrepôt pour le gérer et y déposer son bois.
import '@babylonjs/core/Culling/ray';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadPoint } from './game/roads';
import { FARM_REACH } from './game/farming';
import { distanceToFootprint, footprint, STORE_REACH } from './game/storage';
import type { Terrain } from './game/terrain';
import { HITS_TO_MINE, rockRadius, type Rock } from './game/rocks';
import type { Tree } from './game/trees';
import { CARRY_MAX, CHOP_REACH, HITS_TO_FELL, HITS_TO_UPROOT, LOGS_PER_TREE, pileCenter, WOOD_PER_STUMP } from './game/wood';
import { rayCylinder } from './render/picking';
import { AXE_REACH, SHEAR_REACH, type AnimalKind } from './game/animals';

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
  /** Les rochers du monde, la pierre qu'il reste dans chacun, et la place pour en ranger. */
  rocks: readonly Rock[];
  rockLeft(index: number): number;
  stoneRoom(): number;
  /** Tire une charge de pierre du rocher. */
  mine(index: number): void;
  storages(): readonly { id: number; points: RoadPoint[] }[];
  fields(): readonly { id: number; points: RoadPoint[] }[];
  /** Semer ou récolter : renvoie le message à afficher. */
  farm(id: number): string | null;
  carried(): number;
  player(): { x: number; z: number };
  /** Faux quand la souris sert à autre chose (menu construction ouvert). */
  enabled(): boolean;
  /** Le personnage se tourne vers l'arbre (ou l'animal) et lève sa hache. */
  swing(at: { x: number; z: number }): void;
  /** Le personnage se tourne vers un mouton à tondre. */
  face(at: { x: number; z: number }): void;
  /** Les animaux, là où on les voit. */
  animals(): readonly { id: number; kind: AnimalKind; x: number; z: number; wool: number }[];
  /** Un coup de hache sur un loup. */
  strike(id: number): void;
  /** Tond un mouton ; renvoie le message à afficher. */
  shear(id: number): string | null;
  shake(index: number): void;
  fell(index: number): void;
  take(index: number): void;
  uproot(index: number): void;
  /** Ouvre le menu de gestion d'un entrepôt. */
  openStorage(id: number): void;
  /** Nos maisons, et l\'ouverture de leur panneau. */
  houses(): readonly { id: number; points: RoadPoint[] }[];
  openHouse(id: number): void;
}

export interface Actions {
  update(dt: number): void;
}

interface Target {
  kind: 'tree' | 'stump' | 'logs' | 'storage' | 'field' | 'house' | 'wolf' | 'sheep' | 'rock';
  /** Numéro d'arbre, ou identifiant d'entrepôt ou de champ. */
  key: number;
  inReach: boolean;
  distance: number;
}

export function createActions(options: ActionOptions): Actions {
  const { scene, camera, canvas, terrain, trees, standing, hasLogs, storages, carried, player, enabled } = options;
  const { hasStump, uproot, fields, farm, rocks, rockLeft, stoneRoom, mine } = options;
  const rockHits = new Map<number, number>();
  const { swing, face, shake, fell, take, openStorage, houses, openHouse, animals, strike, shear } = options;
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
  let impact: { kind: 'tree' | 'stump' | 'wolf' | 'rock'; index: number; time: number } | null = null;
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
    for (const animal of animals()) {
      const wolf = animal.kind === 'wolf';
      const reach = Math.hypot(animal.x - from.x, animal.z - from.z) <= (wolf ? AXE_REACH : SHEAR_REACH);
      consider(animal.kind, animal.id, animal.x, animal.z, wolf ? 0.65 : 0.6, wolf ? 1 : 0.9, reach);
    }
    rocks.forEach((rock, index) => {
      if (rockLeft(index) <= 0) return;
      const radius = rockRadius(rock);
      const near = Math.hypot(rock.x - from.x, rock.z - from.z) <= CHOP_REACH + radius;
      consider('rock', index, rock.x, rock.z, radius * 1.2 + 0.15, (rock.mountain ? 1.2 : 0.9) * rock.scale + 0.3, near);
    });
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
      return;
    }
    if (target.kind === 'wolf') {
      // Comme un arbre : le clic maintenu enchaîne les coups.
      const wolf = animals().find((a) => a.id === target.key);
      if (!wolf) return;
      cooldown = SWING;
      impact = { kind: 'wolf', index: target.key, time: IMPACT };
      swing(wolf);
      return;
    }
    if (target.kind === 'sheep') {
      holding = false;
      const sheep = animals().find((a) => a.id === target.key);
      if (!sheep) return;
      face(sheep);
      const text = shear(target.key);
      if (text) say(text);
      return;
    }
    if (target.kind === 'rock') {
      if (stoneRoom() <= 0) {
        holding = false;
        return say('Aucun entrepôt n’a de place pour de la pierre : bâtis-en un ou relève sa limite.');
      }
      cooldown = SWING;
      impact = { kind: 'rock', index: target.key, time: IMPACT };
      swing(rocks[target.key]);
      return;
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
    } else {
      openStorage(target.key);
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
        if (kind === 'wolf') {
          // Le loup a pu s'écarter entre-temps.
          const wolf = animals().find((a) => a.id === index);
          const at = player();
          if (wolf && Math.hypot(wolf.x - at.x, wolf.z - at.z) <= AXE_REACH + 0.4) strike(index);
        }
        // Un autre joueur a pu vider le rocher entre-temps.
        if (kind === 'rock' && rockLeft(index) > 0) {
          const count = (rockHits.get(index) ?? 0) + 1;
          rockHits.set(index, count);
          if (count >= HITS_TO_MINE) {
            rockHits.delete(index);
            holding = false;
            mine(index);
          }
        }
        if (kind === 'stump' && hasStump(index)) {
          const count = (stumpHits.get(index) ?? 0) + 1;
          stumpHits.set(index, count);
          if (count >= HITS_TO_UPROOT) {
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
          if (count >= HITS_TO_FELL) {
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
