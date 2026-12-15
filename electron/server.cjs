// Serveur d'une partie sur le réseau local : il distribue le jeu aux navigateurs
// relaie entre les joueurs leurs noms et leurs positions, et garde les constructions.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

/** À changer quand les messages ou la génération du monde changent : voir src/net/protocol.ts. */
const PROTOCOL = 18;
const DEFAULT_PORT = 7777;
const MAX_PLAYERS = 12;
const MAX_NAME = 16;
const MAX_CONSTRUCTIONS = 1500;
/** Doit suivre BUILD_RANGE (src/game/constructions.ts), avec une marge pour le décalage réseau. */
const REACH = 14 + 3;
/** Doivent suivre src/game/plants.ts. */
const PLANT_KINDS = ['hydrangea', 'fern', 'lavender', 'sunflower', 'rose'];
const PLANT_COST = 1;
const KINDS = ['road', 'fence', 'storage', 'townhall', 'field', 'house', 'lamp', 'mill', 'pasture', 'sawmill', 'quarry', 'raise', 'lower', 'level', ...PLANT_KINDS];
const HOUSE_COST = 8;
const LAMP_COST = 1;
const MILL_COST = 12;
const PASTURE_COST = 5;
const SAWMILL_COST = 10;
const QUARRY_COST = 12;
/** Doivent suivre src/game/sawmill.ts. */
const SAWMILL_RADIUS = 16;
const FOREST_REGROW_SECONDS = 40;
/** Doit suivre src/game/quarry.ts. */
const QUARRY_RADIUS = 18;
/** Doivent suivre src/game/animals.ts. */
const AXE_REACH = 2.8;
const SHEAR_REACH = 2.8;
const WOOL_YIELD = 2;
/** Un moulin tenu par un meunier transforme MILL_WHEAT de blé en MILL_FLOUR de farine toutes les MILL_SECONDS. */
const MILL_SECONDS = 20;
const MILL_WHEAT = 2;
const MILL_FLOUR = 1;
/** Doivent suivre src/game/jobs.ts et src/game/stock.ts. */
const JOBS = ['idle', 'farmer', 'lumberjack', 'storekeeper', 'miller', 'miner'];
/** Doivent suivre src/game/workforce.ts et src/game/people.ts. */
const WORK_JOBS = ['farmer', 'lumberjack', 'storekeeper', 'miller', 'miner'];
const MAX_QUOTA = 50;
const noise = (a, b) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;
const skillOf = (seed, house, resident, job) => noise(((seed % 977) + house * 13) * 5 + resident, 20 + WORK_JOBS.indexOf(job));
/** Les plus doués d'abord, comme assignJobs (src/game/workforce.ts). */
function assignJobs(candidates, quotas) {
  const result = new Map(candidates.map((c) => [c.key, 'idle']));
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
const ITEMS = ['wood', 'wheat', 'potato', 'flour', 'wool', 'stone'];
const STORAGE_CAPACITY = 50;
const KEPT_CAPACITY = 100;
const DEFAULT_LIMITS = { wood: 16, wheat: 8, potato: 8, flour: 6, wool: 6, stone: 6 };
/** Doivent suivre src/game/needs.ts. */
const MEAL_SECONDS = 200;
/** Doivent suivre src/game/house.ts. */
const HOUSE_RESIDENTS = 2;
const ARRIVAL_SECONDS = 90;
const STARVE_AFTER = 5;
const START_SATISFACTION = 70;
/** Doit suivre TERRITORY_RADIUS (src/game/territory.ts). */
const TERRITORY_RADIUS = 35;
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
/** Doit suivre CROPS (src/game/farming.ts). */
const CROPS = { wheat: { seconds: 90, yield: 4 }, potato: { seconds: 120, yield: 6 } };
/** Distance du centre d'un champ à laquelle on peut semer ou récolter, marge comprise. */
const FARM_REACH = 7;
/** Distance du centre d'un entrepôt à laquelle on peut y déposer du bois, marge comprise. */
const STORE_REACH = 7;
/** Doit suivre CHOP_REACH (src/game/wood.ts), avec une marge pour le décalage réseau. */
const CHOP_REACH = 3.8 + 2;
/** Doivent suivre src/game/rocks.ts : portée d'un rocher (gros rochers compris), pierre par charge, et plafond par rocher. */
const MINE_REACH = 8;
const STONE_PER_MINING = 2;
const MAX_ROCK_STONE = 40;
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

/** Un repas pris dans les réserves `food` (diminuées d'autant). Voir serveMeal dans src/game/needs.ts. */
function serveMeal(needs, food) {
  if (needs.dead) return needs;
  const clamp = (value) => Math.max(0, Math.min(100, value));
  const crop = food.potato > food.wheat ? 'potato' : 'wheat';
  if (food[crop] <= 0) {
    const missed = needs.missed + 1;
    return { satisfaction: clamp(needs.satisfaction - 20), missed, dead: missed >= STARVE_AFTER };
  }
  const variety = food.wheat > 0 && food.potato > 0;
  food[crop] -= 1;
  return { satisfaction: clamp(needs.satisfaction + (variety ? 10 : 5)), missed: 0, dead: false };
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

function startServer({ seed, root, port = DEFAULT_PORT, regrowSeconds = REGROW_SECONDS, growthScale = 1, mealSeconds = MEAL_SECONDS, arrivalSeconds = ARRIVAL_SECONDS, millSeconds = MILL_SECONDS, forestSeconds = FOREST_REGROW_SECONDS }) {
  const server = http.createServer(serveFiles(path.resolve(root)));
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  /** socket -> joueur, pour ceux qui ont donné leur nom. */
  const players = new Map();
  let nextId = 1;
  /** Nom -> numéro : un joueur qui revient retrouve son village. */
  const known = new Map();
  /** Numéro -> numéro du partenaire de coop (dans les deux sens). */
  const partners = new Map();
  /** Joueur sollicité -> ceux qui lui ont proposé la coop. */
  const requests = new Map();
  /** id -> construction. */
  const constructions = new Map();
  let nextConstructionId = 1;
  /** Numéros des arbres abattus. */
  const felled = new Set();
  /** Arbres dont les bûches ont été ramassées. */
  const taken = new Set();
  /** Arbres dont la souche a été arrachée. */
  const uprooted = new Set();
  /** Numéro de rocher -> pierre déjà tirée. */
  const mined = new Map();
  /** Arbre abattu -> minuterie de sa repousse. */
  const regrowing = new Map();
  /** id de joueur -> bois porté (perdu s'il quitte la partie). */
  const carried = new Map();
  /** Les constructions telles qu'on les envoie à un arrivant : l'âge des cultures, pas notre horloge. */
  const snapshot = () =>
    [...constructions.values()].map(({ sownAt, ...c }) => (c.crop ? { ...c, age: (Date.now() - sownAt) / 1000 } : c));

  const send = (socket, message) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const broadcast = (message, except) => {
    for (const socket of players.keys()) if (socket !== except) send(socket, message);
  };

  const allies = (a, b) => a === b || partners.get(a) === b;
  /** Métiers voulus par chaque village (clé : le plus petit numéro de joueur du village). */
  const quotas = new Map();
  const teamOf = (owner) => Math.min(owner, partners.get(owner) ?? owner);
  const quotasOf = (team) => quotas.get(team) ?? { farmer: 0, lumberjack: 0, storekeeper: 0, miller: 0, miner: 0 };
  /**
   * Redistribue les métiers de tous les villages. Diffuse ce qui a changé, ou tout
   * si `force` (quotas modifiés).
   */
  const reassign = (force = false) => {
    const teams = new Map();
    for (const house of constructions.values()) {
      if (house.kind !== 'house') continue;
      const team = teamOf(house.owner);
      teams.set(team, [...(teams.get(team) ?? []), house]);
    }
    const changed = [];
    for (const [team, houses] of teams) {
      const candidates = houses.flatMap((house) =>
        house.needs
          .map((needs, resident) => ({ needs, resident }))
          .filter(({ needs }) => !needs.dead)
          .map(({ resident }) => ({
            key: `${house.id}-${resident}`,
            skills: Object.fromEntries(WORK_JOBS.map((job) => [job, skillOf(seed, house.id, resident, job)])),
          })),
      );
      const jobs = assignJobs(candidates, quotasOf(team));
      for (const house of houses) {
        const next = house.needs.map((_, i) => jobs.get(`${house.id}-${i}`) ?? 'idle');
        if (next.every((job, i) => job === house.jobs[i])) continue;
        next.forEach((job, i) => job !== house.jobs[i] && loads.delete(`${house.id}-${i}`));
        house.jobs = next;
        changed.push({ id: house.id, jobs: next });
      }
    }
    if (changed.length > 0 || force) broadcast({ type: 'workforce', quotas: [...quotas], houses: changed });
  };
  const pairs = () => [...partners].filter(([a, b]) => a < b);
  const socketOf = (id) => [...players].find(([, p]) => p.id === id)?.[0];
  /** Bois porté par les bûcherons : "maison-habitant" -> quantité. */
  const loads = new Map();

  /**
   * Le gardien des animaux est le joueur au plus petit numéro : son poste fait tourner
   * la simulation (il connaît les arbres, l'eau…), le serveur relaie et tient la laine.
   */
  let keeper = null;
  /** Dernière liste d'animaux reçue du gardien. */
  let animalList = [];
  /** Moutons tondus depuis peu : le gardien n'a pas encore vu leur laine disparaître. */
  const sheared = new Map();
  const elect = (except) => {
    const ids = [...players.values()].map((p) => p.id);
    const next = ids.length > 0 ? Math.min(...ids) : null;
    if (next === keeper) return;
    keeper = next;
    if (next !== null) broadcast({ type: 'keeper', id: next, animals: animalList.length > 0 ? animalList : null }, except);
  };

  /** Place libre pour un objet dans un entrepôt : sous sa limite, et dans la place de l'entrepôt (agrandie par un magasinier). */
  /** Vrai si assez d'habitants du village ont ce métier pour tenir ce bâtiment (dans l'ordre de construction). */
  const isStaffed = (building, kind, job) => {
    const ours = [...constructions.values()].filter((c) => allies(building.owner, c.owner));
    const ids = ours.filter((c) => c.kind === kind).map((c) => c.id).sort((a, b) => a - b);
    const workers = ours.flatMap((c) => c.jobs ?? []).filter((j) => j === job).length;
    return ids.indexOf(building.id) < workers;
  };
  const capacityOf = (storage) => (isStaffed(storage, 'storage', 'storekeeper') ? KEPT_CAPACITY : STORAGE_CAPACITY);
  const roomIn = (storage, item) => {
    const capacity = capacityOf(storage);
    const total = ITEMS.reduce((sum, i) => sum + storage.stock[i], 0);
    return Math.max(0, Math.min(storage.limits[item] - storage.stock[item], capacity - total));
  };
  /** Une charge de pierre tirée d'un rocher : rangée directement dans les entrepôts du village, s'il y a de la place. */
  const mineRock = (owner, by, rock) => {
    if (!Number.isInteger(rock) || rock < 0 || rock > 10000) return;
    const done = mined.get(rock) ?? 0;
    const amount = Math.min(STONE_PER_MINING, MAX_ROCK_STONE - done);
    if (amount <= 0) return;
    const { stored, stocks } = deposit(owner, 'stone', amount);
    if (stored === 0) return;
    mined.set(rock, done + stored);
    broadcast({ type: 'mined', rock, amount: stored, player: by, stocks });
  };
  /** Les entrepôts du village de ce joueur, dans l'ordre de construction. */
  const storagesOf = (owner) =>
    [...constructions.values()].filter((c) => c.kind === 'storage' && allies(owner, c.owner)).sort((a, b) => a.id - b.id);
  /** Range dans les entrepôts du village ; renvoie ce qui a été rangé et les entrepôts changés. */
  const deposit = (owner, item, amount) => {
    let left = amount;
    const touched = [];
    for (const storage of storagesOf(owner)) {
      const put = Math.min(left, roomIn(storage, item));
      if (put <= 0) continue;
      storage.stock[item] += put;
      left -= put;
      touched.push([storage.id, { ...storage.stock }]);
    }
    return { stored: amount - left, stocks: touched };
  };
  const countOf = (owner, item) => storagesOf(owner).reduce((sum, s) => sum + s.stock[item], 0);
  /** Retire des entrepôts du village, jusqu'à `amount`. */
  const withdraw = (owner, item, amount, touched = new Map()) => {
    let due = amount;
    for (const storage of storagesOf(owner)) {
      const used = Math.min(storage.stock[item], due);
      if (used <= 0) continue;
      storage.stock[item] -= used;
      due -= used;
      touched.set(storage.id, { ...storage.stock });
    }
    return touched;
  };

  /** Les scieries en activité (assez de bûcherons), parmi lesquelles `owner` : toutes si `owner` est omis. */
  const sawingMills = (owner) =>
    [...constructions.values()].filter(
      (c) => c.kind === 'sawmill' && (owner === undefined || allies(owner, c.owner)) && isStaffed(c, 'sawmill', 'lumberjack'),
    );
  const inForest = (mills, x, z, slack = 0) =>
    Number.isFinite(x) && Number.isFinite(z) && mills.some(({ points: [[mx, mz]] }) => Math.hypot(x - mx, z - mz) <= SAWMILL_RADIUS + slack);

  /** Les carrières en activité (assez de mineurs), parmi lesquelles `owner`. */
  const workingQuarries = (owner) =>
    [...constructions.values()].filter((c) => c.kind === 'quarry' && allies(owner, c.owner) && isStaffed(c, 'quarry', 'miner'));
  const inQuarry = (quarries, x, z, slack = 0) =>
    Number.isFinite(x) && Number.isFinite(z) && quarries.some(({ points: [[qx, qz]] }) => Math.hypot(x - qx, z - qz) <= QUARRY_RADIUS + slack);

  /** Un arbre abattu repousse ; dans la forêt d'une scierie en activité, il est replanté bien plus vite. */
  const fellTree = (tree, x, z) => {
    felled.add(tree);
    broadcast({ type: 'felled', tree });
    const regrow = () => {
      felled.delete(tree);
      taken.delete(tree);
      regrowing.delete(tree);
      broadcast({ type: 'regrown', tree });
    };
    const seconds = inForest(sawingMills(), x, z, 1) ? forestSeconds : regrowSeconds;
    regrowing.set(tree, setTimeout(regrow, seconds * 1000));
  };

  /** Semer ou récolter, pour le compte d'un joueur (lui-même ou son fermier). */
  const farm = (field, action, crop, owner) => {
    if (action === 'sow') {
      if (field.crop || !Object.hasOwn(CROPS, crop)) return;
      field.crop = crop;
      field.sownAt = Date.now();
      broadcast({ type: 'sown', id: field.id, crop });
    } else {
      const grown = field.crop;
      if (!grown || Date.now() - field.sownAt < CROPS[grown].seconds * 1000 * growthScale) return;
      const amount = CROPS[grown].yield;
      // Sans place dans un entrepôt, la récolte attend dans le champ.
      const { stored, stocks } = deposit(owner, grown, amount);
      if (stored === 0) return;
      delete field.crop;
      delete field.sownAt;
      broadcast({ type: 'harvested', id: field.id, player: owner, crop: grown, amount: stored, stocks });
    }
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
      const name = uniqueName(message.name, others.map((p) => p.name));
      const joined = { id: known.get(name) ?? nextId++, name, state: null };
      known.set(name, joined.id);
      players.set(socket, joined);
      elect(socket);
      send(socket, { type: 'welcome', id: joined.id, name: joined.name, seed, players: others, constructions: snapshot(), felled: [...felled], taken: [...taken], uprooted: [...uprooted], mined: [...mined], coop: pairs(), quotas: [...quotas], keeper, animals: animalList });
      broadcast({ type: 'join', player: joined }, socket);
    } else if (message?.type === 'state' && player) {
      const { x, z, heading, walking } = message;
      if (![x, z, heading].every(Number.isFinite)) return;
      player.state = { x, z, heading, walking: walking === true };
      broadcast({ type: 'state', id: player.id, ...player.state }, socket);
    } else if (message?.type === 'build' && player) {
      const { kind, points } = message;
      if (constructions.size >= MAX_CONSTRUCTIONS || !KINDS.includes(kind) || !validRoad(points)) return;
      // Un lampadaire n'a que son pied et son point d'appui.
      if ((kind === 'lamp' || PLANT_KINDS.includes(kind) || kind === 'raise' || kind === 'lower' || kind === 'level') && points.length !== 2) return;
      if (!points.every((point) => reaches(player, point))) return;
      // Un hôtel de ville par joueur ; le reste sur son terrain ou celui du partenaire.
      const halls = [...constructions.values()].filter((c) => c.kind === 'townhall');
      const near = (hall, [x, z], range) => Math.hypot(x - hall.points[0][0], z - hall.points[0][1]) <= range;
      if (kind === 'townhall') {
        if (halls.some((h) => h.owner === player.id)) return;
        if (halls.some((h) => !allies(player.id, h.owner) && near(h, points[0], TERRITORY_RADIUS * 2 - 0.5))) return;
      } else {
        const ours = halls.filter((h) => allies(player.id, h.owner));
        if (!points.every((point) => ours.some((h) => near(h, point, TERRITORY_RADIUS + 0.5)))) return;
      }
      if (kind === 'fence' || kind === 'storage' || kind === 'house' || kind === 'lamp' || kind === 'mill' || kind === 'pasture' || kind === 'sawmill' || kind === 'quarry' || PLANT_KINDS.includes(kind)) {
        // Payée avec le bois porté, puis avec les entrepôts.
        const cost = kind === 'fence' ? fenceCost(points) : kind === 'house' ? HOUSE_COST : kind === 'lamp' ? LAMP_COST : PLANT_KINDS.includes(kind) ? PLANT_COST : kind === 'mill' ? MILL_COST : kind === 'pasture' ? PASTURE_COST : kind === 'sawmill' ? SAWMILL_COST : kind === 'quarry' ? QUARRY_COST : STORAGE_COST;
        const load = carried.get(player.id) ?? 0;
        if (cost > countOf(player.id, 'wood') + load) return;
        const stocks = [...withdraw(player.id, 'wood', Math.max(0, cost - load))];
        carried.set(player.id, Math.max(0, load - cost));
        broadcast({ type: 'spent', player: player.id, carried: carried.get(player.id), stocks });
      }
      const construction = { id: nextConstructionId++, kind, points, owner: player.id };
      if (kind === 'storage') {
        construction.stock = { wood: 0, wheat: 0, potato: 0, flour: 0, wool: 0, stone: 0 };
        construction.limits = { ...DEFAULT_LIMITS };
      }
      if (kind === 'house') {
        // Vide : les habitants arrivent ensuite, un par un.
        construction.jobs = [];
        construction.needs = [];
      }
      constructions.set(construction.id, construction);
      // Envoyée à tous, auteur compris : chacun l'applique dans le même ordre.
      broadcast({ type: 'built', construction });
    } else if (message?.type === 'fell' && player) {
      const { tree, x, z } = message;
      if (!Number.isInteger(tree) || tree < 0 || tree > 10000 || felled.has(tree) || !player.state) return;
      if (!(Math.hypot(x - player.state.x, z - player.state.z) <= CHOP_REACH)) return;
      fellTree(tree, x, z);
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
    } else if (message?.type === 'mine' && player) {
      const { rock, x, z } = message;
      if (!player.state || !(Math.hypot(x - player.state.x, z - player.state.z) <= MINE_REACH)) return;
      mineRock(player.id, player.id, rock);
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
      if (target?.kind !== 'storage' || !allies(player.id, target.owner) || load === 0 || !player.state) return;
      const [[x, z]] = target.points;
      if (Math.hypot(x - player.state.x, z - player.state.z) > STORE_REACH) return;
      const amount = Math.min(load, roomIn(target, 'wood'));
      if (amount === 0) return;
      target.stock.wood += amount;
      carried.set(player.id, load - amount);
      broadcast({ type: 'stored', id: target.id, stock: { ...target.stock }, player: player.id, carried: load - amount });
    } else if (message?.type === 'limit' && player) {
      const target = constructions.get(message.id);
      const { item, value } = message;
      if (target?.kind !== 'storage' || !allies(player.id, target.owner) || !ITEMS.includes(item)) return;
      // La place de l'entrepôt se partage entre tous les objets.
      const others = ITEMS.reduce((sum, i) => sum + (i === item ? 0 : target.limits[i]), 0);
      if (!Number.isInteger(value) || value < 0 || value > Math.max(0, capacityOf(target) - others)) return;
      target.limits[item] = value;
      broadcast({ type: 'limited', id: target.id, limits: { ...target.limits } });
    } else if ((message?.type === 'sow' || message?.type === 'harvest') && player) {
      const target = constructions.get(message.id);
      if (target?.kind !== 'field' || !allies(player.id, target.owner) || !player.state) return;
      const [[x, z]] = target.points;
      if (Math.hypot(x - player.state.x, z - player.state.z) > FARM_REACH) return;
      farm(target, message.type, message.crop, player.id);
    } else if (message?.type === 'animals' && player) {
      if (player.id !== keeper || !Array.isArray(message.animals) || message.animals.length > 80) return;
      const now = Date.now();
      animalList = message.animals.map((a) => (now - (sheared.get(a.id) ?? 0) < 2500 ? { ...a, wool: 0 } : a));
      broadcast({ type: 'animals', animals: animalList, hp: Array.isArray(message.hp) ? message.hp.slice(0, 16) : [], revived: Array.isArray(message.revived) ? message.revived.slice(0, 16) : [] }, socket);
    } else if (message?.type === 'strike' && player) {
      const wolf = animalList.find((a) => a.id === message.id && a.kind === 'wolf');
      if (!wolf || !player.state || Math.hypot(wolf.x - player.state.x, wolf.z - player.state.z) > AXE_REACH + 2.5) return;
      const target = socketOf(keeper);
      if (target && target !== socket) send(target, { type: 'strike', id: wolf.id, player: player.id });
    } else if (message?.type === 'shear' && player) {
      const sheep = animalList.find((a) => a.id === message.id && a.kind === 'sheep');
      if (!sheep || !(sheep.wool >= 0.99) || !player.state) return;
      if (Math.hypot(sheep.x - player.state.x, sheep.z - player.state.z) > SHEAR_REACH + 2) return;
      // Sans place dans les entrepôts, le mouton garde sa laine.
      const { stored, stocks } = deposit(player.id, 'wool', WOOL_YIELD);
      if (stored === 0) return;
      sheep.wool = 0;
      sheared.set(sheep.id, Date.now());
      broadcast({ type: 'sheared', id: sheep.id, player: player.id, amount: stored, stocks });
    } else if (message?.type === 'quota' && player) {
      // Tout le village décide, pas seulement le propriétaire des maisons.
      const { job, count } = message;
      if (!WORK_JOBS.includes(job) || !Number.isInteger(count) || count < 0 || count > MAX_QUOTA) return;
      const team = teamOf(player.id);
      quotas.set(team, { ...quotasOf(team), [job]: count });
      reassign(true);
    } else if (message?.type === 'work' && player) {
      // Un habitant n'agit que pour son métier, et dans les environs de sa maison.
      const house = constructions.get(message.id);
      if (house?.kind !== 'house' || house.owner !== player.id) return;
      const { resident, action, target } = message;
      const job = house.jobs[resident];
      const key = `${house.id}-${resident}`;
      const close = ({ points }) =>
        Math.hypot(points[0][0] - house.points[0][0], points[0][1] - house.points[0][1]) <= TERRITORY_RADIUS * 2;
      const object = constructions.get(target);
      if (action === 'fell') {
        if (job !== 'lumberjack' || !Number.isInteger(target) || target < 0 || target > 10000 || felled.has(target)) return;
        // Un bûcheron n'abat que dans la forêt d'une scierie en activité du village.
        if (!inForest(sawingMills(player.id), message.x, message.z, 1.5)) return;
        fellTree(target, message.x, message.z);
        taken.add(target);
        loads.set(key, LOGS_PER_TREE);
        broadcast({ type: 'taken', tree: target, player: 0 });
      } else if (action === 'mine') {
        // Un mineur ne tire que de la pierre de la zone d'une carrière en activité du village.
        const [x, z] = [message.x, message.z];
        if (job !== 'miner' || !inQuarry(workingQuarries(player.id), x, z, 1.5)) return;
        mineRock(player.id, 0, target);
      } else if (!object || !allies(player.id, object.owner) || !close(object)) {
        return;
      } else if (action === 'deliver') {
        const load = loads.get(key) ?? 0;
        if (object.kind !== 'storage' || load === 0) return;
        object.stock.wood += Math.min(load, roomIn(object, 'wood'));
        loads.delete(key);
        broadcast({ type: 'stored', id: object.id, stock: { ...object.stock }, player: 0, carried: 0 });
      } else if (job === 'farmer' && object.kind === 'field' && (action === 'sow' || action === 'harvest')) {
        farm(object, action, message.crop, player.id);
      }
    } else if (message?.type === 'residents' && player) {
      const { states } = message;
      if (!Array.isArray(states) || states.length > 60) return;
      const owned = states.every((s) => constructions.get(s?.house)?.owner === player.id);
      if (owned) broadcast({ type: 'residents', states }, socket);
    } else if (message?.type === 'coop-request' && player) {
      const { to } = message;
      const target = socketOf(to);
      // Un seul partenaire à la fois, de chaque côté.
      if (!target || to === player.id || partners.has(player.id) || partners.has(to)) return;
      if (!requests.has(to)) requests.set(to, new Set());
      requests.get(to).add(player.id);
      send(target, { type: 'coop-request', from: player.id });
    } else if (message?.type === 'coop-answer' && player) {
      const { from, accept } = message;
      // On ne répond qu'à une demande réellement reçue.
      if (!requests.get(player.id)?.delete(from)) return;
      if (!accept || partners.has(player.id) || partners.has(from)) {
        const asker = socketOf(from);
        if (asker) send(asker, { type: 'coop-refused', by: player.id });
        return;
      }
      partners.set(player.id, from);
      partners.set(from, player.id);
      broadcast({ type: 'coop', pairs: pairs() });
      reassign(true);
    } else if (message?.type === 'coop-leave' && player) {
      const partner = partners.get(player.id);
      if (partner === undefined) return;
      partners.delete(player.id);
      partners.delete(partner);
      broadcast({ type: 'coop', pairs: pairs() });
      reassign(true);
    } else if (message?.type === 'move' && player) {
      const target = constructions.get(message.id);
      const { points } = message;
      if (!target || target.kind === 'road' || !allies(player.id, target.owner) || !validRoad(points)) return;
      if (target.kind === 'townhall' && target.owner !== player.id) return;
      // On déplace ce qu'on a près de soi, vers un endroit près de soi.
      if (!target.points.some((p) => reaches(player, p)) || !points.every((p) => reaches(player, p))) return;
      // Une clôture déplacée ne doit pas s'allonger : ce serait du bois gratuit.
      if (points.length !== target.points.length) return;
      if (target.kind === 'fence' && fenceCost(points) > fenceCost(target.points)) return;
      const halls = [...constructions.values()].filter((c) => c.kind === 'townhall' && c.id !== target.id);
      const near = (hall, [x, z], range) => Math.hypot(x - hall.points[0][0], z - hall.points[0][1]) <= range;
      if (target.kind === 'townhall') {
        if (halls.some((h) => !allies(player.id, h.owner) && near(h, points[0], TERRITORY_RADIUS * 2 - 0.5))) return;
        // Ce qui dépendait de lui doit rester sur un terrain.
        const next = [...halls.filter((h) => allies(player.id, h.owner)), { points }];
        const stranded = [...constructions.values()].some(
          (c) =>
            c.kind !== 'townhall' &&
            allies(player.id, c.owner) &&
            c.points.some((p) => near(target, p, TERRITORY_RADIUS)) &&
            !c.points.every((p) => next.some((h) => near(h, p, TERRITORY_RADIUS + 0.5))),
        );
        if (stranded) return;
      } else {
        const ours = halls.filter((h) => allies(player.id, h.owner));
        if (!points.every((p) => ours.some((h) => near(h, p, TERRITORY_RADIUS + 0.5)))) return;
      }
      target.points = points;
      broadcast({ type: 'moved', id: target.id, points });
    } else if (message?.type === 'erase' && player) {
      const target = constructions.get(message.id);
      if (!target || !allies(player.id, target.owner) || !target.points.some((point) => reaches(player, point))) return;
      // Un entrepôt plein ou un champ semé ne se démolit pas : son contenu serait perdu.
      if ((target.stock && ITEMS.some((item) => target.stock[item] > 0)) || target.crop) return;
      // Un hôtel de ville : par son seul propriétaire, une fois son terrain vide.
      if (target.kind === 'townhall') {
        const [[hx, hz]] = target.points;
        const inside = [...constructions.values()].some(
          (c) => c.kind !== 'townhall' && !['raise', 'lower', 'level'].includes(c.kind) && c.points.some(([x, z]) => Math.hypot(x - hx, z - hz) <= TERRITORY_RADIUS),
        );
        if (target.owner !== player.id || inside) return;
      }
      constructions.delete(message.id);
      broadcast({ type: 'erase', id: message.id });
      if (target.kind === 'house') reassign();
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
      requests.delete(player.id);
      for (const asked of requests.values()) asked.delete(player.id);
      broadcast({ type: 'leave', id: player.id });
      elect();
    });
  });

  server.on('upgrade', (request, socket, head) => {
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws));
  });

  /** Les habitants des joueurs présents mangent ; ceux des absents attendent leur retour. */
  const meals = setInterval(() => {
    const present = new Set([...players.values()].map((p) => p.id));
    const houses = [...constructions.values()].filter((c) => c.kind === 'house' && present.has(c.owner));
    if (houses.length === 0) return;
    const touched = new Map();
    for (const house of houses) {
      // Les repas se prennent dans les entrepôts du village.
      const food = { wheat: countOf(house.owner, 'wheat'), potato: countOf(house.owner, 'potato') };
      house.needs = house.needs.map((needs) => serveMeal(needs, food));
      for (const crop of ['wheat', 'potato']) withdraw(house.owner, crop, countOf(house.owner, crop) - food[crop], touched);
      // Un mort ne travaille plus.
      house.jobs = house.jobs.map((job, i) => (house.needs[i].dead ? 'idle' : job));
    }
    broadcast({
      type: 'meal',
      houses: houses.map(({ id, needs, jobs }) => ({ id, needs, jobs })),
      stocks: [...touched],
    });
    // Les morts laissent des postes à pourvoir.
    reassign();
  }, mealSeconds * 1000);

  /** Les habitants s'installent au hasard, un à la fois, dans les maisons des joueurs présents. */
  const arrivalTick = Math.min(2, arrivalSeconds);
  /** Les moulins tenus par un meunier (village présent) moulent du blé en farine. */
  const grinding = setInterval(() => {
    const present = new Set([...players.values()].map((p) => p.id));
    const touched = new Map();
    for (const mill of constructions.values()) {
      if (mill.kind !== 'mill' || !present.has(mill.owner) || !isStaffed(mill, 'mill', 'miller')) continue;
      if (countOf(mill.owner, 'wheat') < MILL_WHEAT) continue;
      // Pas de place pour la farine : le blé reste intact.
      const { stored, stocks } = deposit(mill.owner, 'flour', MILL_FLOUR);
      if (stored === 0) continue;
      for (const [id, stock] of stocks) touched.set(id, stock);
      withdraw(mill.owner, 'wheat', MILL_WHEAT, touched);
    }
    if (touched.size > 0) broadcast({ type: 'stocks', stocks: [...touched] });
  }, millSeconds * 1000);

  const arrivals = setInterval(() => {
    const present = new Set([...players.values()].map((p) => p.id));
    for (const house of constructions.values()) {
      if (house.kind !== 'house' || !present.has(house.owner) || house.jobs.length >= HOUSE_RESIDENTS) continue;
      if (Math.random() >= arrivalTick / arrivalSeconds) continue;
      house.jobs.push('idle');
      house.needs.push({ satisfaction: START_SATISFACTION, missed: 0, dead: false });
      broadcast({ type: 'arrival', id: house.id, needs: house.needs, jobs: house.jobs });
      reassign();
    }
  }, arrivalTick * 1000);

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
      clearInterval(meals);
      clearInterval(arrivals);
      clearInterval(grinding);
      for (const timer of regrowing.values()) clearTimeout(timer);
      for (const socket of sockets.clients) socket.terminate();
      server.close(() => resolve());
      server.closeAllConnections();
    });

  return new Promise((resolve, reject) => {
    server.once('error', (error) => {
      clearInterval(heartbeat);
      clearInterval(meals);
      clearInterval(arrivals);
      clearInterval(grinding);
      reject(error);
    });
    server.listen(port, '0.0.0.0', () => resolve({ port: server.address().port, close }));
  });
}

module.exports = { startServer, localAddresses, PROTOCOL, DEFAULT_PORT };
