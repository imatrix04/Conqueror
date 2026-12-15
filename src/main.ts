import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import '@babylonjs/core/Cameras/Inputs/arcRotateCameraMouseWheelInput';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { movePlayer, type PlayerState } from './game/movement';
import type { Construction, Kind } from './game/constructions';
import { buildCost, pay, type Payment } from './game/economy';
import { applyRoads, type RoadPoint } from './game/roads';
import type { Tree } from './game/trees';
import { createCameraControl, relativeToCamera } from './camera';
import { createActions } from './chop';
import { isKept, JOB_NAMES, type Job } from './game/jobs';
import { applyStocks, countOf, deposit, foodIn, ITEM_NAMES, ITEMS, limitsOf, maxLimit, roomFor, stockOf, storageCapacity, withdraw, type Item, type Stock } from './game/stock';
import { ARRIVAL_SECONDS, HOUSE_RESIDENTS } from './game/house';
import { createHouseLayer, MARKS } from './render/house';
import { personOf } from './game/people';
import { createVillage } from './village';
import { isPlot, padOf } from './game/storage';
import { CROPS, stageOf, type Crop } from './game/farming';
import { createFarm } from './farm';
import { createFieldLayer } from './render/fields';
import { createDayNight } from './render/daynight';
import { MEAL_SECONDS, newNeeds, serveMeal, STARVE_AFTER, villageSatisfaction, type Needs } from './game/needs';
import { isBedtime } from './game/daytime';
import { LOGS_PER_TREE, REGROW_SECONDS, WOOD_PER_STUMP } from './game/wood';
import { createStorageLayer } from './render/storage';
import { createTownHallLayer } from './render/townhall';
import { isAlly, TERRITORY_RADIUS, type Builder } from './game/territory';
import { createCoop } from './coop';
import { createWorld } from './game/world';
import { createBuildMode } from './build';
import { createKeyboardInput } from './input';
import { showMenu, type Session } from './menu';
import { createCharacter } from './render/character';
import { createMap } from './render/map';
import { createFenceLayer } from './render/fences';
import { createLogLayer } from './render/logs';
import { createRangeCircle } from './render/range';
import { createNameTag, createOthers, vestColor } from './render/others';
import { createRoadLayer } from './render/roads';
import { createWater } from './render/water';

/** Intervalle entre deux envois de notre position. */
const SEND_PERIOD = 1 / 20;

