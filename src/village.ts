// La vie du village : chaque joueur fait travailler les habitants de ses maisons,
// et diffuse leurs positions aux autres.
import type { Construction } from './game/constructions';
import { CROPS, stageOf, type Crop, type Food } from './game/farming';
import { residentPose, type ResidentPose } from './game/house';
import { isKept, stepWorker, WORKER_SPEED, type Job, type Task, type Worker, type WorkerWorld } from './game/jobs';
import { roomFor, type Item } from './game/stock';
import { movePlayer, PLAYER_RADIUS, PLAYER_SPEED } from './game/movement';
import { findPath, type Obstacles } from './game/path';
import { riverDistance, RIVER_HALF_WIDTH } from './game/rivers';
import type { River } from './game/rivers';
import { roadAt, ROAD_HALF_WIDTH, type RoadPoint } from './game/roads';
import { distanceToFootprint, footprint, footprintPoint, isSolid } from './game/storage';
import { alliedHalls, isAlly, TERRITORY_RADIUS, type Builder } from './game/territory';
import { TREE_RADIUS, type Tree } from './game/trees';

export interface Villager extends ResidentPose {
  /** En train de travailler sur place : il fait le geste. */
  working: boolean;
  /** Rentré dormir : on ne le voit plus. */
  asleep?: boolean;
}

/** Au-delà, un habitant qui n'a pas pu rejoindre sa porte est considéré rentré. */
const HOME_TIMEOUT = 45;

export interface ResidentState extends Villager {
  house: number;
  resident: number;
}

interface VillageOptions {
  /** Vrai la nuit : les habitants rentrent chez eux. */
  bedtime(): boolean;
  builder(): Builder;
  constructions(): readonly Construction[];
  trees: readonly Tree[];
  standing(index: number): boolean;
  rivers: readonly River[];
  food(): Food;
  /** Un bûcheron abat un arbre et emporte ses bûches. */
  fell(house: number, resident: number, tree: number): void;
  deliver(house: number, resident: number, storage: number): void;
  sow(house: number, resident: number, field: number, crop: Crop): void;
  harvest(house: number, resident: number, field: number): void;
}

export interface Village {
  update(dt: number): void;
  pose(house: number, resident: number): Villager;
  /** Positions de nos habitants au travail, à envoyer aux autres joueurs. */
  states(): ResidentState[];
  /** Positions reçues d'un autre joueur. */
  receive(states: readonly ResidentState[]): void;
}

const keyOf = (house: number, resident: number) => `${house}-${resident}`;

