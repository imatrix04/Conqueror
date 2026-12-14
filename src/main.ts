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
import { createWorld } from './game/world';
import { createKeyboardInput } from './input';
import { showMenu, type Session } from './menu';
import { createCharacter } from './render/character';
import { createMap } from './render/map';
import { createNameTag, createOthers, vestColor } from './render/others';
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

  // Vue de dessus inclinée ; seule la molette agit sur la caméra.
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

  const forest = createMap(scene, world, shadows);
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

  // Chacun apparaît un peu à côté des autres.
  const offset = id === 1 ? 0 : 1.2;
  let player: PlayerState = { x: spawn.x + Math.cos(id * 2.4) * offset, z: spawn.z + Math.sin(id * 2.4) * offset, heading: Math.PI };
  camera.target.set(player.x, terrain.heightAt(player.x, player.z) + 1, player.z);

  if (connection) {
    connection.welcome.players.forEach(others.add);
    connection.send({ type: 'state', ...player, walking: false });
    connection.listen(
      (message) => {
        if (message.type === 'state') others.move(message.id, message);
        else if (message.type === 'join') others.add(message.player);
        else if (message.type === 'leave') others.remove(message.id);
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
    const input = readInput();
    player = movePlayer(player, input, dt, world);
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
    forest.update(camera.position, camera.target, dt);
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
