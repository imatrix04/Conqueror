/// <reference types="node" />
// Le vrai serveur de partie, avec de vraies connexions sur cette machine.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, serverUrl, type Connection } from './client';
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
    expect(late.connection.welcome.constructions.find((c) => c.id === storage)?.stock).toEqual({ wood: 3, wheat: 0, potato: 0 });
    expect(kim.received.filter((m) => m.type === 'taken')).toHaveLength(3);
    expect(kim.received.filter((m) => m.type === 'built' && m.construction.kind === 'storage')).toHaveLength(1);
    expect(kim.received).toContainEqual({ type: 'spent', player: id, carried: 3, stocks: [] });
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
    expect(harvest).toMatchObject({ amount: 3, stocks: [[3, { wood: 0, wheat: 3, potato: 0 }]] });
    expect(sam.received.filter((m) => m.type === 'harvested')).toHaveLength(1);
    expect(sam.received.filter((m) => m.type === 'limited')).toHaveLength(1);
    expect(sam.received.some((m) => m.type === 'erase')).toBe(false);
  });

  it('donne un métier aux habitants et limite la place des entrepôts', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, arrivalSeconds: 0.05 });
    const lea = await join('Lea');
    const send = lea.connection.send;
    const built = () => lea.received.flatMap((m) => (m.type === 'built' ? [m.construction] : []));
    const stocks = () => lea.received.flatMap((m) => (m.type === 'stored' ? [m.stock.wood] : []));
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
    // La maison est vide à sa construction ; les habitants arrivent ensuite, deux au plus.
    expect(house.jobs).toEqual([]);
    const arrivals = () => lea.received.filter((m) => m.type === 'arrival');
    await until(() => arrivals().length === 2);
    expect(arrivals().at(-1)).toMatchObject({ id: house.id, jobs: ['idle', 'idle'] });

    // Toute la place au bois (50), puis bûcheron : il remplit l'entrepôt jusqu'à 50.
    for (const item of ['wheat', 'potato'] as const) send({ type: 'limit', id: storage.id, item, value: 0 });
    send({ type: 'limit', id: storage.id, item: 'wood', value: 50 });
    // Sans métier, un habitant ne fait rien.
    const cut = (tree: number) => {
      send({ type: 'work', id: house.id, resident: 0, action: 'fell', target: tree });
      send({ type: 'work', id: house.id, resident: 0, action: 'deliver', target: storage.id });
    };
    cut(100);
    send({ type: 'job', id: house.id, resident: 0, job: 'lumberjack' });
    for (let tree = 101; tree <= 118; tree++) cut(tree);
    await until(() => stocks().length === 18);
    expect(stocks().at(-1)).toBe(50);

    send({ type: 'job', id: house.id, resident: 1, job: 'storekeeper' });
    send({ type: 'limit', id: storage.id, item: 'wood', value: 100 });
    cut(119);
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
