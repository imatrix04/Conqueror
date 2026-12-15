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
import { isRelief, RELIEF_RADIUS, type Stamp } from './game/relief';
import { createCameraControl, relativeToCamera } from './camera';
import { createActions } from './chop';
import { isKept, isQuarrying, isRunning, isSawing, JOB_NAMES, type Job } from './game/jobs';
import { assignJobs, MAX_QUOTA, noQuotas, WORK_JOBS, type Quotas, type WorkJob } from './game/workforce';
import { applyStocks, countOf, deposit, foodIn, ITEM_NAMES, ITEMS, limitsOf, maxLimit, roomFor, stockOf, storageCapacity, withdraw, type Item, type Stock } from './game/stock';
import { ARRIVAL_SECONDS, HOUSE_RESIDENTS } from './game/house';
import { createHouseLayer, MARKS } from './render/house';
import { personOf } from './game/people';
import { createVillage } from './village';
import { isPlot, isSolid, padOf } from './game/storage';
import { CROPS, stageOf, type Crop } from './game/farming';
import { createFarm } from './farm';
import { createFieldLayer } from './render/fields';
import { createDayNight } from './render/daynight';
import { createAnimals, PLAYER_MAX_HP, WOOL_YIELD } from './game/animals';
import { createAnimalLayer } from './render/animals';
import { createPastureLayer } from './render/pasture';
import { daylightAt } from './game/daytime';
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
import { createLampLayer } from './render/lamps';
import { createPlantLayer } from './render/plants';
import { isPlant } from './game/plants';
import { createMillLayer } from './render/mill';
import { createSawmillLayer } from './render/sawmill';
import { createQuarryLayer } from './render/quarry';
import { FOREST_REGROW_SECONDS, inForest, SAWMILL_RADIUS } from './game/sawmill';
import { QUARRY_RADIUS } from './game/quarry';
import { createRockLayer } from './render/rocks';
import type { Tree } from './game/trees';
import { rockObstacles, STONE_PER_MINING } from './game/rocks';
import { grind, MILL_SECONDS as GRIND_SECONDS } from './game/mill';
import { createRoadLayer } from './render/roads';
import { settings } from './settings';
import { createWater } from './render/water';

/** Intervalle entre deux envois de notre position. */
const SEND_PERIOD = 1 / 20;

