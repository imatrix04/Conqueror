/// <reference types="node" />
// Le vrai serveur de partie, avec de vraies connexions sur cette machine.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, serverUrl, type Connection } from './client';
import { createWorld } from '../game/world';
import { PROTOCOL, type ServerMessage } from './protocol';

const { startServer, PROTOCOL: SERVER_PROTOCOL } = createRequire(import.meta.url)('../../electron/server.cjs');

let server: { port: number; close(): Promise<void> };
beforeAll(async () => {
  server = await startServer({ seed: 42, root: '.', port: 0, regrowSeconds: 0.4 });
});
afterAll(() => server.close());

const join = async (name: string) => {
  const connection = await connect(`127.0.0.1:${server.port}`, name);
  const received: ServerMessage[] = [];
  connection.listen((message) => received.push(message), () => {});
  return { connection, received };
};
const until = (check: () => boolean) => expect.poll(check).toBe(true);

describe('serveur de partie', () => {
  it('complète les adresses saisies', () => {
    expect(serverUrl(' 192.168.1.12 ')).toBe('ws://192.168.1.12:7777');
    expect(serverUrl('http://192.168.1.12:8000/')).toBe('ws://192.168.1.12:8000');
  });

  it('parle la même version que le jeu', () => {
    expect(SERVER_PROTOCOL).toBe(PROTOCOL);
  });

  it('partage la carte, les noms, les positions et les départs', async () => {
    const alice = await join('Alice');
    const bob = await join('Alice');
    const welcome = (c: Connection) => c.welcome;
    expect(welcome(alice.connection).seed).toBe(42);
    expect(welcome(bob.connection).name).toBe('Alice (2)');
    expect(welcome(bob.connection).players.map((p) => p.name)).toEqual(['Alice']);
    await until(() => alice.received.some((m) => m.type === 'join'));

    bob.connection.send({ type: 'state', x: 1, z: 2, heading: 0, walking: true });
    await until(() => alice.received.some((m) => m.type === 'state' && m.x === 1 && m.z === 2));
    expect(bob.received.some((m) => m.type === 'state')).toBe(false);

    const carol = await join('Carol');
    expect(carol.connection.welcome.players[1].state).toMatchObject({ x: 1, z: 2 });
  });

  it('partage les constructions faites près de soi, y compris avec un joueur arrivé après', async () => {
    const dan = await join('Dan');
    const eve = await join('Eve');
    const points: [number, number][] = [[0, 0], [1, 0], [2, 1]];
    dan.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    eve.connection.send({ type: 'state', x: 60, z: 60, heading: 0, walking: false });
    // Eve est trop loin : ni construction ni effacement.
    eve.connection.send({ type: 'build', kind: 'road', points });
    // Sans hôtel de ville, rien ne se construit.
    const hall: [number, number][] = [[0, 0], [0, -1]];
    dan.connection.send({ type: 'build', kind: 'road', points });
    dan.connection.send({ type: 'build', kind: 'townhall', points: hall });
    dan.connection.send({ type: 'build', kind: 'road', points });
    await until(() => [dan, eve].every((p) => p.received.filter((m) => m.type === 'built').length === 2));

    const late = await join('Fay');
    expect(late.connection.welcome.constructions).toEqual([
      { id: 1, kind: 'townhall', points: hall, owner: dan.connection.welcome.id },
      { id: 2, kind: 'road', points, owner: dan.connection.welcome.id },
    ]);
    dan.connection.send({ type: 'erase', id: 1 }); // une route en dépend : refusé

    eve.connection.send({ type: 'erase', id: 2 });
    dan.connection.send({ type: 'erase', id: 2 });
    await until(() => dan.received.some((m) => m.type === 'erase' && m.id === 2));
    expect(dan.received.filter((m) => m.type === 'erase')).toHaveLength(1);
    expect((await join('Gil')).connection.welcome.constructions).toEqual([
      { id: 1, kind: 'townhall', points: hall, owner: dan.connection.welcome.id },
    ]);
  });

  it("abat un arbre proche pour tout le monde", async () => {
    const hal = await join('Hal');
    const ivy = await join('Ivy');
    hal.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    hal.connection.send({ type: 'fell', tree: 9, x: 40, z: 0 });
    hal.connection.send({ type: 'fell', tree: 7, x: 2, z: 0 });
    await until(() => ivy.received.some((m) => m.type === 'felled' && m.tree === 7));
    expect((await join('Jo')).connection.welcome.felled).toEqual([7]);
  });

  it('suit le bois ramassé puis entreposé', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const founder = await join('Dan');
    founder.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    founder.connection.send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    await until(() => founder.received.some((m) => m.type === 'built'));
    const kim = await join('Kim');
    const id = kim.connection.welcome.id;
    kim.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    kim.connection.send({ type: 'build', kind: 'townhall', points: [[8, 8], [8, 7]] }); // trop près de Dan
    kim.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    kim.connection.send({ type: 'take', tree: 20, x: 1, z: 0 }); // pas encore abattu
    const storageAt = (x: number) => ({ type: 'build' as const, kind: 'storage' as const, points: [[x, 0], [x, -1]] as [number, number][] });
    kim.connection.send(storageAt(-3)); // sans bois : refusé
    // Trois arbres, soit 9 bois : 6 pour l'entrepôt, 3 à y déposer.
    for (const tree of [20, 21, 22]) {
      kim.connection.send({ type: 'fell', tree, x: 1, z: 0 });
      kim.connection.send({ type: 'take', tree, x: 1, z: 0 });
    }
    kim.connection.send(storageAt(3)); // village d'un autre : refusé
    // Coop avec un nouveau venu qui a son propre village.
    const zoe = await join('Zoe');
    zoe.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    zoe.connection.send({ type: 'coop-request', to: id });
    await until(() => kim.received.some((m) => m.type === 'coop-request'));
    kim.connection.send({ type: 'coop-answer', from: zoe.connection.welcome.id, accept: true });
    await until(() => zoe.received.some((m) => m.type === 'coop'));
    const dan = founder;
    dan.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    dan.connection.send({ type: 'coop-leave' });
    kim.connection.send({ type: 'coop-leave' });
    await until(() => kim.received.some((m) => m.type === 'coop' && m.pairs.length === 0));
    kim.connection.send({ type: 'coop-request', to: dan.connection.welcome.id });
    await until(() => dan.received.some((m) => m.type === 'coop-request'));
    dan.connection.send({ type: 'coop-answer', from: id, accept: true });
    await until(() => kim.received.some((m) => m.type === 'coop' && m.pairs.length === 1));
    kim.connection.send(storageAt(3));
    await until(() => kim.received.some((m) => m.type === 'built' && m.construction.kind === 'storage'));
    const built = kim.received.find((m) => m.type === 'built' && m.construction.kind === 'storage');
    const storage = built?.type === 'built' ? built.construction.id : 0;

    kim.connection.send({ type: 'store', id: storage });
    await until(() => kim.received.some((m) => m.type === 'stored' && m.stock.wood === 3 && m.player === id));
    kim.connection.send({ type: 'erase', id: storage }); // plein : refusé

    const late = await join('Lou');
    expect(late.connection.welcome.constructions.find((c) => c.id === storage)?.stock).toMatchObject({ wood: 3, wheat: 0, potato: 0 });
    expect(kim.received.filter((m) => m.type === 'taken')).toHaveLength(3);
    expect(kim.received.filter((m) => m.type === 'built' && m.construction.kind === 'storage')).toHaveLength(1);
    expect(kim.received).toContainEqual({ type: 'spent', player: id, carried: 3, stocks: [] });
  });

  it('fait payer 1 bois le lampadaire', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const nia = await join('Nia');
    const send = nia.connection.send;
    const lamp = (x: number) => ({ type: 'build' as const, kind: 'lamp' as const, points: [[x, 3], [x, 2]] as [number, number][] });
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    send(lamp(2)); // sans bois : refusé
    send({ type: 'fell', tree: 0, x: 1, z: 0 });
    send({ type: 'take', tree: 0, x: 1, z: 0 });
    send(lamp(2));
    send({ type: 'build', kind: 'lamp', points: [[2, 3]] }); // un seul point : refusé
    await until(() => nia.received.some((m) => m.type === 'built' && m.construction.kind === 'lamp'));
    expect(nia.received.filter((m) => m.type === 'built' && m.construction.kind === 'lamp')).toHaveLength(1);
    expect(nia.received).toContainEqual({ type: 'spent', player: nia.connection.welcome.id, carried: 2, stocks: [] });
  });

  it('moud le blé en farine quand un meunier tient le moulin', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, growthScale: 0.004, arrivalSeconds: 0.05, millSeconds: 0.1 });
    const ned = await join('Ned');
    const send = ned.connection.send;
    let tree = 0;
    const gather = (trees: number) => {
      for (let i = 0; i < trees; i++, tree++) {
        send({ type: 'fell', tree, x: 1, z: 0 });
        send({ type: 'take', tree, x: 1, z: 0 });
      }
    };
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    gather(3);
    send({ type: 'build', kind: 'storage', points: [[6, 0], [6, -1]] }); // 6 bois
    send({ type: 'store', id: 2 });
    gather(3);
    send({ type: 'build', kind: 'house', points: [[-6, 0], [-6, -1]] }); // 8 bois
    send({ type: 'store', id: 2 });
    gather(3);
    // 12 bois pour le moulin : 9 portés, le reste pris dans l'entrepôt.
    send({ type: 'build', kind: 'mill', points: [[0, 8], [0, 9]] });
    send({ type: 'build', kind: 'field', points: [[4, 5], [4, 4]] });
    await until(() => ned.received.some((m) => m.type === 'built' && m.construction.kind === 'field'));
    const ids = ned.received.flatMap((m) => (m.type === 'built' ? [[m.construction.kind, m.construction.id] as const] : []));
    const idOf = (kind: string) => ids.find(([k]) => k === kind)![1];

    send({ type: 'sow', id: idOf('field'), crop: 'wheat' });
    await new Promise((resolve) => setTimeout(resolve, 450));
    send({ type: 'harvest', id: idOf('field') });
    await until(() => ned.received.some((m) => m.type === 'harvested'));
    // Sans meunier, le blé reste intact ; avec un quota de meuniers, il se moud.
    await until(() => ned.received.filter((m) => m.type === 'arrival').length >= 1);
    send({ type: 'quota', job: 'miller', count: 1 });
    await until(() => ned.received.some((m) => m.type === 'stocks' && m.stocks.some(([, stock]) => stock.flour >= 1)));
    const grains = ned.received.flatMap((m) => (m.type === 'stocks' ? m.stocks.map(([, stock]) => stock) : []));
    expect(grains[0].wheat).toBeLessThanOrEqual(2);
  });

  it('range la pierre minée dans un entrepôt, dans la limite du rocher', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const ota = await join('Ota');
    const send = ota.connection.send;
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    send({ type: 'mine', rock: 3, x: 1, z: 0 }); // pas d'entrepôt : refusé
    for (const tree of [0, 1]) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
    }
    send({ type: 'build', kind: 'storage', points: [[6, 0], [6, -1]] });
    send({ type: 'mine', rock: 3, x: 1, z: 0 });
    send({ type: 'mine', rock: 3, x: 90, z: 0 }); // trop loin : refusé
    await until(() => ota.received.some((m) => m.type === 'mined'));
    const events = () => ota.received.filter((m) => m.type === 'mined');
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({ rock: 3, amount: 2, stocks: [[2, expect.objectContaining({ stone: 2 })]] });
    const late = await join('Pam');
    expect(late.connection.welcome.mined).toEqual([[3, 2]]);
  });

  it('fait miner un habitant mineur, pas les autres', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, arrivalSeconds: 0.05 });
    const ivo = await join('Ivo');
    const send = ivo.connection.send;
    let tree = 0;
    const gather = (trees: number) => {
      for (let i = 0; i < trees; i++, tree++) {
        send({ type: 'fell', tree, x: 1, z: 0 });
        send({ type: 'take', tree, x: 1, z: 0 });
      }
    };
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    gather(3);
    send({ type: 'build', kind: 'storage', points: [[6, 0], [6, -1]] });
    send({ type: 'store', id: 2 });
    gather(3);
    send({ type: 'build', kind: 'house', points: [[-6, 0], [-6, -1]] });
    await until(() => ivo.received.some((m) => m.type === 'arrival'));
    send({ type: 'store', id: 2 }); // le bois porté rejoint l'entrepôt : de la place pour en porter 9 de plus
    gather(3);
    send({ type: 'build', kind: 'quarry', points: [[0, 8], [0, 7]] });
    await until(() => ivo.received.some((m) => m.type === 'built' && m.construction?.kind === 'quarry'));
    const mines = () => ivo.received.filter((m) => m.type === 'mined');
    send({ type: 'work', id: 3, resident: 0, action: 'mine', target: 5, x: 3, z: 3 }); // sans métier : refusé
    send({ type: 'quota', job: 'miner', count: 1 });
    await until(() => ivo.received.some((m) => m.type === 'workforce' && m.houses.some((h) => h.jobs.includes('miner'))));
    const resident = ivo.received.flatMap((m) => (m.type === 'workforce' ? m.houses.map((h) => h.jobs.indexOf('miner')) : [])).find((i) => i >= 0)!;
    send({ type: 'work', id: 3, resident, action: 'mine', target: 5, x: 90, z: 0 }); // hors de la zone de la carrière : refusé
    send({ type: 'work', id: 3, resident, action: 'mine', target: 5, x: 3, z: 3 });
    await until(() => mines().length === 1);
    expect(mines()[0]).toMatchObject({ rock: 5, amount: 2, player: 0, stocks: [[2, expect.objectContaining({ stone: 2 })]] });
  });

  it('déplace un bâtiment de son village, pas celui d’un autre', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const oto = await join('Oto');
    const pia = await join('Pia');
    for (const p of [oto, pia]) p.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    oto.connection.send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    await until(() => pia.received.some((m) => m.type === 'built'));
    pia.connection.send({ type: 'move', id: 1, points: [[5, 5], [5, 4]] }); // pas à elle
    oto.connection.send({ type: 'move', id: 1, points: [[40, 40], [40, 39]] }); // trop loin
    oto.connection.send({ type: 'move', id: 1, points: [[6, 0], [5, 0]] });
    await until(() => pia.received.some((m) => m.type === 'moved'));
    expect(pia.received.filter((m) => m.type === 'moved')).toHaveLength(1);
    expect((await join('Rui')).connection.welcome.constructions[0].points).toEqual([[6, 0], [5, 0]]);
  });

  it('fait pousser un champ puis le récolte', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, growthScale: 0.004 });
    const sam = await join('Sam');
    const id = sam.connection.welcome.id;
    const send = sam.connection.send;
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    send({ type: 'build', kind: 'field', points: [[6, 0], [6, -1]] });
    send({ type: 'sow', id: 2, crop: 'wheat' });
    send({ type: 'harvest', id: 2 }); // trop tôt
    send({ type: 'erase', id: 2 }); // semé : refusé
    await until(() => sam.received.some((m) => m.type === 'sown'));
    const late = await join('Tia');
    expect(late.connection.welcome.constructions[1]).toMatchObject({ kind: 'field', crop: 'wheat' });

    await new Promise((resolve) => setTimeout(resolve, 450));
    send({ type: 'harvest', id: 2 }); // aucun entrepôt pour ranger la récolte : elle attend dans le champ
    // 6 bois pour l'entrepôt.
    for (const tree of [0, 1]) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
    }
    send({ type: 'build', kind: 'storage', points: [[-6, 0], [-6, -1]] });
    await until(() => sam.received.some((m) => m.type === 'built' && m.construction.kind === 'storage'));
    send({ type: 'limit', id: 3, item: 'wheat', value: 3 });
    await until(() => sam.received.some((m) => m.type === 'limited' && m.limits.wheat === 3));
    send({ type: 'limit', id: 3, item: 'wheat', value: 40 }); // au-delà de la place partagée : refusé
    send({ type: 'harvest', id: 2 });
    await until(() => sam.received.some((m) => m.type === 'harvested' && m.player === id));
    // Limité à 3 : seuls 3 des 4 épis rentrent.
    const harvest = sam.received.find((m) => m.type === 'harvested');
    expect(harvest).toMatchObject({ amount: 3, stocks: [[3, expect.objectContaining({ wood: 0, wheat: 3 })]] });
    expect(sam.received.filter((m) => m.type === 'harvested')).toHaveLength(1);
    expect(sam.received.filter((m) => m.type === 'limited')).toHaveLength(1);
    expect(sam.received.some((m) => m.type === 'erase')).toBe(false);
  });

  it('donne un métier aux habitants et limite la place des entrepôts', async () => {
    await server.close();
    // Dans la forêt d'une scierie, les arbres sont replantés vite ; ailleurs, très lentement.
    server = await startServer({ seed: 42, root: '.', port: 0, arrivalSeconds: 0.05, regrowSeconds: 600, forestSeconds: 0.3 });
    const lea = await join('Lea');
    const send = lea.connection.send;
    const built = () => lea.received.flatMap((m) => (m.type === 'built' ? [m.construction] : []));
    // Seuls les dépôts des habitants (joueur 0) comptent ici.
    const stocks = () => lea.received.flatMap((m) => (m.type === 'stored' && m.player === 0 ? [m.stock.wood] : []));
    const trees = createWorld(42).trees.map((tree, index) => ({ index, x: tree.x, z: tree.z }));
    // La scierie va là où la forêt est la plus dense, à portée de l'hôtel de ville.
    const around = (cx: number, cz: number) => trees.filter((tree) => tree.index >= 20 && Math.hypot(tree.x - cx, tree.z - cz) < 15);
    const spots = Array.from({ length: 11 }, (_, i) => i - 5).flatMap((i) => Array.from({ length: 11 }, (_, j) => [i * 4, j * 4 - 20] as const));
    const [sx, sz] = spots.filter(([cx, cz]) => Math.hypot(cx, cz) < 25).sort((a, b) => around(...b).length - around(...a).length)[0];
    const forest = around(sx, sz).slice(0, 20);
    const outside = trees.find((tree) => tree.index >= 20 && Math.hypot(tree.x - sx, tree.z - sz) > 25)!;
    expect(forest).toHaveLength(20);
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    // 6 bois pour l'entrepôt, 8 pour la maison.
    for (let tree = 0; tree < 5; tree++) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
      if (tree === 1) send({ type: 'build', kind: 'storage', points: [[6, 0], [6, -1]] });
    }
    send({ type: 'build', kind: 'house', points: [[-6, 0], [-6, -1]] });
    await until(() => built().length === 3);
    const [, storage, house] = built();
    // 10 bois pour la scierie : on en range une partie dans l'entrepôt, le reste est porté.
    for (const tree of [5, 6]) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
    }
    send({ type: 'store', id: storage.id });
    for (const tree of [7, 8, 9]) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
    }
    // On construit à portée : le joueur va sur place.
    send({ type: 'state', x: sx, z: sz, heading: 0, walking: false });
    send({ type: 'build', kind: 'sawmill', points: [[sx, sz], [sx, sz - 1]] });
    await until(() => built().length === 4);
    // La maison est vide à sa construction ; les habitants arrivent ensuite, deux au plus.
    expect(house.jobs).toEqual([]);
    const arrivals = () => lea.received.filter((m) => m.type === 'arrival');
    await until(() => arrivals().length === 2);
    expect(arrivals().at(-1)).toMatchObject({ id: house.id, jobs: ['idle', 'idle'] });

    // Toute la place au bois (50), puis bûcheron : il remplit l'entrepôt jusqu'à 50.
    for (const item of ['wheat', 'potato', 'flour', 'wool', 'stone'] as const) send({ type: 'limit', id: storage.id, item, value: 0 });
    send({ type: 'limit', id: storage.id, item: 'wood', value: 50 });
    // Sans métier, un habitant ne fait rien.
    const jobs = () => lea.received.flatMap((m) => (m.type === 'workforce' ? m.houses.filter((h) => h.id === house.id).map((h) => h.jobs) : [])).at(-1) ?? [];
    const cut = (tree: { index: number; x: number; z: number }) => {
      const resident = Math.max(0, jobs().indexOf('lumberjack'));
      send({ type: 'work', id: house.id, resident, action: 'fell', target: tree.index, x: tree.x, z: tree.z });
      send({ type: 'work', id: house.id, resident, action: 'deliver', target: storage.id });
    };
    cut(forest[0]);
    send({ type: 'quota', job: 'lumberjack', count: 1 });
    await until(() => jobs().includes('lumberjack'));
    expect(jobs().filter((job) => job !== 'idle')).toHaveLength(1);
    // Hors de la forêt de la scierie, il n'abat rien.
    cut(outside);
    for (let tree = 1; tree <= 18; tree++) cut(forest[tree]);
    await until(() => stocks().length === 18);
    expect(stocks().at(-1)).toBe(50);
    expect(lea.received.some((m) => m.type === 'felled' && m.tree === outside.index)).toBe(false);
    // Les arbres de la forêt sont replantés presque aussitôt.
    await until(() => lea.received.some((m) => m.type === 'regrown' && m.tree === forest[1].index));

    send({ type: 'quota', job: 'storekeeper', count: 1 });
    await until(() => jobs().includes('storekeeper') && jobs().includes('lumberjack'));
    send({ type: 'limit', id: storage.id, item: 'wood', value: 100 });
    cut(forest[19]);
    await until(() => stocks().at(-1) === 53);
  });

  it('fait manger les habitants, qui meurent sans nourriture', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, mealSeconds: 0.1, arrivalSeconds: 0.01 });
    const uma = await join('Uma');
    const send = uma.connection.send;
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    for (let tree = 0; tree < 3; tree++) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
    }
    send({ type: 'build', kind: 'house', points: [[-6, 0], [-6, -1]] });
    const meals = () => uma.received.flatMap((m) => (m.type === 'meal' ? [m.houses[0].needs] : [])).filter((needs) => needs.length === 2);
    await until(() => meals().some((needs) => needs.every((n) => n.dead)));
    expect(meals()[0]).toEqual([
      { satisfaction: 50, missed: 1, dead: false },
      { satisfaction: 50, missed: 1, dead: false },
    ]);
  });

  it('désigne un gardien des animaux, relaie ses animaux et transmet les coups de hache', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const ana = await join('Ana');
    const ben = await join('Ben');
    const anaId = ana.connection.welcome.id;
    expect(ana.connection.welcome.keeper).toBe(anaId);
    expect(ben.connection.welcome.keeper).toBe(anaId);

    const wolf = { id: 5, kind: 'wolf' as const, x: 1, z: 0, heading: 0, hp: 8, wool: 0, mood: 'rest' as const };
    ana.connection.send({ type: 'animals', animals: [wolf], hp: [[anaId, 20]], revived: [] });
    await until(() => ben.received.some((m) => m.type === 'animals' && m.animals.length === 1));
    // Seul le gardien décide des animaux.
    ben.connection.send({ type: 'animals', animals: [], hp: [], revived: [] });
    ben.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    ben.connection.send({ type: 'strike', id: 5 });
    await until(() => ana.received.some((m) => m.type === 'strike' && m.id === 5 && m.player === ben.connection.welcome.id));
    expect(ana.received.some((m) => m.type === 'animals')).toBe(false);
    // Trop loin du loup : le coup n'arrive pas.
    ben.connection.send({ type: 'state', x: 50, z: 50, heading: 0, walking: false });
    ben.connection.send({ type: 'strike', id: 5 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ana.received.filter((m) => m.type === 'strike')).toHaveLength(1);

    // Un arrivant tardif voit les animaux connus.
    const cy = await join('Cy');
    expect(cy.connection.welcome.animals).toHaveLength(1);
    expect(cy.connection.welcome.keeper).toBe(anaId);
  });

  it('range la laine d’un mouton tondu dans les entrepôts, une seule fois', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const lia = await join('Lia');
    const id = lia.connection.welcome.id;
    const send = lia.connection.send;
    send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[0, 0], [0, -1]] });
    for (const tree of [20, 21]) {
      send({ type: 'fell', tree, x: 1, z: 0 });
      send({ type: 'take', tree, x: 1, z: 0 });
    }
    send({ type: 'build', kind: 'storage', points: [[6, 0], [6, -1]] });
    await until(() => lia.received.filter((m) => m.type === 'built').length === 2);
    const sheep = { id: 7, kind: 'sheep' as const, x: 1, z: 0, heading: 0, hp: 4, wool: 1, mood: 'rest' as const };
    const young = { ...sheep, id: 8, wool: 0.4 };
    send({ type: 'animals', animals: [sheep, young], hp: [[id, 20]], revived: [] });
    // Le serveur ne connaît pas encore la laine : attendre qu'il ait reçu la liste.
    await new Promise((resolve) => setTimeout(resolve, 50));
    send({ type: 'shear', id: 8 }); // pas prête
    send({ type: 'shear', id: 7 });
    await until(() => lia.received.some((m) => m.type === 'sheared'));
    const shorn = lia.received.filter((m) => m.type === 'sheared');
    expect(shorn).toHaveLength(1);
    expect(shorn[0]).toMatchObject({ id: 7, player: id, amount: 2 });
    // Le gardien n'a pas encore vu : sa liste montre encore la laine, le serveur la corrige.
    send({ type: 'animals', animals: [sheep, young], hp: [], revived: [] });
    send({ type: 'shear', id: 7 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(lia.received.filter((m) => m.type === 'sheared')).toHaveLength(1);
  });

  it('laisse refuser une demande de coop', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0 });
    const ana = await join('Ana');
    const ben = await join('Ben');
    const [a, b] = [ana.connection.welcome.id, ben.connection.welcome.id];
    ana.connection.send({ type: 'coop-answer', from: b, accept: true }); // sans demande : ignoré
    ana.connection.send({ type: 'coop-request', to: b });
    await until(() => ben.received.some((m) => m.type === 'coop-request' && m.from === a));
    ben.connection.send({ type: 'coop-answer', from: a, accept: false });
    await until(() => ana.received.some((m) => m.type === 'coop-refused' && m.by === b));
    expect((await join('Cid')).connection.welcome.coop).toEqual([]);
  });

  it('fait payer les clôtures et repousser les arbres dont la souche reste', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, regrowSeconds: 0.4 });
    const max = await join('Max');
    const id = max.connection.welcome.id;
    const send = max.connection.send;
    send({ type: 'state', x: 30, z: 30, heading: 0, walking: false });
    send({ type: 'build', kind: 'townhall', points: [[25, 30], [25, 29]] });
    const fence: [number, number][] = [[30, 30], [33, 30]];
    send({ type: 'build', kind: 'fence', points: fence }); // sans bois en poche ni en stock à proximité
    for (const tree of [40, 41]) send({ type: 'fell', tree, x: 31, z: 30 });
    send({ type: 'uproot', tree: 40, x: 31, z: 30 });
    await until(() => max.received.some((m) => m.type === 'uprooted' && m.tree === 40 && m.player === id));
    await until(() => max.received.some((m) => m.type === 'regrown' && m.tree === 41));
    expect(max.received.some((m) => m.type === 'regrown' && m.tree === 40)).toBe(false);
    expect((await join('Nia')).connection.welcome.uprooted).toContain(40);
  });

  it('ne sert aucun fichier hors du dossier du jeu', async () => {
    const response = await fetch(`http://127.0.0.1:${server.port}/..%2f..%2fpackage.json`);
    expect(response.status).toBe(404);
  });
});
