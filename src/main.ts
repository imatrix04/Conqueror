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
import { padOf } from './game/storage';
import { LOGS_PER_TREE, REGROW_SECONDS, WOOD_PER_STUMP } from './game/wood';
import { createStorageLayer } from './render/storage';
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
  sky.intensity = 0.7;
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.4), scene);
  sun.position = new Vector3(30, 60, -25);
  sun.intensity = 0.7;
  // Bornes serrées : sinon le `bias` ci-dessous efface les ombres.
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 160;
  const shadows = new ShadowGenerator(2048, sun);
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

  /** Liste des joueurs, et pour l'hôte l'adresse à donner à ses amis. */
  const showRoster = () => {
    const roster = document.querySelector<HTMLElement>('#roster')!;
    const line = (text: string, className = '') => Object.assign(document.createElement('div'), { textContent: text, className });
    roster.replaceChildren(...[name, ...others.names()].map((player) => line(player)));
    if (invite) {
      roster.append(
        line(invite.length ? 'Adresse à donner à tes amis :' : 'Aucun réseau détecté.', 'title'),
        ...invite.map((address) => line(address, 'address')),
      );
    }
    roster.hidden = false;
  };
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
  const wood = () => storages.reduce((sum, s) => sum + (s.stock ?? 0), carried);
  const storageLayer = createStorageLayer(scene, terrain, shadows);
  let storages: Construction[] = [];
  let carried = 0;
  /** Compteur de bois à l'écran, et fagot sur le dos. */
  const showWood = () => {
    const stock = storages.reduce((sum, s) => sum + (s.stock ?? 0), 0);
    const panel = document.querySelector<HTMLElement>('#wood')!;
    panel.hidden = false;
    panel.textContent = `Bois porté : ${carried}/9` + (storages.length > 0 ? ` · En entrepôt : ${stock}` : '');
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
    // Le sol est aussi aplani (et l'herbe retirée) sous les bâtiments.
    const flattened = [...roads, ...storages.map((s) => ({ id: s.id, points: padOf(s.points) }))];
    applyRoads(terrain, flattened, world.rivers);
    map.reshape(flattened);
    roadLayer.show(roads);
    fenceLayer.show(fences);
    storageLayer.show(storages.map((s) => ({ id: s.id, points: s.points, stock: s.stock ?? 0 })));
    refreshTrees();
    showWood();
  };
  const add = (construction: Construction) => setConstructions([...constructions, construction]);
  const remove = (removed: number) => setConstructions(constructions.filter((c) => c.id !== removed));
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
    const stocks = new Map(payment.stocks);
    constructions = constructions.map((c) => (stocks.has(c.id) ? { ...c, stock: stocks.get(c.id) } : c));
    storages = constructions.filter((c) => c.kind === 'storage');
    storageLayer.show(storages.map((s) => ({ id: s.id, points: s.points, stock: s.stock ?? 0 })));
    showWood();
  };
  const setStock = (storage: number, stock: number, byMe: boolean) => {
    if (byMe) carried = 0;
    constructions = constructions.map((c) => (c.id === storage ? { ...c, stock } : c));
    storages = constructions.filter((c) => c.kind === 'storage');
    storageLayer.show(storages.map((s) => ({ id: s.id, points: s.points, stock: s.stock ?? 0 })));
    showWood();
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
    range: createRangeCircle(scene, terrain),
    player: () => player,
    constructions: () => constructions,
    trees: () => obstacles,
    wood,
    // En réseau, le serveur fait foi : la construction s'affiche quand il la renvoie.
    build: (kind: Kind, points: RoadPoint[]) => {
      if (!connection) {
        const payment = pay(buildCost(kind, points), carried, storages);
        if (!payment) return;
        spend(payment, true);
        return add({ id: ++localId, kind, points });
      }
      // La portée est vérifiée à partir de la dernière position envoyée.
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'build', kind, points });
    },
    erase: (erased) => (connection ? connection.send({ type: 'erase', id: erased }) : remove(erased)),
  });
  showWood();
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
    storages: () => storages,
    carried: () => carried,
    take: (index) => {
      if (!connection) return takeLogs(index, true);
      const { x, z } = world.trees[index];
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'take', tree: index, x, z });
    },
    store: (storage) => {
      if (!connection) {
        const target = storages.find((s) => s.id === storage);
        return setStock(storage, (target?.stock ?? 0) + carried, true);
      }
      connection.send({ type: 'state', ...player, walking: false });
      connection.send({ type: 'store', id: storage });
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

  if (connection) {
    connection.welcome.players.forEach(others.add);
    connection.welcome.felled.forEach((index) => felled.add(index));
    connection.welcome.taken.forEach((index) => taken.add(index));
    connection.welcome.uprooted.forEach((index) => uprooted.add(index));
    setConstructions(connection.welcome.constructions);
    connection.send({ type: 'state', ...player, walking: false });
    connection.listen(
      (message) => {
        if (message.type === 'state') others.move(message.id, message);
        else if (message.type === 'join') others.add(message.player);
        else if (message.type === 'leave') others.remove(message.id);
        else if (message.type === 'built') add(message.construction);
        else if (message.type === 'erase') remove(message.id);
        else if (message.type === 'felled') fellTree(message.tree);
        else if (message.type === 'taken') takeLogs(message.tree, message.player === id);
        else if (message.type === 'uprooted') uprootStump(message.tree, message.player === id);
        else if (message.type === 'regrown') regrow(message.tree);
        else if (message.type === 'spent') spend(message, message.player === id);
        else if (message.type === 'stored') setStock(message.id, message.stock, message.player === id);
        if (message.type === 'join' || message.type === 'leave') showRoster();
      },
      () => {
        document.querySelector<HTMLElement>('#lost')!.hidden = false;
      },
    );
    showRoster();
  }
  let sinceSent = 0;

  engine.runRenderLoop(() => {
    // Plafonné pour éviter un bond après une mise en veille de la fenêtre.
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    // On reste immobile le temps de tracer : la zone de construction ne bouge pas.
    const input = relativeToCamera(buildMode.drawing() ? { x: 0, z: 0 } : readInput(), camera.alpha);
    player = movePlayer(player, input, dt, { rivers: world.rivers, trees: standingTrees, fences, storages });
    const ground = terrain.heightAt(player.x, player.z);
    const walking = input.x !== 0 || input.z !== 0;
    character.update(player, ground, walking, dt);
    others.update(dt);
    sinceSent += dt;
    if (sinceSent >= SEND_PERIOD) {
      sinceSent = 0;
      connection?.send({ type: 'state', ...player, walking });
    }
    // La caméra suit le relief avec un peu d'inertie.
    camera.target.set(player.x, camera.target.y + (ground + 1 - camera.target.y) * Math.min(1, dt * 6), player.z);
    sun.position.copyFrom(sun.direction).scaleInPlace(-70).addInPlace(camera.target);
    view.update();
    map.forest.update(camera.position, camera.target, dt);
    buildMode.update();
    actions.update(dt);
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
  });

  window.addEventListener('resize', () => engine.resize());
}

document.querySelector<HTMLButtonElement>('#back')!.onclick = () => location.reload();
void showMenu().then(startGame);
