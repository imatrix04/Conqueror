// Serveur d'une partie sur le réseau local : il distribue le jeu aux navigateurs
// relaie entre les joueurs leurs noms et leurs positions, et garde les constructions.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

/** À changer quand les messages ou la génération du monde changent : voir src/net/protocol.ts. */
const PROTOCOL = 6;
const DEFAULT_PORT = 7777;
const MAX_PLAYERS = 12;
const MAX_NAME = 16;
const MAX_CONSTRUCTIONS = 400;
/** Doit suivre BUILD_RANGE (src/game/constructions.ts), avec une marge pour le décalage réseau. */
const REACH = 14 + 3;
const KINDS = ['road', 'fence', 'storage'];
/** Doivent suivre CARRY_MAX et LOGS_PER_TREE (src/game/wood.ts). */
const CARRY_MAX = 9;
const LOGS_PER_TREE = 3;
const WOOD_PER_STUMP = 1;
/** Doit suivre REGROW_SECONDS (src/game/wood.ts). */
const REGROW_SECONDS = 180;
/** Doivent suivre src/game/economy.ts. */
const FENCE_SECTION = 1.6;
const SECTIONS_PER_WOOD = 2;
const STORAGE_COST = 6;
/** Distance du centre d'un entrepôt à laquelle on peut y déposer du bois, marge comprise. */
const STORE_REACH = 7;
/** Doit suivre CHOP_REACH (src/game/wood.ts), avec une marge pour le décalage réseau. */
const CHOP_REACH = 3 + 2;
/** Doit rester égal à MAX_ROAD_POINTS dans src/game/roads.ts. */
const MAX_ROAD_POINTS = 200;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function serveFiles(root) {
  return (request, response) => {
    let file;
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      file = path.join(root, pathname === '/' ? 'index.html' : pathname);
    } catch {
      file = undefined;
    }
    // Rien en dehors du dossier du jeu.
    if (!file || !file.startsWith(root + path.sep)) {
      response.writeHead(404).end();
      return;
    }
    fs.readFile(file, (error, content) => {
      if (error) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      response.end(content);
    });
  };
}

/** Nom affichable, et différent de ceux déjà pris. */
function uniqueName(wanted, taken) {
  const base = String(wanted ?? '').replace(/\p{C}/gu, '').trim().slice(0, MAX_NAME) || 'Joueur';
  let name = base;
  for (let i = 2; taken.includes(name); i++) name = `${base} (${i})`;
  return name;
}

/** Un tracé reçu d'un joueur : des couples de nombres, en quantité raisonnable. */
function validRoad(points) {
  return (
    Array.isArray(points) &&
    points.length >= 2 &&
    points.length <= MAX_ROAD_POINTS &&
    points.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) < 1000))
  );
}

/** Vrai si le point est assez près du joueur pour qu'il puisse y travailler. */
const reaches = (player, [x, z]) => player.state !== null && Math.hypot(x - player.state.x, z - player.state.z) <= REACH;

function fenceCost(points) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const full = Math.floor(length / FENCE_SECTION);
  const sections = Math.max(1, full + (length - full * FENCE_SECTION > FENCE_SECTION / 4 ? 1 : 0));
  return Math.ceil(sections / SECTIONS_PER_WOOD);
}

