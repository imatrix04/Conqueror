// Les animaux : des moutons qu'on garde dans un pré pour leur laine, et des loups
// qui attaquent. Un seul poste (le « gardien ») fait tourner la simulation ; les
// autres reçoivent ses positions. Le serveur relaie : voir electron/server.cjs.
import { MAP_SIZE, seededRandom } from './core';
import { movePlayer, PLAYER_SPEED } from './movement';
import { riverDistance, RIVER_HALF_WIDTH, type River } from './rivers';
import type { Road, RoadPoint } from './roads';
import { distanceToFootprint, footprint, footprintPoint, type Building } from './storage';
import type { Tree } from './trees';

export type AnimalKind = 'sheep' | 'wolf';
/** Ce que fait l'animal, pour son animation : repos, marche, course, morsure. */
export type Mood = 'rest' | 'walk' | 'run' | 'attack';

/** Ce qu'on montre d'un animal, et ce qui voyage sur le réseau. */
export interface AnimalState {
  id: number;
  kind: AnimalKind;
  x: number;
  z: number;
  heading: number;
  hp: number;
  /** De 0 (tondu) à 1 (prête à tondre). Moutons seulement. */
  wool: number;
  mood: Mood;
  /** Numéro du pré où le mouton est gardé. */
  pen?: number;
}

export const SHEEP_HP = 4;
export const WOLF_HP = 8;
export const PLAYER_MAX_HP = 20;
/** Dégâts d'un coup de hache, et distance (au corps de l'animal) pour le donner. */
export const AXE_DAMAGE = 2;
export const AXE_REACH = 2.8;
/** Distance pour tondre un mouton. Voir aussi electron/server.cjs. */
export const SHEAR_REACH = 2.8;
export const WOOL_SECONDS = 150;
export const WOOL_YIELD = 2;
/** Moutons gardés par un pré, et distance à laquelle ils le repèrent. */
export const PEN_CAPACITY = 6;
export const PEN_RANGE = 40;

const WOLF_AMOUNT = 4;
/** Délai avant qu'un animal disparu soit remplacé. */
const REPLACE_SHEEP = 60;
const REPLACE_WOLF = 120;
const SHEEP_WALK = 1;
const SHEEP_PEN_WALK = 1.5;
const SHEEP_FLEE = 4.4;
const WOLF_WALK = 1.8;
const WOLF_RUN = 5.4;
const WOLF_BITE = 2;
const BITE_REACH = 1.5;
const BITE_COOLDOWN = 1.2;
/** Les loups repèrent plus loin la nuit. */
const AGGRO_DAY = 12;
const AGGRO_NIGHT = 18;
const AGGRO_SHEEP = 10;
const SCARE_RANGE = 10;
/** Au-delà, le loup rentre à sa tanière. */
const LEASH = 42;
const STAGGER = 0.5;
const KNOCKBACK = 0.9;
const REVIVE_SECONDS = 3;
/** Soigne 1 point toutes les REGEN_EVERY secondes, après REGEN_AFTER sans blessure. */
const REGEN_AFTER = 6;
const REGEN_EVERY = 2;

/** Ce que les animaux contournent, et ceux qu'ils craignent ou attaquent. */
export interface Surroundings {
  rivers: readonly River[];
  /** Arbres debout. */
  trees: readonly Tree[];
  fences: readonly Road[];
  /** Bâtiments pleins : les champs et les prés se traversent. */
  buildings: readonly Building[];
  /** Les prés, où les loups n'entrent pas. */
  pens: readonly { id: number; points: RoadPoint[] }[];
  /** Les joueurs, vivants ou non. */
  players: readonly { id: number; x: number; z: number }[];
  night: boolean;
}

export interface AnimalEvents {
  /** Joueurs mordus. */
  hurt: { player: number; damage: number }[];
  /** Joueurs à terre, puis relevés (ils reviennent au point de départ). */
  down: number[];
  revived: number[];
}

