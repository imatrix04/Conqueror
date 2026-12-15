import { describe, expect, it } from 'vitest';
import { seededRandom } from './core';
import { AXE_DAMAGE, createAnimals, PLAYER_MAX_HP, WOLF_HP, WOOL_YIELD, type Surroundings } from './animals';

const quiet = (over: Partial<Surroundings> = {}): Surroundings => ({
  rivers: [],
  trees: [],
  fences: [],
  buildings: [],
  pens: [],
  players: [],
  night: false,
  ...over,
});
const spawn = { x: 0, z: 0 };
const make = () => createAnimals(7, spawn, [], seededRandom(3));
/** Fait avancer la simulation de `seconds`, par pas de 0,1 s. */
const run = (sim: ReturnType<typeof make>, seconds: number, around: Surroundings) => {
  const events = { hurt: [] as { player: number; damage: number }[], down: [] as number[], revived: [] as number[] };
  for (let t = 0; t < seconds; t += 0.1) {
    const out = sim.step(0.1, around);
    events.hurt.push(...out.hurt);
    events.down.push(...out.down);
    events.revived.push(...out.revived);
  }
  return events;
};

describe('animaux', () => {
  it('peuple la carte de moutons et de loups', () => {
    const sim = make();
    expect(sim.animals.filter((a) => a.kind === 'sheep').length).toBeGreaterThanOrEqual(9);
    expect(sim.animals.filter((a) => a.kind === 'wolf')).toHaveLength(4);
  });

  it('place les mêmes animaux pour la même graine', () => {
    expect(make().snapshot()).toEqual(make().snapshot());
  });

  it('un loup mord le joueur qui s’approche, puis le laisse à terre', () => {
    const sim = make();
    const wolf = sim.animals.find((a) => a.kind === 'wolf')!;
    // Les autres loups sont loin : on les écarte pour ne suivre qu'un seul.
    sim.animals.splice(0, sim.animals.length, wolf);
    const player = { id: 1, x: wolf.x + 6, z: wolf.z };
    const events = run(sim, 30, quiet({ players: [player] }));
    expect(events.hurt.length).toBeGreaterThan(0);
    expect(events.down).toContain(1);
    expect(events.revived).toContain(1);
    expect(sim.hp.get(1)).toBeLessThanOrEqual(PLAYER_MAX_HP);
  });

  it('un loup ignore un joueur trop loin', () => {
    const sim = make();
    const wolf = sim.animals.find((a) => a.kind === 'wolf')!;
    sim.animals.splice(0, sim.animals.length, wolf);
    const events = run(sim, 10, quiet({ players: [{ id: 1, x: wolf.x + 30, z: wolf.z }] }));
    expect(events.hurt).toHaveLength(0);
  });

  it('un loup meurt après quelques coups de hache', () => {
    const sim = make();
    const wolf = sim.animals.find((a) => a.kind === 'wolf')!;
    const hits = Math.ceil(WOLF_HP / AXE_DAMAGE);
    // Chaque coup repousse le loup : on se replace à côté de lui.
    const near = () => ({ x: wolf.x + 1.5, z: wolf.z });
    for (let i = 1; i < hits; i++) expect(sim.strike(wolf.id, near())).toEqual({ hit: true, killed: false });
    expect(sim.strike(wolf.id, near())).toEqual({ hit: true, killed: true });
    expect(sim.animals.some((a) => a.id === wolf.id)).toBe(false);
  });

  it('un coup trop lointain ne touche pas', () => {
    const sim = make();
    const wolf = sim.animals.find((a) => a.kind === 'wolf')!;
    expect(sim.strike(wolf.id, { x: wolf.x + 20, z: wolf.z }).hit).toBe(false);
  });

  it('remplace plus tard un loup tué', () => {
    const sim = make();
    const wolf = sim.animals.find((a) => a.kind === 'wolf')!;
    for (let i = 0; i < 4; i++) sim.strike(wolf.id, { x: wolf.x + 1, z: wolf.z });
    expect(sim.animals.some((a) => a.id === wolf.id)).toBe(false);
    expect(sim.animals.filter((a) => a.kind === 'wolf')).toHaveLength(3);
    run(sim, 125, quiet());
    expect(sim.animals.filter((a) => a.kind === 'wolf')).toHaveLength(4);
  });

  it('la laine repousse après la tonte', () => {
    const sim = make();
    const sheep = sim.animals.find((a) => a.kind === 'sheep')!;
    sheep.wool = 1;
    expect(sim.shear(sheep.id)).toBe(WOOL_YIELD);
    expect(sim.shear(sheep.id)).toBe(0);
    run(sim, 160, quiet());
    expect(sheep.wool).toBe(1);
  });

  it('les moutons rejoignent un pré proche et y restent à l’abri des loups', () => {
    const sim = make();
    const sheep = sim.animals.filter((a) => a.kind === 'sheep');
    const flock = sheep[0];
    // Un pré à quelques pas du troupeau.
    const pen = { id: 9, points: [[flock.x + 8, flock.z], [flock.x + 8, flock.z + 1]] as [number, number][] };
    sim.animals.splice(0, sim.animals.length, ...sheep.slice(0, 3));
    run(sim, 40, quiet({ pens: [pen] }));
    for (const animal of sim.animals) {
      expect(animal.pen).toBe(9);
      expect(Math.abs(animal.x - pen.points[0][0])).toBeLessThanOrEqual(5.2);
      expect(Math.abs(animal.z - pen.points[0][1])).toBeLessThanOrEqual(4.2);
    }
  });

  it('un loup n’entre pas dans le pré', () => {
    const sim = make();
    const wolf = sim.animals.find((a) => a.kind === 'wolf')!;
    const sheep = sim.animals.find((a) => a.kind === 'sheep')!;
    const pen = { id: 4, points: [[wolf.x + 6, wolf.z], [wolf.x + 6, wolf.z + 1]] as [number, number][] };
    Object.assign(sheep, { x: pen.points[0][0], z: pen.points[0][1], pen: 4 });
    sim.animals.splice(0, sim.animals.length, wolf, sheep);
    run(sim, 20, quiet({ pens: [pen] }));
    expect(sheep.hp).toBeGreaterThan(0);
    expect(sim.animals).toContain(sheep);
  });
});
