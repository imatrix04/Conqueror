import { describe, expect, it } from 'vitest';
import { stepWorker, WORKER_SPEED, type Task, type Worker, type WorkerWorld } from './jobs';
import type { RoadPoint } from './roads';
import { roomFor, storageCapacity } from './stock';

const walk = (from: Worker, [x, z]: RoadPoint, dt: number) => {
  const distance = Math.hypot(x - from.x, z - from.z);
  const step = Math.min(distance, WORKER_SPEED * dt) / (distance || 1);
  return { x: from.x + (x - from.x) * step, z: from.z + (z - from.z) * step };
};

describe('travail des habitants', () => {
  it('agrandit un entrepôt tenu par un magasinier', () => {
    expect(storageCapacity(false)).toBe(50);
    expect(storageCapacity(true)).toBe(100);
    const full = { stock: { wood: 38 }, limits: { wood: 100 } };
    expect(roomFor(full, 'wood', false)).toBe(12);
    expect(roomFor(full, 'wood', true)).toBe(62);
  });

  it('fait aller au travail, travailler, puis rapporter', () => {
    let cut = false;
    let delivered = 0;
    const tree: Task = {
      at: [6, 0],
      seconds: 2,
      stillValid: () => !cut,
      complete: () => {
        cut = true;
        return { at: [0, 0], deliver: () => delivered++ };
      },
    };
    const world: WorkerWorld = { nextTask: () => (cut ? null : tree), walk };
    let worker: Worker = { x: 0, z: 0, activity: { phase: 'idle' } };
    for (let i = 0; i < 200; i++) worker = stepWorker(worker, world, 0.1);
    expect(cut).toBe(true);
    expect(delivered).toBe(1);
    expect(worker.activity.phase).toBe('idle');
    expect(worker.x).toBeLessThan(0.5);
  });

  it('abandonne une cible disparue', () => {
    let alive = true;
    const task: Task = { at: [20, 0], seconds: 1, stillValid: () => alive, complete: () => null };
    const world: WorkerWorld = { nextTask: () => (alive ? task : null), walk };
    let worker: Worker = { x: 0, z: 0, activity: { phase: 'idle' } };
    for (let i = 0; i < 10; i++) worker = stepWorker(worker, world, 0.1);
    alive = false;
    worker = stepWorker(worker, world, 0.1);
    expect(worker.activity.phase).toBe('idle');
  });
});
