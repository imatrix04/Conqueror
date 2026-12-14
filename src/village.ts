// La vie du village : chaque joueur fait travailler les habitants de ses maisons,
// et diffuse leurs positions aux autres.
import type { Construction } from './game/constructions';
import { CROPS, stageOf, type Crop, type Food } from './game/farming';
import { HOUSE_RESIDENTS, residentPose, type ResidentPose } from './game/house';
import { isKept, roomIn, stepWorker, WORKER_SPEED, type Job, type Task, type Worker, type WorkerWorld } from './game/jobs';
import { movePlayer, PLAYER_RADIUS, PLAYER_SPEED } from './game/movement';
import type { River } from './game/rivers';
import type { RoadPoint } from './game/roads';
import { footprint, footprintPoint, isPlot } from './game/storage';
import { alliedHalls, isAlly, TERRITORY_RADIUS, type Builder } from './game/territory';
import { TREE_RADIUS, type Tree } from './game/trees';

export interface Villager extends ResidentPose {
  /** En train de travailler sur place : il fait le geste. */
  working: boolean;
}

export interface ResidentState extends Villager {
  house: number;
  resident: number;
}

interface VillageOptions {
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
  const houses = () => constructions().filter((c) => c.kind === 'house');
  const storages = () => constructions().filter((c) => c.kind === 'storage' && isAlly(builder(), c.owner));
  const withRoom = () =>
    storages().filter((s) => roomIn(s.stock ?? 0, isKept(s.id, constructions(), (o) => isAlly(builder(), o))) > 0);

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
    const todo = fields.filter((f) => (ripe(f) || !f.crop) && !claimed(f.points[0]));
    const field = nearest(todo.filter(ripe).length > 0 ? todo.filter(ripe) : todo, worker, (f) => f.points[0]);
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

  /** Le magasinier rejoint son entrepôt et y reste. */
  const keeperTask = (worker: Worker, house: Construction, resident: number): Task | null => {
    const keepers = houses()
      .filter((h) => isAlly(builder(), h.owner))
      .flatMap((h) => (h.jobs ?? []).map((job, i) => (job === 'storekeeper' ? keyOf(h.id, i) : null)))
      .filter((key) => key !== null);
    const storage = storages()[keepers.indexOf(keyOf(house.id, resident))];
    if (!storage) return null;
    const at = front(storage, 0.6, 1.2);
    if (Math.hypot(at[0] - worker.x, at[1] - worker.z) <= 0.3) return null;
    return { at, seconds: 1, stillValid: () => storages().some((s) => s.id === storage.id), complete: () => null };
  };

  /** Marche avec les mêmes obstacles que le joueur, et contourne s'il piétine. */
  const walk = (from: Worker, [x, z]: RoadPoint, dt: number) => {
    const blocking = constructions();
    const world = {
      rivers: [...rivers],
      trees: trees.filter((_, i) => standing(i)),
      fences: blocking.filter((c) => c.kind === 'fence'),
      storages: blocking.filter((c) => isPlot(c) && c.kind !== 'field'),
    };
    const distance = Math.hypot(x - from.x, z - from.z) || 1;
    const step = Math.min(dt, distance / WORKER_SPEED) * (WORKER_SPEED / PLAYER_SPEED);
    const direction = { x: (x - from.x) / distance, z: (z - from.z) / distance };
    const start = { x: from.x, z: from.z, heading: 0 };
    let next = movePlayer(start, direction, step, world);
    if (Math.hypot(next.x - from.x, next.z - from.z) < step * PLAYER_SPEED * 0.4) {
      const [sin, cos] = [Math.sin(1.3), Math.cos(1.3)];
      next = movePlayer(start, { x: direction.x * cos - direction.z * sin, z: direction.x * sin + direction.z * cos }, step, world);
    }
    return { x: next.x, z: next.z };
  };

  const stroll = (house: Construction, resident: number): Villager => ({
    ...residentPose(house.points, house.id, resident, Date.now() / 1000),
    working: false,
  });

  return {
    update(dt) {
      const mine = houses().filter((h) => h.owner === builder().me);
      const present = new Set<string>();
      for (const house of mine) {
        for (let resident = 0; resident < HOUSE_RESIDENTS; resident++) {
          const job = house.jobs?.[resident] ?? 'idle';
          if (job === 'idle') continue;
          const key = keyOf(house.id, resident);
          present.add(key);
          let worker = workers.get(key);
          if (!worker || worker.job !== job) {
            const from = stroll(house, resident);
            worker = { x: from.x, z: from.z, activity: { phase: 'idle' }, job, heading: from.heading, walking: false };
          }
          const world: WorkerWorld = {
            walk,
            nextTask: (w) =>
              job === 'lumberjack'
                ? lumberjackTask(w, house, resident)
                : job === 'farmer'
                  ? farmerTask(w, house, resident)
                  : keeperTask(w, house, resident),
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
      const key = keyOf(id, resident);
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