interface Brain {
  /** Là où l'animal vit : sa tanière, ou son coin de pâture. */
  home: RoadPoint;
  /** Temps avant de changer d'envie. */
  timer: number;
  goal: RoadPoint | null;
  cooldown: number;
  stagger: number;
  /** Le loup calmé ignore tout le monde jusque-là. */
  calm: number;
  attack: number;
  chasing: number | null;
}

export interface AnimalSim {
  animals: AnimalState[];
  /** Points de vie des joueurs. */
  hp: Map<number, number>;
  step(dt: number, around: Surroundings): AnimalEvents;
  /** Un coup de hache sur un loup : renvoie `true` s'il est mort. */
  strike(id: number, from: { x: number; z: number }): { hit: boolean; killed: boolean };
  /** Tond un mouton prêt : renvoie la laine obtenue. */
  shear(id: number): number;
  /** Reprend les animaux d'un gardien précédent. */
  adopt(list: readonly AnimalState[]): void;
  snapshot(): AnimalState[];
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Les endroits de départ : des troupeaux près du village, des meutes loin. */
export function spawnPoints(seed: number, spawn: { x: number; z: number }, rivers: readonly River[]) {
  const random = seededRandom(seed ^ 0x5eed);
  const limit = MAP_SIZE / 2 - 6;
  const pick = (min: number, max: number): RoadPoint => {
    for (let tries = 0; tries < 60; tries++) {
      const angle = random() * Math.PI * 2;
      const far = min + random() * (max - min);
      const x = Math.max(-limit, Math.min(limit, spawn.x + Math.cos(angle) * far));
      const z = Math.max(-limit, Math.min(limit, spawn.z + Math.sin(angle) * far));
      if (riverDistance(rivers, x, z) > RIVER_HALF_WIDTH + 3) return [x, z];
    }
    return [spawn.x + min, spawn.z];
  };
  return {
    flocks: Array.from({ length: 3 }, () => pick(16, 40)),
    dens: Array.from({ length: 2 }, () => pick(48, 75)),
    any: () => pick(25, 70),
  };
}

export function createAnimals(seed: number, spawn: { x: number; z: number }, rivers: readonly River[], random = Math.random): AnimalSim {
  const places = spawnPoints(seed, spawn, rivers);
  const animals: AnimalState[] = [];
  const brains = new Map<number, Brain>();
  const hp = new Map<number, number>();
  /** Joueurs à terre : temps restant avant qu'ils se relèvent. */
  const down = new Map<number, number>();
  const quiet = new Map<number, number>();
  let nextId = 1;
  /** Délais avant les remplacements d'animaux disparus. */
  const replacements: { kind: AnimalKind; left: number }[] = [];

  const make = (kind: AnimalKind, [x, z]: RoadPoint, home: RoadPoint = [x, z]) => {
    const animal: AnimalState = {
      id: nextId++,
      kind,
      x,
      z,
      heading: random() * Math.PI * 2,
      hp: kind === 'sheep' ? SHEEP_HP : WOLF_HP,
      wool: kind === 'sheep' ? random() : 0,
      mood: 'rest',
    };
    animals.push(animal);
    brains.set(animal.id, { home, timer: random() * 4, goal: null, cooldown: 0, stagger: 0, calm: 0, attack: 0, chasing: null });
    return animal;
  };
  const scatter = ([x, z]: RoadPoint, radius: number): RoadPoint => [x + (random() * 2 - 1) * radius, z + (random() * 2 - 1) * radius];

  const populate = () => {
    for (const flock of places.flocks) {
      for (let i = 0; i < 3 + (random() < 0.4 ? 1 : 0); i++) make('sheep', scatter(flock, 2.5), flock);
    }
    for (const den of places.dens) {
      for (let i = 0; i < WOLF_AMOUNT / 2; i++) make('wolf', scatter(den, 2), den);
    }
  };
  populate();

  const brainOf = (id: number) => brains.get(id)!;
  const world = (around: Surroundings, solid: readonly Building[]) => ({
    rivers: [...around.rivers],
    trees: around.trees as Tree[],
    fences: around.fences as Road[],
    storages: solid as Building[],
  });

  /** Fait avancer l'animal vers `to` à `speed`. Renvoie la distance parcourue. */
  const walkTo = (animal: AnimalState, [tx, tz]: RoadPoint, speed: number, dt: number, around: Surroundings) => {
    const length = Math.hypot(tx - animal.x, tz - animal.z);
    if (length < 0.05) return 0;
    const solid = animal.kind === 'wolf' ? [...around.buildings, ...around.pens.map((p) => ({ points: p.points, kind: 'pasture' as const }))] : around.buildings;
    const next = movePlayer(
      { x: animal.x, z: animal.z, heading: animal.heading },
      { x: (tx - animal.x) / length, z: (tz - animal.z) / length },
      (dt * Math.min(speed, length / dt)) / PLAYER_SPEED,
      world(around, solid),
    );
    const moved = Math.hypot(next.x - animal.x, next.z - animal.z);
    Object.assign(animal, { x: next.x, z: next.z, heading: next.heading });
    return moved;
  };

  const penOf = (animal: AnimalState, around: Surroundings) => around.pens.find((p) => p.id === animal.pen);
  const insidePen = (pen: { points: RoadPoint[] }, x: number, z: number) => distanceToFootprint(footprint(pen.points, 'pasture'), x, z) === 0;
  /** Un point au hasard dans le pré, à l'écart de sa clôture. */
  const inPen = (pen: { points: RoadPoint[] }): RoadPoint => {
    const area = footprint(pen.points, 'pasture');
    return footprintPoint(area, (random() * 2 - 1) * (area.hw - 1), (random() * 2 - 1) * (area.hd - 1));
  };

  const stepSheep = (animal: AnimalState, around: Surroundings, dt: number) => {
    const brain = brainOf(animal.id);
    animal.wool = Math.min(1, animal.wool + dt / WOOL_SECONDS);
    const wolf = animals
      .filter((a) => a.kind === 'wolf')
      .map((a) => ({ a, d: Math.hypot(a.x - animal.x, a.z - animal.z) }))
      .filter(({ d }) => d < SCARE_RANGE)
      .sort((p, q) => p.d - q.d)[0];
    const pen = penOf(animal, around);
    if (animal.pen !== undefined && !pen) animal.pen = undefined;
    // Un mouton bien au chaud dans son pré ne craint rien.
    const safe = pen !== undefined && insidePen(pen, animal.x, animal.z);
    if (wolf && !safe) {
      const [dx, dz] = [animal.x - wolf.a.x, animal.z - wolf.a.z];
      const moved = walkTo(animal, [animal.x + dx, animal.z + dz], SHEEP_FLEE, dt, around);
      animal.mood = moved > 0 ? 'run' : 'rest';
      brain.goal = null;
      return;
    }
    if (animal.pen === undefined) {
      const taken = (id: number) => animals.filter((a) => a.pen === id).length;
      const best = around.pens
        .filter((p) => taken(p.id) < PEN_CAPACITY && Math.hypot(p.points[0][0] - animal.x, p.points[0][1] - animal.z) <= PEN_RANGE)
        .sort((p, q) => Math.hypot(p.points[0][0] - animal.x, p.points[0][1] - animal.z) - Math.hypot(q.points[0][0] - animal.x, q.points[0][1] - animal.z))[0];
      if (best) {
        animal.pen = best.id;
        brain.goal = null;
      }
    }
    const current = penOf(animal, around);
    brain.timer -= dt;
    if (current && !insidePen(current, animal.x, animal.z)) {
      // Vers le pré, par le centre : la clôture basse laisse passer.
      const moved = walkTo(animal, current.points[0], SHEEP_PEN_WALK, dt, around);
      animal.mood = moved > 0 ? 'walk' : 'rest';
      return;
    }
    if (brain.goal) {
      const moved = walkTo(animal, brain.goal, current ? SHEEP_WALK * 0.8 : SHEEP_WALK, dt, around);
      animal.mood = moved > 0 ? 'walk' : 'rest';
      if (moved === 0 || Math.hypot(brain.goal[0] - animal.x, brain.goal[1] - animal.z) < 0.4) {
        brain.goal = null;
        brain.timer = 2 + random() * 5;
      }
      return;
    }
    animal.mood = 'rest';
    if (brain.timer <= 0) {
      const goal = current ? inPen(current) : scatter(brain.home, 7);
      // Pas dans l'eau : on broute là où l'on est.
      if (riverDistance(around.rivers, goal[0], goal[1]) > RIVER_HALF_WIDTH + 1) brain.goal = goal;
      else brain.timer = 2;
    }
  };

  /** Le loup a-t-il une proie, et laquelle. */
  const preyOf = (animal: AnimalState, around: Surroundings) => {
    const reach = around.night ? AGGRO_NIGHT : AGGRO_DAY;
    const players = around.players
      .filter((p) => (hp.get(p.id) ?? PLAYER_MAX_HP) > 0 && !down.has(p.id))
      .map((p) => ({ kind: 'player' as const, id: p.id, x: p.x, z: p.z, d: Math.hypot(p.x - animal.x, p.z - animal.z) }))
      .filter(({ d }) => d <= reach);
    const sheep = animals
      .filter((a) => a.kind === 'sheep' && !(penOf(a, around) && insidePen(penOf(a, around)!, a.x, a.z)))
      .map((a) => ({ kind: 'sheep' as const, id: a.id, x: a.x, z: a.z, d: Math.hypot(a.x - animal.x, a.z - animal.z) }))
      .filter(({ d }) => d <= AGGRO_SHEEP);
    // Un joueur proche passe avant : il fait plus de bruit qu'un mouton.
    return [...players, ...sheep].sort((p, q) => (p.kind === q.kind ? p.d - q.d : p.kind === 'player' ? -1 : 1))[0];
  };

  const events = (): AnimalEvents => ({ hurt: [], down: [], revived: [] });

  const stepWolf = (animal: AnimalState, around: Surroundings, dt: number, out: AnimalEvents) => {
    const brain = brainOf(animal.id);
    brain.cooldown = Math.max(0, brain.cooldown - dt);
    brain.calm = Math.max(0, brain.calm - dt);
    brain.attack = Math.max(0, brain.attack - dt);
    if (brain.stagger > 0) {
      brain.stagger -= dt;
      animal.mood = 'rest';
      return;
    }
    const far = Math.hypot(animal.x - brain.home[0], animal.z - brain.home[1]) > LEASH;
    if (far && brain.calm === 0) brain.calm = 10;
    const prey = brain.calm > 0 ? undefined : preyOf(animal, around);
    if (prey) {
      brain.chasing = prey.id;
      if (prey.d <= BITE_REACH) {
        // Face à sa proie : il la regarde et mord.
        animal.heading = Math.atan2(prey.x - animal.x, prey.z - animal.z);
        if (brain.cooldown === 0) {
          brain.cooldown = BITE_COOLDOWN;
          brain.attack = 0.35;
          if (prey.kind === 'player') {
            out.hurt.push({ player: prey.id, damage: WOLF_BITE });
          } else {
            const sheep = animals.find((a) => a.id === prey.id);
            if (sheep && (sheep.hp -= WOLF_BITE) <= 0) remove(sheep);
          }
        }
        animal.mood = brain.attack > 0 ? 'attack' : 'rest';
      } else {
        animal.mood = walkTo(animal, [prey.x, prey.z], WOLF_RUN, dt, around) > 0 ? 'run' : 'rest';
      }
      return;
    }
    brain.chasing = null;
    brain.timer -= dt;
    const toHome = brain.calm > 0 && far;
    if (toHome || brain.goal) {
      const goal = toHome ? brain.home : brain.goal!;
      const moved = walkTo(animal, goal, toHome ? WOLF_RUN * 0.6 : WOLF_WALK, dt, around);
      animal.mood = moved > 0 ? (toHome ? 'run' : 'walk') : 'rest';
      if (moved === 0 || Math.hypot(goal[0] - animal.x, goal[1] - animal.z) < 0.5) {
        brain.goal = null;
        brain.timer = 3 + random() * 6;
      }
      return;
    }
    animal.mood = 'rest';
    if (brain.timer <= 0) brain.goal = scatter(brain.home, 12);
  };

  const remove = (animal: AnimalState) => {
    const index = animals.indexOf(animal);
    if (index < 0) return;
    animals.splice(index, 1);
    brains.delete(animal.id);
    replacements.push({ kind: animal.kind, left: animal.kind === 'sheep' ? REPLACE_SHEEP : REPLACE_WOLF });
  };

  return {
    animals,
    hp,
    step(dt, around) {
      const out = events();
      for (const animal of [...animals]) {
        if (animal.kind === 'sheep') stepSheep(animal, around, dt);
        else stepWolf(animal, around, dt, out);
      }

      // Points de vie : coups reçus, soins lents, chute et relèvement.
      for (const { id } of around.players) if (!hp.has(id)) hp.set(id, PLAYER_MAX_HP);
      for (const { player, damage } of out.hurt) {
        hp.set(player, Math.max(0, (hp.get(player) ?? PLAYER_MAX_HP) - damage));
        quiet.set(player, 0);
        if (hp.get(player) === 0 && !down.has(player)) {
          down.set(player, REVIVE_SECONDS);
          out.down.push(player);
        }
      }
      for (const [player, left] of down) {
        if (left > dt) down.set(player, left - dt);
        else {
          down.delete(player);
          hp.set(player, PLAYER_MAX_HP);
          out.revived.push(player);
        }
      }
      for (const [player, life] of hp) {
        if (life <= 0 || life >= PLAYER_MAX_HP) continue;
        const calm = (quiet.get(player) ?? 0) + dt;
        quiet.set(player, calm);
        if (calm >= REGEN_AFTER + REGEN_EVERY) {
          hp.set(player, life + 1);
          quiet.set(player, REGEN_AFTER);
        }
      }

      // Les animaux disparus finissent par être remplacés.
      for (const wait of [...replacements]) {
        if ((wait.left -= dt) > 0) continue;
        replacements.splice(replacements.indexOf(wait), 1);
        const [x, z] = wait.kind === 'wolf' ? places.dens[Math.floor(random() * places.dens.length)] : places.any();
        make(wait.kind, [x, z]);
      }
      return out;
    },
    strike(id, from) {
      const wolf = animals.find((a) => a.id === id && a.kind === 'wolf');
      if (!wolf || Math.hypot(wolf.x - from.x, wolf.z - from.z) > AXE_REACH + 1) return { hit: false, killed: false };
      wolf.hp -= AXE_DAMAGE;
      if (wolf.hp <= 0) {
        remove(wolf);
        return { hit: true, killed: true };
      }
      // Sonné et repoussé.
      const brain = brainOf(wolf.id);
      brain.stagger = STAGGER;
      const length = Math.hypot(wolf.x - from.x, wolf.z - from.z) || 1;
      wolf.x += ((wolf.x - from.x) / length) * KNOCKBACK;
      wolf.z += ((wolf.z - from.z) / length) * KNOCKBACK;
      return { hit: true, killed: false };
    },
    shear(id) {
      const sheep = animals.find((a) => a.id === id && a.kind === 'sheep');
      if (!sheep || sheep.wool < 0.99) return 0;
      sheep.wool = 0;
      return WOOL_YIELD;
    },
    adopt(list) {
      animals.length = 0;
      brains.clear();
      // Rien à reprendre : une nouvelle faune.
      if (list.length === 0) return populate();
      for (const state of list) {
        animals.push({ ...state });
        brains.set(state.id, {
          home: [state.x, state.z],
          timer: random() * 3,
          goal: null,
          cooldown: 0,
          stagger: 0,
          calm: 0,
          attack: 0,
          chasing: null,
        });
        nextId = Math.max(nextId, state.id + 1);
      }
    },
    snapshot: () => animals.map((a) => ({ ...a, x: round(a.x), z: round(a.z), heading: round(a.heading), wool: round(a.wool) })),
  };
}
