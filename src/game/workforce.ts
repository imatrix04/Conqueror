// La main-d'œuvre : le village fixe combien d'habitants font chaque métier, et
// les plus doués pour chacun sont choisis. Le serveur refait le même calcul :
// voir electron/server.cjs.
import type { Job } from './jobs';

export type WorkJob = Exclude<Job, 'idle'>;
export const WORK_JOBS: readonly WorkJob[] = ['farmer', 'lumberjack', 'storekeeper', 'miller', 'miner'];
export type Quotas = Record<WorkJob, number>;

export const noQuotas = (): Quotas => ({ farmer: 0, lumberjack: 0, storekeeper: 0, miller: 0, miner: 0 });
/** Plafond d'un quota, pour borner ce qu'un joueur peut demander. */
export const MAX_QUOTA = 50;

export interface Candidate {
  /** Identifiant stable : "maison-habitant". */
  key: string;
  /** Aptitude de 0 à 1 pour chaque métier. */
  skills: Record<WorkJob, number>;
}

/**
 * Répartit les habitants : on prend les couples (habitant, métier) du plus doué
 * au moins doué, tant que le métier a de la place et que l'habitant est libre.
 */
export function assignJobs(candidates: readonly Candidate[], quotas: Quotas): Map<string, Job> {
  const result = new Map<string, Job>(candidates.map((c) => [c.key, 'idle']));
  const left = { ...quotas };
  const pairs = candidates.flatMap((c) => WORK_JOBS.map((job, order) => ({ key: c.key, job, order, skill: c.skills[job] })));
  pairs.sort((a, b) => b.skill - a.skill || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || a.order - b.order);
  for (const { key, job } of pairs) {
    if (!(left[job] > 0) || result.get(key) !== 'idle') continue;
    result.set(key, job);
    left[job]--;
  }
  return result;
}
