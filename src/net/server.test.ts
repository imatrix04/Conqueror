/// <reference types="node" />
// Le vrai serveur de partie, avec de vraies connexions sur cette machine.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, serverUrl, type Connection } from './client';
import { PROTOCOL, type ServerMessage } from './protocol';

const { startServer, PROTOCOL: SERVER_PROTOCOL } = createRequire(import.meta.url)('../../electron/server.cjs');

let server: { port: number; close(): Promise<void> };
beforeAll(async () => {
  server = await startServer({ seed: 42, root: '.', port: 0 });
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

  it('ne sert aucun fichier hors du dossier du jeu', async () => {
    const response = await fetch(`http://127.0.0.1:${server.port}/..%2f..%2fpackage.json`);
    expect(response.status).toBe(404);
  });
});
