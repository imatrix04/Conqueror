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
import { createCharacter } from './render/character';
import { createMap } from './render/map';
import { createWater } from './render/water';

// Nouvelle carte à chaque lancement ; `?seed=123` dans l'adresse en rejoue une.
const seed = Number(new URLSearchParams(location.search).get('seed')) || 1 + Math.floor(Math.random() * 999999);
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
document.querySelector('#help')!.append(` · Carte n° ${seed}`);
const character = createCharacter(scene, shadows);
const readInput = createKeyboardInput();

let player: PlayerState = { ...spawn, heading: Math.PI };
camera.target.set(spawn.x, terrain.heightAt(spawn.x, spawn.z) + 1, spawn.z);

engine.runRenderLoop(() => {
  // Plafonné pour éviter un bond après une mise en veille de la fenêtre.
  const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
  const input = readInput();
  player = movePlayer(player, input, dt, world);
  const ground = terrain.heightAt(player.x, player.z);
  character.update(player, ground, input.x !== 0 || input.z !== 0, dt);
  // La caméra suit le relief avec un peu d'inertie.
  camera.target.set(player.x, camera.target.y + (ground + 1 - camera.target.y) * Math.min(1, dt * 6), player.z);
  sun.position.copyFrom(sun.direction).scaleInPlace(-70).addInPlace(camera.target);
  forest.update(camera.position, camera.target, dt);
  // Le brouillard recule avec le zoom : le personnage reste toujours net.
  scene.fogStart = camera.radius + 14;
  scene.fogEnd = camera.radius + 58;
  water.update(dt);
  scene.render();
});

window.addEventListener('resize', () => engine.resize());
