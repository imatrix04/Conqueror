// Les métiers des habitants, et leur routine : aller travailler, puis rapporter.
import type { Construction } from './constructions';
import type { RoadPoint } from './roads';

export type Job = 'idle' | 'farmer' | 'lumberjack' | 'storekeeper' | 'miller' | 'miner';

export const JOB_NAMES: Record<Job, string> = {
  idle: 'Sans métier',
  farmer: 'Fermier',
  lumberjack: 'Bûcheron',
  storekeeper: 'Magasinier',
  miller: 'Meunier',
  miner: 'Mineur',
};

export const WORKER_SPEED = 2.2;
/** Distance à partir de laquelle on est arrivé. */
const ARRIVED = 0.3;
/** Au-delà, le trajet est jugé impossible (bloqué par un obstacle) et abandonné. */
const GIVE_UP = 45;

/**
 * Un entrepôt est tenu s'il y a assez de magasiniers : ils prennent les
 * entrepôts dans l'ordre de leur construction. `allied` : propriétaires qui
 * partagent ce village. Le serveur fait le même calcul.
 */
export function isKept(storage: number, constructions: readonly Construction[], allied: (owner?: number) => boolean): boolean {
  return isStaffed(storage, 'storage', 'storekeeper', constructions, allied);
}

/** Un moulin tourne s'il y a assez de meuniers : ils prennent les moulins dans l'ordre de leur construction. */
export function isRunning(mill: number, constructions: readonly Construction[], allied: (owner?: number) => boolean): boolean {
  return isStaffed(mill, 'mill', 'miller', constructions, allied);
}

/** Une scierie est en activité s'il y a assez de bûcherons : ils prennent les scieries dans l'ordre de leur construction. */
export function isSawing(sawmill: number, constructions: readonly Construction[], allied: (owner?: number) => boolean): boolean {
  return isStaffed(sawmill, 'sawmill', 'lumberjack', constructions, allied);
}

/** Une carrière est en activité s'il y a assez de mineurs : ils prennent les carrières dans l'ordre de leur construction. */
export function isQuarrying(quarry: number, constructions: readonly Construction[], allied: (owner?: number) => boolean): boolean {
  return isStaffed(quarry, 'quarry', 'miner', constructions, allied);
}

function isStaffed(
  id: number,
  kind: 'storage' | 'mill' | 'sawmill' | 'quarry',
  job: Job,
  constructions: readonly Construction[],
  allied: (owner?: number) => boolean,
): boolean {
  const ours = constructions.filter((c) => allied(c.owner));
  const buildings = ours.filter((c) => c.kind === kind).map((c) => c.id).sort((a, b) => a - b);
  const workers = ours.flatMap((c) => (c.kind === 'house' ? (c.jobs ?? []) : [])).filter((j) => j === job).length;
  const rank = buildings.indexOf(id);
  return rank >= 0 && rank < workers;
}

export interface Task {
  at: RoadPoint;
  /** Durée du travail sur place, en secondes. */
  seconds: number;
  /** Faux quand la cible n'a plus lieu d'être (arbre déjà abattu, champ récolté…). */
  stillValid(): boolean;
  /** Effet du travail terminé. Renvoie le lieu où rapporter la récolte, ou `null`. */
  complete(): { at: RoadPoint; deliver(): void } | null;
}

export type Activity =
  | { phase: 'idle' }
  | { phase: 'going'; task: Task; elapsed: number }
  | { phase: 'working'; task: Task; left: number }
  | { phase: 'returning'; at: RoadPoint; deliver(): void; elapsed: number };

export interface Worker {
  x: number;
  z: number;
  activity: Activity;
}

export interface WorkerWorld {
  /** Prochain travail pour cet ouvrier, ou `null` s'il n'y a rien à faire. */
  nextTask(worker: Worker): Task | null;
  /** Fait marcher l'ouvrier vers `to` en tenant compte des obstacles. */
  walk(from: Worker, to: RoadPoint, dt: number): { x: number; z: number };
}

/** Avance la routine d'un ouvrier de `dt` secondes. */
export function stepWorker(worker: Worker, world: WorkerWorld, dt: number): Worker {
  const { activity } = worker;
  const near = ([x, z]: RoadPoint) => Math.hypot(x - worker.x, z - worker.z) <= ARRIVED;
  const rest: Worker = { ...worker, activity: { phase: 'idle' } };

  if (activity.phase === 'idle') {
    const task = world.nextTask(worker);
    return task ? { ...worker, activity: { phase: 'going', task, elapsed: 0 } } : worker;
  }
  if (activity.phase === 'working') {
    if (!activity.task.stillValid()) return rest;
    const left = activity.left - dt;
    if (left > 0) return { ...worker, activity: { ...activity, left } };
    const result = activity.task.complete();
    return result ? { ...worker, activity: { phase: 'returning', ...result, elapsed: 0 } } : rest;
  }

  if (activity.phase === 'going') {
    if (!activity.task.stillValid() || activity.elapsed > GIVE_UP) return rest;
    if (near(activity.task.at)) return { ...worker, activity: { phase: 'working', task: activity.task, left: activity.task.seconds } };
    return { ...world.walk(worker, activity.task.at, dt), activity: { ...activity, elapsed: activity.elapsed + dt } };
  }

  if (near(activity.at) || activity.elapsed > GIVE_UP) {
    if (near(activity.at)) activity.deliver();
    return rest;
  }
  return { ...world.walk(worker, activity.at, dt), activity: { ...activity, elapsed: activity.elapsed + dt } };
}
