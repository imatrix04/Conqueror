// Serveur d'une partie sur le réseau local : il distribue le jeu aux navigateurs
// et relaie entre les joueurs leurs noms et leurs positions.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

/** À changer quand les messages ou la génération du monde changent : voir src/net/protocol.ts. */
const PROTOCOL = 1;
const DEFAULT_PORT = 7777;
const MAX_PLAYERS = 12;
const MAX_NAME = 16;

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

/** Adresses IPv4 de la machine, les plus probables d'un réseau domestique d'abord. */
function localAddresses() {
  const rank = (address) => (address.startsWith('192.168.') ? 0 : address.startsWith('10.') ? 1 : 2);
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((net) => net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.'))
    .map((net) => net.address)
    .sort((a, b) => rank(a) - rank(b));
}

function startServer({ seed, root, port = DEFAULT_PORT }) {
  const server = http.createServer(serveFiles(path.resolve(root)));
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  /** socket -> joueur, pour ceux qui ont donné leur nom. */
  const players = new Map();
  let nextId = 1;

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
      send(socket, { type: 'welcome', id: joined.id, name: joined.name, seed, players: others });
      broadcast({ type: 'join', player: joined }, socket);
    } else if (message?.type === 'state' && player) {
      const { x, z, heading, walking } = message;
      if (![x, z, heading].every(Number.isFinite)) return;
      player.state = { x, z, heading, walking: walking === true };
      broadcast({ type: 'state', id: player.id, ...player.state }, socket);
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