function startGame({ name, seed, connection, invite }: Session): void {
  const world = createWorld(seed);
  const { terrain, spawn } = world;

  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  // Mode patate : pas de lissage, et une image moins définie, étirée à l'écran.
  const engine = new Engine(canvas, !settings.lowResolution);
  if (settings.lowResolution) engine.setHardwareScalingLevel(1.5);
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
  // Mode patate : rien n'est dessiné au-delà du brouillard.
  if (settings.lowResolution) camera.maxZ = 110;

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
  const shadows = new ShadowGenerator(settings.shadows ? 2048 : 128, sun);
  // Sans ombres, la carte d'ombres n'est plus dessinée du tout.
  scene.shadowsEnabled = settings.shadows;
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
  /** Pierre déjà tirée de chaque rocher (numéro -> quantité). */
  const mined = new Map<number, number>();
  const rockLeft = (index: number) => Math.max(0, (world.rocks[index]?.stone ?? 0) - (mined.get(index) ?? 0));
  /** Les rochers restants : ils barrent le passage comme des troncs. */
  let rockBlockers: Tree[] = rockObstacles(world.rocks, rockLeft);
  let obstacles = [...world.trees, ...rockBlockers];
  /** Les entrepôts où l\'on peut puiser : les siens et ceux du partenaire. */
  const ourStorages = () => storages.filter((s) => isAlly(builder(), s.owner));
  const wood = () => countOf(ourStorages(), 'wood') + carried;
  const storageLayer = createStorageLayer(scene, terrain, shadows);
  let storages: Construction[] = [];
  const townHallLayer = createTownHallLayer(scene, terrain, shadows);
  const lampLayer = createLampLayer(scene, terrain, shadows);
  const plantLayer = createPlantLayer(scene, terrain, shadows);
  const millLayer = createMillLayer(scene, terrain, shadows);
  const sawmillLayer = createSawmillLayer(scene, terrain, shadows);
  /** Les scieries : la scie tourne tant qu'un bûcheron les tient. */
  const showSawmills = () =>
    sawmillLayer.show(
      constructions
        .filter((c) => c.kind === 'sawmill')
        .map((c) => ({ id: c.id, points: c.points, running: isSawing(c.id, constructions, (owner) => isAlly(builder(), owner)) })),
    );
  const quarryLayer = createQuarryLayer(scene, terrain, shadows);
  /** Les carrières : le treuil tourne tant qu'un mineur les tient. */
  const showQuarries = () =>
    quarryLayer.show(
      constructions
        .filter((c) => c.kind === 'quarry')
        .map((c) => ({ id: c.id, points: c.points, running: isQuarrying(c.id, constructions, (owner) => isAlly(builder(), owner)) })),
    );
  /** Temps avant qu'un arbre abattu repousse : vite dans la forêt d'une scierie en activité. */
  const regrowIn = (tree: number) => {
    const { x, z } = world.trees[tree];
    const active = constructions.filter((c) => c.kind === 'sawmill' && isSawing(c.id, constructions, (owner) => isAlly(builder(), owner)));
    return inForest(active, x, z, 1) ? FOREST_REGROW_SECONDS : REGROW_SECONDS;
  };
  const rockLayer = createRockLayer(scene, terrain, shadows, world.rocks);
  /** Les moulins, avec ou sans meunier : leurs ailes tournent ou non. */
  const showMills = () =>
    millLayer.show(
      constructions
        .filter((c) => c.kind === 'mill')
        .map((c) => ({ id: c.id, points: c.points, running: isRunning(c.id, constructions, (owner) => isAlly(builder(), owner)) })),
    );
  const houseLayer = createHouseLayer(scene, terrain, shadows);
  const pastureLayer = createPastureLayer(scene, terrain, shadows);
  const animalLayer = createAnimalLayer(scene, terrain, shadows);
  const houses = () => constructions.filter((c) => c.kind === 'house');
  const ourHouses = () => houses().filter((h) => h.owner === id);
  /** Les maisons du village : les nôtres et celles du partenaire de coop. */
  const alliedHouses = () => houses().filter((h) => isAlly(builder(), h.owner));
  const kept = (storage: number) => isKept(storage, constructions, (owner) => isAlly(builder(), owner));
  /** Panneau d'une maison : le métier de ses habitants. */
  const housePanel = document.querySelector<HTMLElement>('#house')!;
  let openedHouse: number | null = null;
  const showHouse = () => {
    const house = alliedHouses().find((h) => h.id === openedHouse);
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
        Object.assign(document.createElement('small'), { textContent: needs.dead ? '' : `Métier : ${JOB_NAMES[job]}` }),
        Object.assign(document.createElement('small'), { textContent: needs.dead ? '' : skillsText(person.skills) }),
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
  /** Aptitudes d'un habitant, en étoiles (de 1 à 3). */
  const skillsText = (skills: Record<WorkJob, number>) =>
    'Aptitudes : ' + WORK_JOBS.map((job) => `${JOB_NAMES[job]} ${'★'.repeat(1 + Math.floor(skills[job] * 3))}`).join(' · ');

  /** Métiers voulus par chaque village, tels que le serveur les connaît. */
  let quotaList: [number, Quotas][] = [];
  const teamKey = () => Math.min(id, builder().partner ?? id);
  const quotas = (): Quotas => quotaList.find(([team]) => team === teamKey())?.[1] ?? noQuotas();
  /** Les habitants vivants du village. */
  const villagers = () =>
    alliedHouses().flatMap((h) =>
      (h.needs ?? []).flatMap((n, resident) =>
        n.dead ? [] : [{ house: h.id, resident, job: h.jobs?.[resident] ?? ('idle' as Job), person: personOf(seed, h.id, resident) }],
      ),
    );
  /** En solo, on redistribue les métiers ici ; en réseau, c'est le serveur. */
  const reassignHere = () => {
    const mine = villagers();
    const jobs = assignJobs(
      mine.map(({ house, resident, person }) => ({ key: `${house}-${resident}`, skills: person.skills })),
      quotas(),
    );
    constructions = constructions.map((c) =>
      c.kind === 'house' && isAlly(builder(), c.owner)
        ? { ...c, jobs: (c.needs ?? []).map((_, i) => jobs.get(`${c.id}-${i}`) ?? 'idle') }
        : c,
    );
    showHouse();
    showWood();
  };
  const chooseQuota = (job: WorkJob, count: number) => {
    if (connection) return connection.send({ type: 'quota', job, count });
    quotaList = [[teamKey(), { ...quotas(), [job]: count }]];
    reassignHere();
  };
  /** Page de gestion : combien d'habitants pour chaque métier. */
  const managePanel = document.querySelector<HTMLElement>('#manage')!;
  const showManage = () => {
    if (managePanel.hidden) return;
    const people = villagers();
    const wanted = quotas();
    const count = (job: Job) => people.filter((p) => p.job === job).length;
    const sum = WORK_JOBS.reduce((total, job) => total + wanted[job], 0);
    const button = (label: string, disabled: boolean, action: () => void) => {
      const result = Object.assign(document.createElement('button'), { type: 'button', textContent: label, disabled });
      result.onclick = () => {
        result.blur();
        action();
      };
      return result;
    };
    const header = document.createElement('header');
    header.append(
      Object.assign(document.createElement('b'), { textContent: 'Gestion du village' }),
      button('Fermer', false, () => toggleManage(false)),
    );
    const rows = WORK_JOBS.map((job) => {
      const row = document.createElement('div');
      row.className = 'job';
      row.append(
        Object.assign(document.createElement('b'), { textContent: JOB_NAMES[job] }),
        button('−', wanted[job] <= 0, () => chooseQuota(job, wanted[job] - 1)),
        Object.assign(document.createElement('output'), { textContent: String(wanted[job]) }),
        button('+', sum >= people.length || wanted[job] >= MAX_QUOTA, () => chooseQuota(job, wanted[job] + 1)),
        Object.assign(document.createElement('small'), { textContent: `${count(job)} en poste` }),
      );
      return row;
    });
    const summary = Object.assign(document.createElement('p'), {
      textContent: `${people.length} habitant(s) · ${count('idle')} sans métier. Les plus doués pour chaque métier sont choisis en priorité.`,
    });
    const list = people.map(({ person, job }) => {
      const line = document.createElement('li');
      line.append(
        Object.assign(document.createElement('b'), { textContent: `${person.first} ${person.last}` }),
        Object.assign(document.createElement('span'), { textContent: JOB_NAMES[job] }),
        Object.assign(document.createElement('small'), { textContent: skillsText(person.skills).replace('Aptitudes : ', '') }),
      );
      return line;
    });
    const roster = document.createElement('ul');
    roster.append(...list);
    managePanel.replaceChildren(header, ...rows, summary, roster);
  };
  const toggleManage = (open = managePanel.hidden) => {
    managePanel.hidden = !open;
    showManage();
  };
  document.querySelector<HTMLElement>('#manage-open')!.onclick = (event) => {
    (event.currentTarget as HTMLElement).blur();
    toggleManage();
  };
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyG' && !event.repeat && !(event.target instanceof HTMLInputElement)) toggleManage();
    if (event.code === 'Escape' && !managePanel.hidden) toggleManage(false);
  });
  /** Le serveur a redistribué les métiers. */
  const setWorkforce = (list: [number, Quotas][], changed: { id: number; jobs: Job[] }[]) => {
    quotaList = list;
    const updates = new Map(changed.map((h) => [h.id, h.jobs]));
    constructions = constructions.map((c) => (updates.has(c.id) ? { ...c, jobs: updates.get(c.id) } : c));
    showMills();
    showSawmills();
    showQuarries();
    showHouse();
    showWood();
    showManage();
  };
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
      textContent: `Place : ${total} / ${capacity} · limites ${ITEMS.reduce((sum, item) => sum + limits[item], 0)} / ${capacity}${isKeptNow ? ' (tenu par un magasinier)' : ' · un magasinier l’agrandirait'}. Répartis la place entre le bois, le blé, les patates et la farine.`,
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
    if (!connection) reassignHere();
    showMills();
    showSawmills();
    showQuarries();
    showHouses(constructions);
    showHouse();
    showResources();
    showManage();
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
    set('flour', countOf(ourStorages(), 'flour'));
    set('stone', countOf(ourStorages(), 'stone'));
    set('wool', countOf(ourStorages(), 'wool'));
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
  let standingTrees = [...world.trees, ...rockBlockers];
  /** Après qu'un rocher a perdu de la pierre : sa taille, et le passage qu'il barre. */
  const refreshRocks = () => {
    rockBlockers = rockObstacles(world.rocks, rockLeft);
    rockLayer.show(rockLeft);
    refreshTrees();
  };
  rockLayer.show(rockLeft);
  /** Une charge de pierre tirée d'un rocher, par nous ou par un autre joueur. */
  const minedStone = (rock: number, amount: number, stocks: [number, Stock][], byMe: boolean) => {
    mined.set(rock, (mined.get(rock) ?? 0) + amount);
    setStocks(stocks);
    refreshRocks();
    if (byMe) warn(`+${amount} pierre`);
  };
  /** Place dans nos entrepôts pour de la pierre. */
  const stoneRoom = () => ourStorages().reduce((sum, s) => sum + roomFor(s, 'stone', kept(s.id)), 0);
  /** Après un arbre abattu ou des travaux : arbres, souches et bûches. */
  const refreshTrees = () => {
    standingTrees = [...world.trees.filter((_, index) => !felled.has(index)), ...rockBlockers];
    obstacles = [...world.trees.filter((_, index) => !felled.has(index) || !uprooted.has(index)), ...rockBlockers];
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
    buildings = next.filter(isSolid);
    // Le sol est aussi aplani (et l'herbe retirée) sous les bâtiments.
    const flattened = [...roads, ...next.filter(isPlot).map((b) => ({ id: b.id, points: padOf(b.points, b.kind) }))];
    applyRoads(terrain, flattened, world.rivers, next.filter((c): c is Construction & Stamp => isRelief(c.kind)));
    map.reshape(flattened);
    roadLayer.show(roads);
    fenceLayer.show(fences);
    showStorages();
    townHallLayer.show(next.filter((c) => c.kind === 'townhall'));
    lampLayer.show(next.filter((c) => c.kind === 'lamp'));
    plantLayer.show(next.flatMap((c) => (isPlant(c.kind) ? [{ kind: c.kind, points: c.points }] : [])));
    pastureLayer.show(next.filter((c) => c.kind === 'pasture'));
    showMills();
    showSawmills();
    showQuarries();
    showHouses(next);
    showHouse();
    showFields();
    showResources();
    refreshTrees();
    showWood();
  };
  const add = (construction: Construction) => setConstructions([...constructions, construction]);
  const remove = (removed: number) => {
    setConstructions(constructions.filter((c) => c.id !== removed));
    if (!connection) reassignHere();
  };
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
    lampLayer,
    plantLayer,
    millLayer,
    sawmillLayer,
    quarryLayer,
    quarryRings: Array.from({ length: 6 }, () => createRangeCircle(scene, terrain, QUARRY_RADIUS, new Color3(0.7, 0.75, 0.85))),
    quarryPreview: createRangeCircle(scene, terrain, QUARRY_RADIUS, new Color3(0.7, 0.75, 0.85)),
    forestRings: Array.from({ length: 6 }, () => createRangeCircle(scene, terrain, SAWMILL_RADIUS, new Color3(0.95, 0.75, 0.35))),
    forestPreview: createRangeCircle(scene, terrain, SAWMILL_RADIUS, new Color3(0.95, 0.75, 0.35)),
    reliefPreview: createRangeCircle(scene, terrain, RELIEF_RADIUS, new Color3(0.85, 0.65, 0.4)),
    pastureLayer,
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
  // --- Animaux : un seul poste (le gardien) fait vivre moutons et loups, les autres l'écoutent ---
  const animals = createAnimals(seed, spawn, world.rivers);
  let keeping = !connection || connection.welcome.keeper === id;
  let sinceAnimals = 0;
  /** Joueurs relevés depuis le dernier envoi aux autres. */
  const revivedSoon: number[] = [];
  let health = PLAYER_MAX_HP;
  let hurtFlash = 0;
  const healthBox = document.querySelector<HTMLElement>('#health')!;
  const showHealth = () => {
    healthBox.hidden = false;
    healthBox.querySelector<HTMLElement>('i')!.style.width = `${(health / PLAYER_MAX_HP) * 100}%`;
    healthBox.querySelector('b')!.textContent = `${health} / ${PLAYER_MAX_HP}`;
    healthBox.classList.toggle('low', health <= PLAYER_MAX_HP * 0.3);
    document.querySelector<HTMLElement>('#down')!.hidden = health > 0;
  };
  const readHealth = (list: readonly (readonly [number, number])[]) => {
    const mine = list.find(([who]) => who === id)?.[1];
    if (mine === undefined || mine === health) return;
    if (mine < health) hurtFlash = 0.5;
    health = mine;
    showHealth();
  };
  /** Relevé après une chute : retour au point de départ. */
  const revive = () => {
    player = { x: spawn.x, z: spawn.z, heading: player.heading };
    connection?.send({ type: 'state', ...player, walking: false });
  };
  if (connection) {
    if (keeping) animals.adopt(connection.welcome.animals);
    else animalLayer.show(connection.welcome.animals);
  }
  showHealth();
  /** Un coup de hache sur un loup. */
  const strikeWolf = (wolf: number) => {
    if (keeping) return void animals.strike(wolf, player);
    connection?.send({ type: 'state', ...player, walking: false });
    connection?.send({ type: 'strike', id: wolf });
  };
  /** Tond un mouton : la laine rejoint les entrepôts. */
  const shearSheep = (sheep: number): string | null => {
    const view = animalLayer.list().find((a) => a.id === sheep);
    if (!view || view.wool < 0.99) return null;
    if (deposit(ourStorages(), 'wool', WOOL_YIELD, kept).stored === 0) return 'Aucune place pour de la laine : bâtis un entrepôt ou relève sa limite.';
    if (!connection) {
      if (animals.shear(sheep) === 0) return null;
      const { stocks, stored } = deposit(ourStorages(), 'wool', WOOL_YIELD, kept);
      setStocks(stocks);
      return `+${stored} laine`;
    }
    connection.send({ type: 'state', ...player, walking: false });
    connection.send({ type: 'shear', id: sheep });
    return `+${WOOL_YIELD} laine`;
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
    rocks: world.rocks,
    rockLeft,
    stoneRoom,
    mine: (index) => {
      const rock = world.rocks[index];
      if (!connection) {
        const made = deposit(ourStorages(), 'stone', Math.min(STONE_PER_MINING, rockLeft(index)), kept);
        if (made.stored > 0) minedStone(index, made.stored, made.stocks, true);
        return;
      }
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'mine', rock: index, x: rock.x, z: rock.z });
    },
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
    houses: alliedHouses,
    openHouse: (house) => {
      openedHouse = house;
      showHouse();
    },
    player: () => player,
    enabled: () => !buildMode.open() && health > 0,
    swing: (at) => {
      player = { ...player, heading: Math.atan2(at.x - player.x, at.z - player.z) };
      character.chop();
    },
    face: (at) => {
      player = { ...player, heading: Math.atan2(at.x - player.x, at.z - player.z) };
    },
    animals: () => animalLayer.list(),
    strike: strikeWolf,
    shear: shearSheep,
    shake: (index) => map.forest.shake(index),
    fell: (index) => {
      if (!connection) {
        regrowing.set(index, regrowIn(index));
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
    blockers: () => rockBlockers,
    rocks: world.rocks,
    rockLeft,
    mine: (house, resident, rock) => {
      const { x, z } = world.rocks[rock];
      if (connection) return connection.send({ type: 'work', id: house, resident, action: 'mine', target: rock, x, z });
      const made = deposit(ourStorages(), 'stone', Math.min(STONE_PER_MINING, rockLeft(rock)), kept);
      if (made.stored > 0) minedStone(rock, made.stored, made.stocks, false);
    },
    standing: (index) => !felled.has(index),
    rivers: world.rivers,
    food,
    fell: (house, resident, tree) => {
      if (connection) {
        const { x, z } = world.trees[tree];
        return connection.send({ type: 'work', id: house, resident, action: 'fell', target: tree, x, z });
      }
      regrowing.set(tree, regrowIn(tree));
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
    connection.welcome.mined.forEach(([rock, amount]) => mined.set(rock, amount));
    refreshRocks();
    setConstructions(
      connection.welcome.constructions.map((c) => (c.crop ? { ...c, sownAt: Date.now() - (c.age ?? 0) * 1000 } : c)),
    );
    coop.setPairs(connection.welcome.coop);
    quotaList = connection.welcome.quotas;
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
        else if (message.type === 'workforce') setWorkforce(message.quotas, message.houses);
        else if (message.type === 'arrival') applyHouseholds([message]);
        else if (message.type === 'residents') village.receive(message.states);
        else if (message.type === 'meal') {
          setStocks(message.stocks);
          applyMeal(message.houses);
        }
        else if (message.type === 'keeper') {
          keeping = message.id === id;
          if (keeping) animals.adopt(message.animals ?? []);
        } else if (message.type === 'animals') {
          if (keeping) return;
          animalLayer.show(message.animals);
          readHealth(message.hp);
          if (message.revived.includes(id)) revive();
        } else if (message.type === 'strike') {
          const from = others.positions().find((p) => p.id === message.player);
          if (keeping && from) animals.strike(message.id, from);
        } else if (message.type === 'sheared') {
          setStocks(message.stocks);
          const sheep = animals.animals.find((a) => a.id === message.id);
          if (keeping && sheep) sheep.wool = 0;
        } else if (message.type === 'sown') setCrop(message.id, message.crop);
        else if (message.type === 'harvested') harvested(message.id, message.stocks);
        else if (message.type === 'mined') minedStone(message.rock, message.amount, message.stocks, message.player === id);
        else if (message.type === 'stocks') setStocks(message.stocks);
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
  let sinceGrind = 0;

  engine.runRenderLoop(() => {
    // Plafonné pour éviter un bond après une mise en veille de la fenêtre.
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    // On reste immobile le temps de tracer : la zone de construction ne bouge pas.
    const input = relativeToCamera(buildMode.drawing() || health <= 0 ? { x: 0, z: 0 } : readInput(), camera.alpha);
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
    millLayer.update(dt);
    sawmillLayer.update(dt);
    quarryLayer.update(dt);
    lampLayer.setNight(daylightAt(daynight.hour()).night);
    if (keeping) {
      const events = animals.step(dt, {
        rivers: world.rivers,
        trees: standingTrees,
        fences,
        buildings,
        pens: constructions.filter((c) => c.kind === 'pasture'),
        players: [{ id, x: player.x, z: player.z }, ...others.positions()],
        night: daylightAt(daynight.hour()).night > 0.5,
      });
      animalLayer.show(animals.animals);
      readHealth([...animals.hp]);
      if (events.revived.includes(id)) revive();
      if (connection) {
        revivedSoon.push(...events.revived);
        if ((sinceAnimals += dt) >= 0.125) {
          sinceAnimals = 0;
          connection.send({ type: 'animals', animals: animals.snapshot(), hp: [...animals.hp], revived: revivedSoon.splice(0) });
        }
      }
    }
    animalLayer.update(dt);
    hurtFlash = Math.max(0, hurtFlash - dt);
    document.querySelector<HTMLElement>('#hurt')!.style.opacity = String(Math.min(0.6, hurtFlash * 1.2));
    sun.position.copyFrom(sun.direction).scaleInPlace(-70).addInPlace(camera.target);
    view.update();
    map.forest.update(camera.position, camera.target, dt);
    buildMode.update();
    actions.update(dt);
    // Solo : chaque moulin tenu par un meunier moud une fournée.
    if (!connection && (sinceGrind += dt) >= GRIND_SECONDS) {
      sinceGrind = 0;
      const allied = (owner?: number) => isAlly(builder(), owner);
      const running = constructions.filter((c) => c.kind === 'mill' && allied(c.owner) && isRunning(c.id, constructions, allied));
      for (let i = 0; i < running.length; i++) {
        const stocks = grind(ourStorages(), kept);
        if (stocks) setStocks(stocks);
      }
    }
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
    animalLayer.placeBars();
    houseLayer.placeTags();
  });

  window.addEventListener('resize', () => engine.resize());
}

document.querySelector<HTMLButtonElement>('#back')!.onclick = () => location.reload();
void showMenu().then(startGame);
