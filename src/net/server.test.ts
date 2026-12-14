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
    dan.connection.send({ type: 'build', kind: 'road', points });
    await until(() => [dan, eve].every((p) => p.received.some((m) => m.type === 'built')));

    const late = await join('Fay');
    expect(late.connection.welcome.constructions).toEqual([{ id: 1, kind: 'road', points }]);

    eve.connection.send({ type: 'erase', id: 1 });
    dan.connection.send({ type: 'erase', id: 1 });
    await until(() => dan.received.some((m) => m.type === 'erase' && m.id === 1));
    expect(eve.received.filter((m) => m.type === 'built')).toHaveLength(1);
    expect((await join('Gil')).connection.welcome.constructions).toEqual([]);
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
    const kim = await join('Kim');
    const id = kim.connection.welcome.id;
    kim.connection.send({ type: 'state', x: 0, z: 0, heading: 0, walking: false });
    kim.connection.send({ type: 'take', tree: 20, x: 1, z: 0 }); // pas encore abattu
    const storageAt = (x: number) => ({ type: 'build' as const, kind: 'storage' as const, points: [[x, 0], [x, -1]] as [number, number][] });
    kim.connection.send(storageAt(-3)); // sans bois : refusé
    // Trois arbres, soit 9 bois : 6 pour l'entrepôt, 3 à y déposer.
    for (const tree of [20, 21, 22]) {
      kim.connection.send({ type: 'fell', tree, x: 1, z: 0 });
      kim.connection.send({ type: 'take', tree, x: 1, z: 0 });
    }
    kim.connection.send(storageAt(3));
    await until(() => kim.received.some((m) => m.type === 'built' && m.construction.kind === 'storage'));
    const built = kim.received.find((m) => m.type === 'built' && m.construction.kind === 'storage');
    const storage = built?.type === 'built' ? built.construction.id : 0;

    kim.connection.send({ type: 'store', id: storage });
    await until(() => kim.received.some((m) => m.type === 'stored' && m.stock === 3 && m.player === id));
    kim.connection.send({ type: 'erase', id: storage }); // plein : refusé

    const late = await join('Lou');
    expect(late.connection.welcome.constructions.find((c) => c.id === storage)?.stock).toBe(3);
    expect(kim.received.filter((m) => m.type === 'taken')).toHaveLength(3);
    expect(kim.received.filter((m) => m.type === 'built' && m.construction.kind === 'storage')).toHaveLength(1);
    expect(kim.received).toContainEqual({ type: 'spent', player: id, carried: 3, stocks: [] });
  });

  it('fait payer les clôtures et repousser les arbres dont la souche reste', async () => {
    await server.close();
    server = await startServer({ seed: 42, root: '.', port: 0, regrowSeconds: 0.4 });
    const max = await join('Max');
    const id = max.connection.welcome.id;
    const send = max.connection.send;
    send({ type: 'state', x: 30, z: 30, heading: 0, walking: false });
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