/** Adresses IPv4 de la machine, les plus probables d'un réseau domestique d'abord. */
function localAddresses() {
  const rank = (address) => (address.startsWith('192.168.') ? 0 : address.startsWith('10.') ? 1 : 2);
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((net) => net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.'))
    .map((net) => net.address)
    .sort((a, b) => rank(a) - rank(b));
}

function startServer({ seed, root, port = DEFAULT_PORT, regrowSeconds = REGROW_SECONDS }) {
  const server = http.createServer(serveFiles(path.resolve(root)));
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  /** socket -> joueur, pour ceux qui ont donné leur nom. */
  const players = new Map();
  let nextId = 1;
  /** id -> construction. */
  const constructions = new Map();
  let nextConstructionId = 1;
  /** Numéros des arbres abattus. */
  const felled = new Set();
  /** Arbres dont les bûches ont été ramassées. */
  const taken = new Set();
  /** Arbres dont la souche a été arrachée. */
  const uprooted = new Set();
  /** Arbre abattu -> minuterie de sa repousse. */
  const regrowing = new Map();
  /** id de joueur -> bois porté (perdu s\'il quitte la partie). */
  const carried = new Map();

  const send = (socket, message) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const broadcast = (message, except) => {
    for (const socket of players.keys()) if (socket !== except) send(socket, message);
  };

  function receive(socket, data) {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    const player = players.get(socket);

    if (message?.type === 'hello' && !player) {
      const refuse = (reason) => {
        send(socket, { type: 'error', message: reason });
        socket.close();
      };
      if (message.protocol !== PROTOCOL) return refuse("Version du jeu différente de celle de l'hôte.");
      if (players.size >= MAX_PLAYERS) return refuse('La partie est complète.');
      const others = [...players.values()];
      const joined = { id: nextId++, name: uniqueName(message.name, others.map((p) => p.name)), state: null };
      players.set(socket, joined);
      send(socket, { type: 'welcome', id: joined.id, name: joined.name, seed, players: others, constructions: [...constructions.values()], felled: [...felled], taken: [...taken], uprooted: [...uprooted] });
      broadcast({ type: 'join', player: joined }, socket);
    } else if (message?.type === 'state' && player) {
      const { x, z, heading, walking } = message;
      if (![x, z, heading].every(Number.isFinite)) return;
      player.state = { x, z, heading, walking: walking === true };
      broadcast({ type: 'state', id: player.id, ...player.state }, socket);
    } else if (message?.type === 'build' && player) {
      const { kind, points } = message;
      if (constructions.size >= MAX_CONSTRUCTIONS || !KINDS.includes(kind) || !validRoad(points)) return;
      if (!points.every((point) => reaches(player, point))) return;
      if (kind !== 'road') {
        // Payée avec le bois porté, puis avec les entrepôts.
        const cost = kind === 'fence' ? fenceCost(points) : STORAGE_COST;
        const load = carried.get(player.id) ?? 0;
        const storages = [...constructions.values()].filter((c) => c.kind === 'storage');
        if (cost > storages.reduce((sum, s) => sum + s.stock, load)) return;
        let due = Math.max(0, cost - load);
        const stocks = [];
        for (const storage of storages) {
          const used = Math.min(storage.stock, due);
          if (used === 0) continue;
          due -= used;
          storage.stock -= used;
          stocks.push([storage.id, storage.stock]);
        }
        carried.set(player.id, Math.max(0, load - cost));
        broadcast({ type: 'spent', player: player.id, carried: carried.get(player.id), stocks });
      }
      const construction = { id: nextConstructionId++, kind, points };
      if (kind === 'storage') construction.stock = 0;
      constructions.set(construction.id, construction);
      // Envoyée à tous, auteur compris : chacun l'applique dans le même ordre.
      broadcast({ type: 'built', construction });
    } else if (message?.type === 'fell' && player) {
      const { tree, x, z } = message;
      if (!Number.isInteger(tree) || tree < 0 || tree > 10000 || felled.has(tree) || !player.state) return;
      if (!(Math.hypot(x - player.state.x, z - player.state.z) <= CHOP_REACH)) return;
      felled.add(tree);
      broadcast({ type: 'felled', tree });
      const regrow = () => {
        felled.delete(tree);
        taken.delete(tree);
        regrowing.delete(tree);
        broadcast({ type: 'regrown', tree });
      };
      regrowing.set(tree, setTimeout(regrow, regrowSeconds * 1000));
    } else if (message?.type === 'uproot' && player) {
      const { tree, x, z } = message;
      const load = carried.get(player.id) ?? 0;
      if (!felled.has(tree) || uprooted.has(tree) || load + WOOD_PER_STUMP > CARRY_MAX || !player.state) return;
      if (!(Math.hypot(x - player.state.x, z - player.state.z) <= CHOP_REACH)) return;
      uprooted.add(tree);
      clearTimeout(regrowing.get(tree));
      regrowing.delete(tree);
      carried.set(player.id, load + WOOD_PER_STUMP);
      broadcast({ type: 'uprooted', tree, player: player.id });
    } else if (message?.type === 'take' && player) {
      const { tree, x, z } = message;
      const load = carried.get(player.id) ?? 0;
      if (!felled.has(tree) || taken.has(tree) || load + LOGS_PER_TREE > CARRY_MAX || !player.state) return;
      if (!(Math.hypot(x - player.state.x, z - player.state.z) <= CHOP_REACH)) return;
      taken.add(tree);
      carried.set(player.id, load + LOGS_PER_TREE);
      broadcast({ type: 'taken', tree, player: player.id });
    } else if (message?.type === 'store' && player) {
      const target = constructions.get(message.id);
      const load = carried.get(player.id) ?? 0;
      if (target?.kind !== 'storage' || load === 0 || !player.state) return;
      const [[x, z]] = target.points;
      if (Math.hypot(x - player.state.x, z - player.state.z) > STORE_REACH) return;
      target.stock += load;
      carried.set(player.id, 0);
      broadcast({ type: 'stored', id: target.id, stock: target.stock, player: player.id });
    } else if (message?.type === 'erase' && player) {
      const target = constructions.get(message.id);
      if (!target || !target.points.some((point) => reaches(player, point))) return;
      // Un entrepôt plein ne se démolit pas : son bois serait perdu.
      if (target.stock > 0) return;
      constructions.delete(message.id);
      broadcast({ type: 'erase', id: message.id });
    }
  }

  sockets.on('connection', (socket) => {
    socket.alive = true;
    socket.on('pong', () => (socket.alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('message', (data) => receive(socket, data));
    socket.on('close', () => {
      const player = players.get(socket);
      if (!player) return;
      players.delete(socket);
      broadcast({ type: 'leave', id: player.id });
    });
  });

  server.on('upgrade', (request, socket, head) => {
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws));
  });

  // Écarte les joueurs disparus sans prévenir (Wi-Fi coupé, mise en veille).
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!socket.alive) socket.terminate();
      else {
        socket.alive = false;
        socket.ping();
      }
    }
  }, 5000);

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const timer of regrowing.values()) clearTimeout(timer);
      for (const socket of sockets.clients) socket.terminate();
      server.close(() => resolve());
      server.closeAllConnections();
    });

  return new Promise((resolve, reject) => {
    server.once('error', (error) => {
      clearInterval(heartbeat);
      reject(error);
    });
    server.listen(port, '0.0.0.0', () => resolve({ port: server.address().port, close }));
  });
}

module.exports = { startServer, localAddresses, PROTOCOL, DEFAULT_PORT };