export function createVillage(options: VillageOptions): Village {
  const { builder, constructions, trees, standing, rivers, food } = options;
  const workers = new Map<string, Worker & { job: Job; heading: number; walking: boolean }>();
  const remote = new Map<string, ResidentState & { at: number }>();
  /** Dernière position montrée de chacun : on en repart pour rentrer ou sortir. */
  const shown = new Map<string, Villager>();
  /** Ceux qui vont se coucher, dorment, ou sortent au matin. */
  const sleepers = new Map<string, Villager & { time: number }>();
  const houses = () => constructions().filter((c) => c.kind === 'house');
  const storages = () => constructions().filter((c) => c.kind === 'storage' && isAlly(builder(), c.owner));
  const kept = (id: number) => isKept(id, constructions(), (o) => isAlly(builder(), o));
  const withRoom = (item: Item = 'wood') => storages().filter((s) => roomFor(s, item, kept(s.id)) > 0);

  /** Devant la façade d'un bâtiment. */
  const front = (c: Construction, out = 0.9, across = 0): RoadPoint => {
    const area = footprint(c.points, c.kind);
    return footprintPoint(area, across, area.hd + out);
  };
  const inVillage = ([x, z]: RoadPoint) =>
    alliedHalls(constructions(), builder()).some((h) => Math.hypot(x - h.points[0][0], z - h.points[0][1]) <= TERRITORY_RADIUS);
  /** Vrai si un autre ouvrier vise déjà cet endroit. */
  const claimed = (at: RoadPoint) =>
    [...workers.values()].some(
      ({ activity }) =>
        (activity.phase === 'going' || activity.phase === 'working') &&
        Math.hypot(activity.task.at[0] - at[0], activity.task.at[1] - at[1]) < 1.6,
    );
  const nearest = <T>(items: readonly T[], from: Worker, position: (item: T) => RoadPoint) =>
    [...items].sort((a, b) => {
      const d = ([x, z]: RoadPoint) => Math.hypot(x - from.x, z - from.z);
      return d(position(a)) - d(position(b));
    })[0] as T | undefined;

  const lumberjackTask = (worker: Worker, house: Construction, resident: number): Task | null => {
    if (withRoom().length === 0) return null;
    // On s'arrête au pied du tronc, du côté d'où l'on vient.
    const footOf = (index: number): RoadPoint => {
      const tree = trees[index];
      const [dx, dz] = [worker.x - tree.x, worker.z - tree.z];
      const reach = (PLAYER_RADIUS + TREE_RADIUS * tree.scale + 0.15) / (Math.hypot(dx, dz) || 1);
      return [tree.x + dx * reach, tree.z + dz * reach];
    };
    const free = trees
      .map((_, index) => index)
      .filter((i) => standing(i) && inVillage([trees[i].x, trees[i].z]) && !claimed([trees[i].x, trees[i].z]));
    const index = nearest(free, worker, (i) => [trees[i].x, trees[i].z]);
    if (index === undefined) return null;
    return {
      at: footOf(index),
      seconds: 5,
      stillValid: () => standing(index),
      complete: () => {
        options.fell(house.id, resident, index);
        const storage = nearest(withRoom(), worker, (s) => front(s));
        return storage ? { at: front(storage), deliver: () => options.deliver(house.id, resident, storage.id) } : null;
      },
    };
  };

  const farmerTask = (worker: Worker, house: Construction, resident: number): Task | null => {
    const fields = constructions().filter((c) => c.kind === 'field' && isAlly(builder(), c.owner));
    const ripe = (f: Construction) => f.crop !== undefined && stageOf(f.crop, (Date.now() - (f.sownAt ?? 0)) / 1000) === 3;
    const current = (id: number) => constructions().find((c) => c.id === id);
    // Une récolte sans place où la ranger attend dans le champ.
    const harvestable = (f: Construction) => ripe(f) && withRoom(f.crop).length > 0;
    const todo = fields.filter((f) => (harvestable(f) || !f.crop) && !claimed(f.points[0]));
    const field = nearest(todo.filter(harvestable).length > 0 ? todo.filter(harvestable) : todo, worker, (f) => f.points[0]);
    if (!field) return null;
    const harvesting = ripe(field);
    return {
      at: field.points[0],
      seconds: 3,
      stillValid: () => {
        const now = current(field.id);
        return now !== undefined && (harvesting ? ripe(now) : !now.crop);
      },
      complete: () => {
        // On sème ce dont on manque le plus.
        const crop = (Object.keys(CROPS) as Crop[]).sort((a, b) => food()[a] - food()[b])[0];
        if (harvesting) options.harvest(house.id, resident, field.id);
        else options.sow(house.id, resident, field.id, crop);
        return null;
      },
    };
  };

  /** Un habitant à son poste : il rejoint son bâtiment (le n-ième pour le n-ième) et y reste. */
  const postTask = (worker: Worker, house: Construction, resident: number, job: Job, kind: 'storage' | 'mill'): Task | null => {
    const staff = houses()
      .filter((h) => isAlly(builder(), h.owner))
      .flatMap((h) => (h.jobs ?? []).map((j, i) => (j === job ? keyOf(h.id, i) : null)))
      .filter((key) => key !== null);
    const building = constructions().filter((c) => c.kind === kind && isAlly(builder(), c.owner))[staff.indexOf(keyOf(house.id, resident))];
    if (!building) return null;
    const at = front(building, 0.6, 1.2);
    if (Math.hypot(at[0] - worker.x, at[1] - worker.z) <= 0.3) return null;
    return { at, seconds: 1, stillValid: () => constructions().some((c) => c.id === building.id), complete: () => null };
  };

  /** Ce que les habitants contournent : arbres, clôtures et bâtiments. L'eau se traverse à contrecœur. */
  const obstaclesNow = (): Obstacles => {
    const all = constructions();
    const buildings = all.filter(isSolid).map((c) => footprint(c.points, c.kind));
    const fences = all.filter((c) => c.kind === 'fence');
    const near = trees.filter((_, i) => standing(i));
    return {
      blocked: (x, z) =>
        near.some((t) => Math.hypot(t.x - x, t.z - z) < TREE_RADIUS * t.scale + PLAYER_RADIUS + 0.1) ||
        buildings.some((area) => distanceToFootprint(area, x, z) < PLAYER_RADIUS + 0.1) ||
        roadAt(fences, x, z, 0.8 - ROAD_HALF_WIDTH) !== undefined,
      cost: (x, z) => (riverDistance(rivers, x, z) < RIVER_HALF_WIDTH ? 6 : 1),
    };
  };

  /** Le chemin suivi par chaque habitant, recalculé de temps en temps. */
  const routes = new Map<string, { to: RoadPoint; path: RoadPoint[]; at: number }>();

  /** Suit le chemin, avec les mêmes collisions que le joueur. */
  const walk = (key: string, from: Worker, to: RoadPoint, dt: number) => {
    let route = routes.get(key);
    if (!route || Math.hypot(route.to[0] - to[0], route.to[1] - to[1]) > 0.1 || Date.now() - route.at > 4000) {
      route = { to, path: findPath([from.x, from.z], to, obstaclesNow()), at: Date.now() };
      routes.set(key, route);
    }
    while (route.path.length > 1 && Math.hypot(route.path[0][0] - from.x, route.path[0][1] - from.z) < 0.35) route.path.shift();
    const [x, z] = route.path[0];
    const blocking = constructions();
    const world = {
      rivers: [...rivers],
      trees: trees.filter((_, i) => standing(i)),
      fences: blocking.filter((c) => c.kind === 'fence'),
      storages: blocking.filter(isSolid),
    };
    const distance = Math.hypot(x - from.x, z - from.z) || 1;
    const step = Math.min(dt, distance / WORKER_SPEED) * (WORKER_SPEED / PLAYER_SPEED);
    const next = movePlayer(
      { x: from.x, z: from.z, heading: 0 },
      { x: (x - from.x) / distance, z: (z - from.z) / distance },
      step,
      world,
    );
    return { x: next.x, z: next.z };
  };

  const stroll = (house: Construction, resident: number): Villager => ({
    ...residentPose(house.points, house.id, resident, Date.now() / 1000),
    working: false,
  });

  const poseOf = (id: number, resident: number): Villager => {
    const key = keyOf(id, resident);
    const sleeper = sleepers.get(key);
    if (sleeper) return sleeper;
    const worker = workers.get(key);
    if (worker) {
      const { x, z, heading, walking, activity } = worker;
      return { x, z, heading, walking, working: activity.phase === 'working' };
    }
    const seen = remote.get(key);
    // Sans nouvelles récentes, l'habitant d'un autre joueur retourne flâner.
    if (seen && Date.now() - seen.at < 1500) return seen;
    const house = houses().find((h) => h.id === id);
    return house ? stroll(house, resident) : { x: 0, z: 0, heading: 0, walking: false, working: false };
  };

  /** Le seuil de la porte. */
  const door = (house: Construction) => front(house, 0.55, -0.6);

  /** Un pas vers `to` ; renvoie la nouvelle position et l'orientation. */
  const stepTo = (key: string, from: Villager & { time: number }, to: RoadPoint, dt: number) => {
    const next = walk(key, { x: from.x, z: from.z, activity: { phase: 'idle' } }, to, dt);
    const moved = Math.hypot(next.x - from.x, next.z - from.z);
    const heading = moved > 0.001 ? Math.atan2(next.x - from.x, next.z - from.z) : from.heading;
    return { ...from, ...next, heading, walking: moved > 0.001, time: from.time + dt };
  };

  /**
   * La nuit et le matin, pour tous les habitants visibles : chaque poste suit la
   * même horloge, il n'y a donc rien à échanger.
   */
  const rest = (dt: number) => {
    const bedtime = options.bedtime();
    for (const house of houses()) {
      for (let resident = 0; resident < (house.jobs?.length ?? 0); resident++) {
        const key = keyOf(house.id, resident);
        let sleeper = sleepers.get(key);
        if (bedtime) {
          // Un chargement en route est livré avant d'aller se coucher.
          if (workers.get(key)?.activity.phase === 'returning') continue;
          if (!sleeper) {
            const last = shown.get(key);
            const [x, z] = door(house);
            // Arrivé de nuit dans la partie : tout le monde dort déjà.
            sleeper = last
              ? { ...last, working: false, asleep: false, time: 0 }
              : { x, z, heading: 0, walking: false, working: false, asleep: true, time: 0 };
            workers.delete(key);
          }
          if (!sleeper.asleep) {
            const to = door(house);
            sleeper =
              Math.hypot(to[0] - sleeper.x, to[1] - sleeper.z) < 0.4 || sleeper.time > HOME_TIMEOUT
                ? { ...sleeper, walking: false, asleep: true }
                : stepTo(key, sleeper, to, dt);
          }
          sleepers.set(key, sleeper);
        } else if (sleeper) {
          // Au matin : ceux qui ont un métier repartent de la porte, les autres sortent flâner.
          if ((house.jobs?.[resident] ?? 'idle') !== 'idle') {
            sleepers.delete(key);
            continue;
          }
          const goal = residentPose(house.points, house.id, resident, Date.now() / 1000);
          const out = stepTo(key, { ...sleeper, asleep: false, time: sleeper.asleep ? 0 : sleeper.time }, [goal.x, goal.z], dt);
          if (Math.hypot(goal.x - out.x, goal.z - out.z) < 0.5 || out.time > HOME_TIMEOUT) sleepers.delete(key);
          else sleepers.set(key, out);
        }
      }
    }
  };

  return {
    update(dt) {
      rest(dt);
      const mine = houses().filter((h) => h.owner === builder().me);
      const present = new Set<string>();
      for (const house of mine) {
        for (let resident = 0; resident < (house.jobs?.length ?? 0); resident++) {
          const job = house.jobs?.[resident] ?? 'idle';
          if (job === 'idle') continue;
          const key = keyOf(house.id, resident);
          // Couché : plus de travail, sauf finir de rapporter ce qu'on porte.
          if (sleepers.has(key) || (options.bedtime() && workers.get(key)?.activity.phase !== 'returning')) continue;
          present.add(key);
          let worker = workers.get(key);
          if (!worker || worker.job !== job) {
            const from = shown.get(key) ?? stroll(house, resident);
            worker = { x: from.x, z: from.z, activity: { phase: 'idle' }, job, heading: from.heading, walking: false };
          }
          const world: WorkerWorld = {
            walk: (from, to, step) => walk(key, from, to, step),
            nextTask: (w) =>
              job === 'lumberjack'
                ? lumberjackTask(w, house, resident)
                : job === 'farmer'
                  ? farmerTask(w, house, resident)
                  : job === 'miller'
                    ? postTask(w, house, resident, 'miller', 'mill')
                    : postTask(w, house, resident, 'storekeeper', 'storage'),
          };
          const next = stepWorker(worker, world, dt);
          const moved = Math.hypot(next.x - worker.x, next.z - worker.z);
          let heading = moved > 0.001 ? Math.atan2(next.x - worker.x, next.z - worker.z) : worker.heading;
          if (next.activity.phase === 'working') {
            const [tx, tz] = next.activity.task.at;
            if (Math.hypot(tx - next.x, tz - next.z) > 0.1) heading = Math.atan2(tx - next.x, tz - next.z);
          }
          workers.set(key, { ...next, job, heading, walking: moved > 0.001 });
        }
      }
      for (const key of workers.keys()) if (!present.has(key)) workers.delete(key);
    },
    pose(id, resident) {
      const at = poseOf(id, resident);
      shown.set(keyOf(id, resident), at);
      return at;
    },
    states: () =>
      [...workers].map(([key, { x, z, heading, walking, activity }]) => {
        const [house, resident] = key.split('-').map(Number);
        return { house, resident, x, z, heading, walking, working: activity.phase === 'working' };
      }),
    receive(states) {
      for (const state of states) remote.set(keyOf(state.house, state.resident), { ...state, at: Date.now() });
    },
  };
}
