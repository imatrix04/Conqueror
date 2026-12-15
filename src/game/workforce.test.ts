import { describe, expect, it } from 'vitest';
import { assignJobs, noQuotas, type Candidate } from './workforce';

const person = (key: string, farmer: number, lumberjack: number, storekeeper = 0): Candidate => ({ key, skills: { farmer, lumberjack, storekeeper, miller: 0, miner: 0 } });

describe('répartition des métiers', () => {
  it('ne donne aucun métier sans quota', () => {
    const jobs = assignJobs([person('1-0', 0.9, 0.1)], noQuotas());
    expect(jobs.get('1-0')).toBe('idle');
  });

  it('choisit les plus doués pour chaque métier', () => {
    const people = [person('1-0', 0.9, 0.2), person('1-1', 0.3, 0.8), person('2-0', 0.5, 0.5)];
    const jobs = assignJobs(people, { farmer: 1, lumberjack: 1, storekeeper: 0, miller: 0, miner: 0 });
    expect(jobs.get('1-0')).toBe('farmer');
    expect(jobs.get('1-1')).toBe('lumberjack');
    expect(jobs.get('2-0')).toBe('idle');
  });

  it('respecte les quotas même s’il y a trop de monde pour un métier', () => {
    const people = [person('1-0', 0.9, 0), person('1-1', 0.8, 0), person('2-0', 0.7, 0)];
    const jobs = assignJobs(people, { farmer: 2, lumberjack: 0, storekeeper: 0, miller: 0, miner: 0 });
    expect([...jobs.values()].filter((j) => j === 'farmer')).toHaveLength(2);
    expect(jobs.get('2-0')).toBe('idle');
  });

  it('laisse des postes vides faute d’habitants', () => {
    const jobs = assignJobs([person('1-0', 0.5, 0.4)], { farmer: 3, lumberjack: 3, storekeeper: 3, miller: 0, miner: 0 });
    expect(jobs.get('1-0')).toBe('farmer');
  });
});