function startGame({ name, seed, connection, invite }: Session): void {
  const world = createWorld(seed);
  const { terrain, spawn } = world;

  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  // Le brouillard a la couleur du ciel : le lointain s'y fond sans bord visible.
  const SKY = '#a6cdea';
  scene.clearColor = Color4.FromHexString(`${SKY}ff`);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = Color3.FromHexString(SKY);

  // Vue de dessus inclinée : la molette zoome, clic molette maintenu oriente (voir camera.ts).
  const camera = new ArcRotateCamera('camera', -Math.PI / 2, 0.9, 14, Vector3.Zero(), scene);
  camera.lowerRadiusLimit = 8;
  camera.upperRadiusLimit = 35;
  camera.inputs.clear();
  camera.inputs.addMouseWheel();
  camera.wheelDeltaPercentage = 0.02;
  camera.attachControl(canvas, true);

  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  sky.intensity = 0.72;
  sky.diffuse = Color3.FromHexString('#eef4ff');
  // Lumière renvoyée par le sol : les faces à l'ombre restent colorées.
  sky.groundColor = Color3.FromHexString('#4c5a6e');
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.4), scene);
  sun.position = new Vector3(30, 60, -25);
  sun.intensity = 0.75;
  sun.diffuse = Color3.FromHexString('#ffedc7');
  // Bornes serrées : sinon le `bias` ci-dessous efface les ombres.
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 160;
  const shadows = new ShadowGenerator(2048, sun);
  const daynight = createDayNight(scene, sun, sky);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.002;
  // Les ombres ne couvrent que les environs du joueur, pour rester nettes sur une grande carte.
  const SHADOW_RANGE = 45;
  sun.autoUpdateExtends = false;
  sun.orthoLeft = sun.orthoBottom = -SHADOW_RANGE;
  sun.orthoRight = sun.orthoTop = SHADOW_RANGE;

  const map = createMap(scene, world, shadows);
  const water = createWater(scene, world.rivers);
  const help = document.querySelector<HTMLElement>('#help')!;
  help.hidden = false;
  help.append(` · Carte n° ${seed}`);

  const id = connection?.welcome.id ?? 1;
  const character = createCharacter(scene, shadows, vestColor(id));
  const tag = createNameTag(scene, name);
  const others = createOthers(scene, shadows, terrain, spawn);

  const coop = createCoop({
    name,
    me: id,
    invite,
    others: () => others.list(),
    send: (message) => connection?.send(message),
  });
  /** Qui construit : nous, et l'éventuel partenaire de coop. */
  const builder = (): Builder => ({ me: id, partner: coop.partner() });
  const readInput = createKeyboardInput();
  const view = createCameraControl(camera, terrain.heightAt);

  // Constructions : les routes aplanissent le terrain, les clôtures barrent le passage.
  const roadLayer = createRoadLayer(scene, terrain);
  const fenceLayer = createFenceLayer(scene, terrain, shadows);
  const logLayer = createLogLayer(scene, terrain, shadows);
  let constructions: Construction[] = [];
  let fences: Construction[] = [];
  const felled = new Set<number>();
  /** Arbres abattus dont les bûches ont été ramassées. */
  const taken = new Set<number>();
  /** Arbres dont la souche a été arrachée. */
  const uprooted = new Set<number>();
  /** En solo : temps restant avant la repousse de chaque arbre abattu. */
  const regrowing = new Map<number, number>();
  /** Arbres et souches : on ne construit pas dessus. */
  let obstacles = world.trees;
  /** Les entrepôts où l\'on peut puiser : les siens et ceux du partenaire. */
  const ourStorages = () => storages.filter((s) => isAlly(builder(), s.owner));
  const wood = () => countOf(ourStorages(), 'wood') + carried;
  const storageLayer = createStorageLayer(scene, terrain, shadows);
  let storages: Construction[] = [];
  const townHallLayer = createTownHallLayer(scene, terrain, shadows);
  const houseLayer = createHouseLayer(scene, terrain, shadows);
  const houses = () => constructions.filter((c) => c.kind === 'house');
  const ourHouses = () => houses().filter((h) => h.owner === id);
  const kept = (storage: number) => isKept(storage, constructions, (owner) => isAlly(builder(), owner));
  /** Panneau d'une maison : le métier de ses habitants. */
  const housePanel = document.querySelector<HTMLElement>('#house')!;
  let openedHouse: number | null = null;
  const showHouse = () => {
    const house = ourHouses().find((h) => h.id === openedHouse);
    housePanel.hidden = !house;
    houseLayer.highlight(house?.id ?? null);
    if (!house) return;
    const button = (label: string, action: () => void, active = false) => {
      const result = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: active ? 'active' : '' });
      result.onclick = () => {
        result.blur();
        action();
      };
      return result;
    };
    const cards = (house.jobs ?? []).map((job, resident) => {
      const person = personOf(seed, house.id, resident);
      const card = document.createElement('section');
      card.style.setProperty('--mark', MARKS[resident]);
      const jobs = document.createElement('div');
      jobs.append(
        ...(Object.keys(JOB_NAMES) as Job[]).map((next) =>
          button(JOB_NAMES[next], () => chooseJob(house.id, resident, next), job === next),
        ),
      );
      const needs = house.needs?.[resident] ?? newNeeds();
      const gauge = Object.assign(document.createElement('progress'), { max: 100, value: needs.satisfaction });
      gauge.className = needs.satisfaction < 35 ? 'low' : '';
      const state = needs.dead
        ? 'Mort de faim'
        : needs.missed > 0
          ? `A faim : ${needs.missed} repas manqué(s) sur ${STARVE_AFTER}`
          : `Satisfaction : ${needs.satisfaction} %`;
      card.append(
        Object.assign(document.createElement('b'), { textContent: `${person.first} ${person.last}` }),
        Object.assign(document.createElement('small'), { textContent: `${person.female ? 'Femme' : 'Homme'} · ${person.age} ans` }),
        gauge,
        Object.assign(document.createElement('small'), { textContent: state, className: needs.missed > 0 ? 'hungry' : '' }),
        ...(needs.dead ? [] : [jobs]),
      );
      return card;
    });
    const header = document.createElement('header');
    header.append(
      Object.assign(document.createElement('b'), { textContent: `Famille ${personOf(seed, house.id, 0).last}` }),
      button('Fermer', () => {
        openedHouse = null;
        showHouse();
      }),
    );
    const empty = cards.length === 0 ? [Object.assign(document.createElement('small'), { textContent: 'Personne n’y habite encore : des habitants vont arriver.' })] : [];
    housePanel.replaceChildren(header, ...cards, ...empty);
  };
  const setJob = (house: number, resident: number, job: Job) => {
    constructions = constructions.map((c) =>
      c.id === house ? { ...c, jobs: (c.jobs ?? []).map((old, i) => (i === resident ? job : old)) } : c,
    );
    showHouse();
    showWood();
  };
  const chooseJob = (house: number, resident: number, job: Job) =>
    connection ? connection.send({ type: 'job', id: house, resident, job }) : setJob(house, resident, job);
  /** Panneau d'un entrepôt : la limite de chaque objet. */
  const storagePanel = document.querySelector<HTMLElement>('#storage')!;
  let openedStorage: number | null = null;
  /** Vrai pendant qu'on déplace un curseur : on ne redessine pas le panneau sous la main. */
  let adjusting = false;
  window.addEventListener('pointerup', () => (adjusting = false));
  const showStorage = () => {
    const storage = ourStorages().find((s) => s.id === openedStorage);
    storagePanel.hidden = !storage;
    if (!storage || adjusting) return;
    const stock = stockOf(storage);
    const limits = limitsOf(storage);
    const isKeptNow = kept(storage.id);
    const capacity = storageCapacity(isKeptNow);
    const total = ITEMS.reduce((sum, item) => sum + stock[item], 0);
    const rows = ITEMS.map((item) => {
      const row = document.createElement('section');
      const most = maxLimit(storage, item, capacity);
      const limit = Math.min(limits[item], most);
      const label = Object.assign(document.createElement('output'), { textContent: `${stock[item]} / ${limit}` });
      const slider = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: String(most), step: '1', value: String(limit) });
      slider.onpointerdown = () => (adjusting = true);
      slider.oninput = () => (label.textContent = `${stock[item]} / ${slider.value}`);
      slider.onchange = () => {
        adjusting = false;
        chooseLimit(storage.id, item, Number(slider.value));
      };
      const head = document.createElement('div');
      head.append(Object.assign(document.createElement('b'), { textContent: ITEM_NAMES[item] }), label);
      row.append(head, slider);
      return row;
    });
    const header = document.createElement('header');
    const close = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Fermer' });
    close.onclick = () => {
      openedStorage = null;
      showStorage();
    };
    header.append(Object.assign(document.createElement('b'), { textContent: 'Entrepôt' }), close);
    const info = Object.assign(document.createElement('small'), {
      textContent: `Place : ${total} / ${capacity} · limites ${ITEMS.reduce((sum, item) => sum + limits[item], 0)} / ${capacity}${isKeptNow ? ' (tenu par un magasinier)' : ' · un magasinier l’agrandirait'}. Répartis la place entre le bois, le blé et les patates.`,
    });
    const give = Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: carried > 0 ? `Déposer mon bois (${carried})` : 'Je ne porte pas de bois',
      disabled: carried === 0,
    });
    give.onclick = () => {
      give.blur();
      storeWood(storage.id);
    };
    storagePanel.replaceChildren(header, info, ...rows, give);
  };
  /** Les entrepôts à l'écran, et leur panneau s'il est ouvert. */
  function showStorages() {
    storageLayer.show(storages.map((s) => ({ id: s.id, points: s.points })));
    showStorage();
  }
  const fieldLayer = createFieldLayer(scene, terrain, shadows);
  /** Blé et patates rangés dans les entrepôts du village. */
  const food = () => foodIn(ourStorages());
  let warningTimer = 0;
  const warn = (text: string) => {
    const message = document.querySelector<HTMLElement>('#message')!;
    message.textContent = text;
    message.hidden = false;
    clearTimeout(warningTimer);
    warningTimer = window.setTimeout(() => (message.hidden = true), 5000);
  };
  const showHouses = (all: readonly Construction[]) => {
    houseLayer.show(
      all
        .filter((c) => c.kind === 'house')
        .map((c) => ({
          id: c.id,
          points: c.points,
          people: (c.needs ?? []).map((n, i) => ({ ...personOf(seed, c.id, i), dead: n.dead })),
        })),
    );
  };
  /** Met à jour les habitants de ces maisons (repas ou arrivée). */
  const applyHouseholds = (households: { id: number; needs: Needs[]; jobs: Job[] }[]) => {
    const updates = new Map(households.map((m) => [m.id, m]));
    constructions = constructions.map((c) => (updates.has(c.id) ? { ...c, ...updates.get(c.id)! } : c));
    showHouses(constructions);
    showHouse();
    showResources();
  };
  /** Applique un repas, et prévient si nos habitants ont faim ou meurent. */
  const applyMeal = (meals: { id: number; needs: Needs[]; jobs: Job[] }[]) => {
    const deaths: string[] = [];
    let hungry = false;
    for (const { id: house, needs } of meals) {
      const before = constructions.find((c) => c.id === house);
      if (before?.owner !== id) continue;
      needs.forEach((now, i) => {
        if (now.dead && !before.needs?.[i]?.dead) deaths.push(personOf(seed, house, i).first);
        else if (!now.dead && now.missed > 0) hungry = true;
      });
    }
    applyHouseholds(meals);
    if (deaths.length > 0) warn(`${deaths.join(' et ')} : mort de faim.`);
    else if (hungry) warn('Tes habitants ont faim ! Sème et récolte des champs.');
  };
  const fields = () => constructions.filter((c) => c.kind === 'field');
  const fieldViews = () =>
    fields().map(({ points, crop, sownAt = 0 }) => ({ points, crop, stage: crop ? stageOf(crop, (Date.now() - sownAt) / 1000) : (0 as const) }));
  const stagesKey = () => fieldViews().map((v) => `${v.crop}${v.stage}`).join();
  /** Stades affichés : les plants ne sont redessinés que quand ils changent. */
  let drawnStages = '';
  const showFields = () => {
    drawnStages = stagesKey();
    fieldLayer.show(fieldViews());
  };
  /** Réserves du village : bois, habitants, blé et patates. */
  const showResources = () => {
    const set = (name: string, value: number) => {
      document.querySelector<HTMLElement>(`#res-${name}`)!.textContent = String(value);
    };
    set('wood', wood());
    const villagers = constructions
      .filter((c) => c.kind === 'house' && isAlly(builder(), c.owner))
      .flatMap((c) => c.needs ?? []);
    const capacity = constructions.filter((c) => c.kind === 'house' && isAlly(builder(), c.owner)).length * HOUSE_RESIDENTS;
    document.querySelector<HTMLElement>('#res-people')!.textContent = `${villagers.filter((n) => !n.dead).length}/${capacity}`;
    const satisfaction = villageSatisfaction(villagers);
    const mood = document.querySelector<HTMLElement>('#res-mood')!;
    mood.textContent = satisfaction === null ? '–' : `${satisfaction} %`;
    mood.classList.toggle('low', satisfaction !== null && satisfaction < 35);
    set('wheat', food().wheat);
    set('potato', food().potato);
    document.querySelector<HTMLElement>('#resources')!.hidden = false;
  };
  const setCrop = (field: number, crop: Crop | undefined) => {
    constructions = constructions.map((c) => (c.id === field ? { ...c, crop, sownAt: Date.now() } : c));
    showFields();
  };
  /** Une récolte rangée : les entrepôts concernés changent de contenu. */
  const harvested = (field: number, stocks: [number, Stock][]) => {
    setCrop(field, undefined);
    setStocks(stocks);
  };
  /** Ce qu'un champ mûr rapporte, en solo : rangé dans les entrepôts, ou rien s'il n'y a pas de place. */
  const harvestHere = (field: number) => {
    const crop = fields().find((f) => f.id === field)?.crop;
    if (!crop) return;
    const { stocks, stored } = deposit(ourStorages(), crop, CROPS[crop].yield, kept);
    if (stored > 0) harvested(field, stocks);
  };
  /** Place dans nos entrepôts pour cette denrée. */
  const roomForCrop = (crop: Crop) => ourStorages().reduce((sum, s) => sum + roomFor(s, crop, kept(s.id)), 0);
  /** Entrepôts et hôtel de ville : ils barrent le passage. */
  let buildings: Construction[] = [];
  let carried = 0;
  const showWood = () => {
    showResources();
    // Le fagot sur le dos montre ce que l'on porte.
    character.carry(carried);
  };
  let standingTrees = world.trees;
  /** Après un arbre abattu ou des travaux : arbres, souches et bûches. */
  const refreshTrees = () => {
    standingTrees = world.trees.filter((_, index) => !felled.has(index));
    obstacles = world.trees.filter((_, index) => !felled.has(index) || !uprooted.has(index));
    map.forest.reshape(
      (index) => felled.has(index),
      (tree) => terrain.heightAt(tree.x, tree.z),
    );
    logLayer.show(
      [...felled].flatMap((index) => (world.trees[index] ? [{ tree: world.trees[index], index, logs: !taken.has(index), stump: !uprooted.has(index) }] : [])),
    );
  };
  const setConstructions = (next: Construction[]) => {
    constructions = next;
    const roads = next.filter((c) => c.kind === 'road');
    fences = next.filter((c) => c.kind === 'fence');
    storages = next.filter((c) => c.kind === 'storage');
    buildings = next.filter((c) => isPlot(c) && c.kind !== 'field');
    // Le sol est aussi aplani (et l'herbe retirée) sous les bâtiments.
    const flattened = [...roads, ...next.filter(isPlot).map((b) => ({ id: b.id, points: padOf(b.points, b.kind) }))];
    applyRoads(terrain, flattened, world.rivers);
    map.reshape(flattened);
    roadLayer.show(roads);
    fenceLayer.show(fences);
    showStorages();
    townHallLayer.show(next.filter((c) => c.kind === 'townhall'));
    showHouses(next);
    showHouse();
    showFields();
    showResources();
    refreshTrees();
    showWood();
  };
  const add = (construction: Construction) => setConstructions([...constructions, construction]);
  const remove = (removed: number) => setConstructions(constructions.filter((c) => c.id !== removed));
  const relocate = (moved: number, points: RoadPoint[]) =>
    setConstructions(constructions.map((c) => (c.id === moved ? { ...c, points } : c)));
  let localId = 0;
  /** Des bûches ramassées, par nous ou par un autre. */
  const takeLogs = (index: number, byMe: boolean) => {
    taken.add(index);
    if (byMe) carried += LOGS_PER_TREE;
    refreshTrees();
    showWood();
  };
  /** Arrache une souche : l'arbre ne repoussera pas. */
  const uprootStump = (index: number, byMe: boolean) => {
    uprooted.add(index);
    regrowing.delete(index);
    if (byMe) carried += WOOD_PER_STUMP;
    refreshTrees();
    showWood();
  };
  const regrow = (index: number) => {
    felled.delete(index);
    taken.delete(index);
    regrowing.delete(index);
    refreshTrees();
  };
  /** Applique un paiement : le nôtre ou celui d'un autre joueur. */
  const spend = (payment: Payment, byMe: boolean) => {
    if (byMe) carried = payment.carried;
    setStocks(payment.stocks);
  };
  /** Nouveau contenu de ces entrepôts. */
  function setStocks(stocks: readonly [number, Stock][]) {
    constructions = applyStocks(constructions, stocks);
    storages = constructions.filter((c) => c.kind === 'storage');
    showStorages();
    showWood();
  }
  const setStock = (storage: number, stock: Stock, byMe: boolean, left = 0) => {
    if (byMe) carried = left;
    setStocks([[storage, stock]]);
  };
  const setLimits = (storage: number, limits: Stock) => {
    constructions = constructions.map((c) => (c.id === storage ? { ...c, limits } : c));
    storages = constructions.filter((c) => c.kind === 'storage');
    showStorages();
  };
  const chooseLimit = (storage: number, item: Item, value: number) => {
    const current = storages.find((s) => s.id === storage);
    if (!current) return;
    if (connection) connection.send({ type: 'limit', id: storage, item, value });
    else setLimits(storage, { ...limitsOf(current), [item]: value });
  };
  /** Abat un arbre : il bascule à l'opposé de notre personnage. */
  const fellTree = (index: number) => {
    const tree = world.trees[index];
    if (!tree || felled.has(index)) return;
    map.forest.fell(index, Math.atan2(tree.x - player.x, tree.z - player.z));
    felled.add(index);
    refreshTrees();
  };

  // Chacun apparaît un peu à côté des autres.
  const offset = id === 1 ? 0 : 1.2;
  let player: PlayerState = { x: spawn.x + Math.cos(id * 2.4) * offset, z: spawn.z + Math.sin(id * 2.4) * offset, heading: Math.PI };
  camera.target.set(player.x, terrain.heightAt(player.x, player.z) + 1, player.z);

  const buildMode = createBuildMode({
    scene,
    camera,
    canvas,
    terrain,
    rivers: world.rivers,
    roadLayer,
    fenceLayer,
    storageLayer,
    townHallLayer,
    fieldLayer,
    houseLayer,
    range: createRangeCircle(scene, terrain),
    territory: createRangeCircle(scene, terrain, TERRITORY_RADIUS, new Color3(0.45, 0.75, 1)),
    allyTerritory: createRangeCircle(scene, terrain, TERRITORY_RADIUS, new Color3(0.6, 1, 0.6)),
    builder,
    player: () => player,
    constructions: () => constructions,
    trees: () => obstacles,
    wood,
    // En réseau, le serveur fait foi : la construction s'affiche quand il la renvoie.
    build: (kind: Kind, points: RoadPoint[]) => {
      if (!connection) {
        const payment = pay(buildCost(kind, points), carried, ourStorages());
        if (!payment) return;
        spend(payment, true);
        const household = kind === 'house' ? { jobs: [] as Job[], needs: [] as Needs[] } : {};
        return add({ id: ++localId, kind, points, owner: id, ...household });
      }
      // La portée est vérifiée à partir de la dernière position envoyée.
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'build', kind, points });
    },
    erase: (erased) => (connection ? connection.send({ type: 'erase', id: erased }) : remove(erased)),
    move: (moved, points) => {
      if (!connection) return relocate(moved, points);
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'move', id: moved, points });
    },
  });
  showWood();
  const ourFields = () => fields().filter((f) => isAlly(builder(), f.owner));
  const farm = createFarm({
    player: () => player,
    fields: ourFields,
    sow: (field, crop) => {
      if (!connection) return setCrop(field, crop);
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'sow', id: field, crop });
    },
    room: roomForCrop,
    harvest: (field) => {
      if (!connection) return harvestHere(field);
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'harvest', id: field });
    },
  });
  /** Dépose le bois porté dans l'entrepôt ouvert. */
  const storeWood = (storage: number) => {
    const current = storages.find((s) => s.id === storage);
    if (!current) return;
    const amount = Math.min(carried, roomFor(current, 'wood', kept(storage)));
    if (amount === 0) return warn('Plus de place pour du bois ici : relève la limite ou ajoute un magasinier.');
    if (!connection) return setStock(storage, { ...stockOf(current), wood: stockOf(current).wood + amount }, true, carried - amount);
    connection.send({ type: 'state', ...player, walking: false });
    connection.send({ type: 'store', id: storage });
  };
  const actions = createActions({
    scene,
    camera,
    canvas,
    terrain,
    trees: world.trees,
    standing: (index) => !felled.has(index),
    hasLogs: (index) => felled.has(index) && !taken.has(index),
    hasStump: (index) => felled.has(index) && !uprooted.has(index),
    uproot: (index) => {
      if (!connection) return uprootStump(index, true);
      const { x, z } = world.trees[index];
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'uproot', tree: index, x, z });
    },
    storages: ourStorages,
    fields: ourFields,
    farm: farm.use,
    carried: () => carried,
    take: (index) => {
      if (!connection) return takeLogs(index, true);
      const { x, z } = world.trees[index];
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'take', tree: index, x, z });
    },
    openStorage: (storage) => {
      openedStorage = storage;
      showStorage();
    },
    houses: ourHouses,
    openHouse: (house) => {
      openedHouse = house;
      showHouse();
    },
    player: () => player,
    enabled: () => !buildMode.open(),
    swing: (tree: Tree) => {
      player = { ...player, heading: Math.atan2(tree.x - player.x, tree.z - player.z) };
      character.chop();
    },
    shake: (index) => map.forest.shake(index),
    fell: (index) => {
      if (!connection) {
        regrowing.set(index, REGROW_SECONDS);
        return fellTree(index);
      }
      const { x, z } = world.trees[index];
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'fell', tree: index, x, z });
    },
  });

  // Les habitants au travail : en réseau, le serveur valide ce qu'ils font.
  const village = createVillage({
    bedtime: () => isBedtime(daynight.hour()),
    builder,
    constructions: () => constructions,
    trees: world.trees,
    standing: (index) => !felled.has(index),
    rivers: world.rivers,
    food,
    fell: (house, resident, tree) => {
      if (connection) return connection.send({ type: 'work', id: house, resident, action: 'fell', target: tree });
      regrowing.set(tree, REGROW_SECONDS);
      fellTree(tree);
      taken.add(tree);
      refreshTrees();
    },
    deliver: (house, resident, storage) => {
      if (connection) return connection.send({ type: 'work', id: house, resident, action: 'deliver', target: storage });
      const current = storages.find((s) => s.id === storage);
      if (!current) return;
      const stock = stockOf(current);
      setStock(storage, { ...stock, wood: stock.wood + Math.min(LOGS_PER_TREE, roomFor(current, 'wood', kept(storage))) }, false);
    },
    sow: (house, resident, field, crop) =>
      connection ? connection.send({ type: 'work', id: house, resident, action: 'sow', target: field, crop }) : setCrop(field, crop),
    harvest: (house, resident, field) => {
      if (connection) return connection.send({ type: 'work', id: house, resident, action: 'harvest', target: field });
      harvestHere(field);
    },
  });

  if (connection) {
    connection.welcome.players.forEach(others.add);
    connection.welcome.felled.forEach((index) => felled.add(index));
    connection.welcome.taken.forEach((index) => taken.add(index));
    connection.welcome.uprooted.forEach((index) => uprooted.add(index));
    setConstructions(
      connection.welcome.constructions.map((c) => (c.crop ? { ...c, sownAt: Date.now() - (c.age ?? 0) * 1000 } : c)),
    );
    coop.setPairs(connection.welcome.coop);
    showWood();
    connection.send({ type: 'state', ...player, walking: false });
    connection.listen(
      (message) => {
        if (message.type === 'state') others.move(message.id, message);
        else if (message.type === 'join') others.add(message.player);
        else if (message.type === 'leave') others.remove(message.id);
        else if (message.type === 'built') add(message.construction);
        else if (message.type === 'erase') remove(message.id);
        else if (message.type === 'moved') relocate(message.id, message.points);
        else if (message.type === 'felled') fellTree(message.tree);
        else if (message.type === 'taken') takeLogs(message.tree, message.player === id);
        else if (message.type === 'uprooted') uprootStump(message.tree, message.player === id);
        else if (message.type === 'regrown') regrow(message.tree);
        else if (message.type === 'spent') spend(message, message.player === id);
        else if (message.type === 'stored') setStock(message.id, message.stock, message.player === id, message.carried);
        else if (message.type === 'job') setJob(message.id, message.resident, message.job);
        else if (message.type === 'arrival') applyHouseholds([message]);
        else if (message.type === 'residents') village.receive(message.states);
        else if (message.type === 'meal') {
          setStocks(message.stocks);
          applyMeal(message.houses);
        }
        else if (message.type === 'sown') setCrop(message.id, message.crop);
        else if (message.type === 'harvested') harvested(message.id, message.stocks);
        else if (message.type === 'limited') setLimits(message.id, message.limits);
        else if (message.type === 'coop') {
          coop.setPairs(message.pairs);
          showWood();
        } else if (message.type === 'coop-request') coop.requested(message.from);
        else if (message.type === 'coop-refused') coop.refused(message.by);
        if (message.type === 'join' || message.type === 'leave') coop.refresh();
      },
      () => {
        document.querySelector<HTMLElement>('#lost')!.hidden = false;
      },
    );
  }
  let sinceSent = 0;

  let sinceMeal = 0;

  engine.runRenderLoop(() => {
    // Plafonné pour éviter un bond après une mise en veille de la fenêtre.
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    // On reste immobile le temps de tracer : la zone de construction ne bouge pas.
    const input = relativeToCamera(buildMode.drawing() ? { x: 0, z: 0 } : readInput(), camera.alpha);
    player = movePlayer(player, input, dt, { rivers: world.rivers, trees: standingTrees, fences, storages: buildings });
    const ground = terrain.heightAt(player.x, player.z);
    const walking = input.x !== 0 || input.z !== 0;
    character.update(player, ground, walking, dt);
    others.update(dt);
    sinceSent += dt;
    if (sinceSent >= SEND_PERIOD) {
      sinceSent = 0;
      connection?.send({ type: 'state', ...player, walking });
      const states = village.states();
      if (states.length > 0) connection?.send({ type: 'residents', states: states.slice(0, 60) });
    }
    // La caméra suit le relief avec un peu d'inertie.
    camera.target.set(player.x, camera.target.y + (ground + 1 - camera.target.y) * Math.min(1, dt * 6), player.z);
    daynight.update(dt, player, terrain.heightAt);
    sun.position.copyFrom(sun.direction).scaleInPlace(-70).addInPlace(camera.target);
    view.update();
    map.forest.update(camera.position, camera.target, dt);
    buildMode.update();
    actions.update(dt);
    if (!connection && (sinceMeal += dt) >= MEAL_SECONDS) {
      sinceMeal = 0;
      const reserves = food();
      const meals = ourHouses().map((h) => {
        const needs = (h.needs ?? []).map((n) => serveMeal(n, reserves));
        const jobs = (h.jobs ?? []).map((job, i): Job => (needs[i].dead ? 'idle' : job));
        return { id: h.id, needs, jobs };
      });
      if (meals.length > 0) {
        // Ce que les habitants ont mangé sort des entrepôts.
        const eaten = new Map<number, Stock>();
        for (const crop of Object.keys(CROPS) as Crop[]) {
          for (const [storage, stock] of withdraw(applyStocks(ourStorages(), [...eaten]), crop, countOf(ourStorages(), crop) - reserves[crop])) {
            eaten.set(storage, stock);
          }
        }
        setStocks([...eaten]);
        applyMeal(meals);
      }
    }
    // Solo : de nouveaux habitants s'installent au hasard dans les maisons qui ont de la place.
    if (!connection) {
      const arrivals = ourHouses()
        .filter((h) => (h.jobs?.length ?? 0) < HOUSE_RESIDENTS && Math.random() < dt / ARRIVAL_SECONDS)
        .map((h) => ({ id: h.id, needs: [...(h.needs ?? []), newNeeds()], jobs: [...(h.jobs ?? []), 'idle' as Job] }));
      if (arrivals.length > 0) applyHouseholds(arrivals);
    }
    village.update(dt);
    houseLayer.update(dt, village.pose);
    // On s\'éloigne : le panneau de la maison se referme.
    const opened = houses().find((h) => h.id === openedHouse);
    if (opened && Math.hypot(opened.points[0][0] - player.x, opened.points[0][1] - player.z) > 9) {
      openedHouse = null;
      showHouse();
    }
    const shop = storages.find((s) => s.id === openedStorage);
    if (shop && Math.hypot(shop.points[0][0] - player.x, shop.points[0][1] - player.z) > 9) {
      openedStorage = null;
      showStorage();
    }
    farm.update();
    if (stagesKey() !== drawnStages) showFields();
    for (const [index, left] of regrowing) {
      if (left > dt) regrowing.set(index, left - dt);
      else regrow(index);
    }
    // Le brouillard recule avec le zoom : le personnage reste toujours net.
    scene.fogStart = camera.radius + 14;
    scene.fogEnd = camera.radius + 58;
    water.update(dt, camera.target);
    scene.render();
    tag.place(character.root.position);
    others.placeTags();
    houseLayer.placeTags();
  });

  window.addEventListener('resize', () => engine.resize());
}

document.querySelector<HTMLButtonElement>('#back')!.onclick = () => location.reload();
void showMenu().then(startGame);
