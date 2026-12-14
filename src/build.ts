// Mode construction : le menu ouvert avec B, et le tracé à la souris autour du personnage.
import '@babylonjs/core/Culling/ray';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { blockingTrees, inRange, makeFencePath, snapToFence, type Construction, type Kind } from './game/constructions';
import { makeRoadPath, roadAt, type RoadPoint } from './game/roads';
import { fenceCost, STORAGE_COST } from './game/economy';
import type { River } from './game/rivers';
import { pathHitsStorage, ROAD_CLEARANCE, storageObstacle, storagePoints, footprint, distanceToFootprint } from './game/storage';
import type { Tree } from './game/trees';
import type { Terrain } from './game/terrain';
import type { FenceLayer } from './render/fences';
import type { RangeCircle } from './render/range';
import type { RoadLayer } from './render/roads';
import type { StorageLayer } from './render/storage';

type Tool = Kind | 'erase';

interface BuildOptions {
  scene: Scene;
  camera: Camera;
  canvas: HTMLCanvasElement;
  terrain: Terrain;
  rivers: readonly River[];
  roadLayer: RoadLayer;
  fenceLayer: FenceLayer;
  storageLayer: StorageLayer;
  range: RangeCircle;
  player(): { x: number; z: number };
  constructions(): readonly Construction[];
  /** Bois disponible : porté et entreposé. */
  wood(): number;
  /** Les arbres et les souches : on ne construit pas dessus. */
  trees(): readonly Tree[];
  build(kind: Kind, points: RoadPoint[]): void;
  erase(id: number): void;
}

export interface BuildMode {
  /** Vrai pendant qu'un tracé est en cours. */
  drawing(): boolean;
  open(): boolean;
  /** À appeler à chaque image. */
  update(): void;
}

const OBSTACLE = 'Impossible : un arbre ou une souche gêne. Coupe-le d’abord (B pour fermer, puis clic dessus).';
const BUILDING = 'Impossible : un bâtiment gêne la construction.';

const HINTS: Record<Tool, string> = {
  road: 'Maintiens le clic gauche et dessine la route. Clic droit pour annuler.',
  fence: 'Maintiens le clic gauche et tire la clôture (1 bois pour 2 travées). Clic droit pour annuler.',
  storage: `Clique pour poser l’entrepôt (${STORAGE_COST} bois). R pour le tourner.`,
  erase: 'Clique sur une route, une clôture ou un entrepôt vide pour le supprimer.',
};

export function createBuildMode(options: BuildOptions): BuildMode {
  const { scene, camera, canvas, terrain, rivers, roadLayer, fenceLayer, storageLayer, range } = options;
  const { player, constructions, build, erase } = options;
  const fences = () => constructions().filter((c) => c.kind === 'fence');
  const storages = () => constructions().filter((c) => c.kind === 'storage');
  const roads = () => constructions().filter((c) => c.kind === 'road');
  const menu = document.querySelector<HTMLElement>('#build')!;
  const hint = document.querySelector<HTMLElement>('#build-hint')!;
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button[data-tool]')];
  let tool: Tool = 'road';
  let stroke: RoadPoint[] | null = null;

  const cancel = () => {
    stroke = null;
    roadLayer.preview(null);
    fenceLayer.preview(null);
    storageLayer.preview(null);
  };
  const select = (next: Tool) => {
    tool = next;
    cancel();
    hint.textContent = HINTS[tool];
    for (const button of buttons) button.classList.toggle('active', button.dataset.tool === tool);
  };
  const toggle = (open: boolean) => {
    menu.hidden = !open;
    canvas.style.cursor = open ? 'crosshair' : '';
    select(tool);
  };
  for (const button of buttons) {
    button.onclick = () => {
      select(button.dataset.tool as Tool);
      // Le clavier reste au jeu.
      button.blur();
    };
  }
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.target instanceof HTMLInputElement) return;
    if (event.code === 'KeyB') toggle(menu.hidden === true);
    else if (event.code === 'Escape') toggle(false);
  });

  let quarter = 0;
  let hovered: RoadPoint | null = null;
  /** Montre où irait l\'entrepôt, et dit ce qui gêne. */
  const aim = (point: RoadPoint) => {
    const points = storagePoints(point, quarter);
    const problem = !inRange(player(), point)
      ? 'trop loin du personnage'
      : storageObstacle(points, options.trees(), rivers, roads(), fences(), storages()) ??
        (distanceToFootprint(footprint(points), player().x, player().z) < 0.5 ? 'tu es sur l’emplacement' : null);
    const missing = options.wood() < STORAGE_COST;
    storageLayer.preview(points, missing || problem !== null);
    hint.textContent = missing
      ? `Pas assez de bois : il en faut ${STORAGE_COST}, tu en as ${options.wood()}.`
      : problem
        ? `Impossible ici : ${problem}.`
        : HINTS.storage;
    return { points, problem: missing ? 'pas assez de bois' : problem };
  };
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyR' || menu.hidden || tool !== 'storage') return;
    quarter++;
    if (hovered) aim(hovered);
  });

  /** Point du sol sous la souris : on avance le long du rayon jusqu'à passer sous le terrain. */
  const groundAt = (event: PointerEvent): RoadPoint | null => {
    const { origin, direction } = scene.createPickingRay(event.offsetX, event.offsetY, Matrix.Identity(), camera);
    const below = (t: number) =>
      origin.y + direction.y * t <= terrain.heightAt(origin.x + direction.x * t, origin.z + direction.z * t);
    for (let t = 1; t < 150; t += 0.5) {
      if (!below(t)) continue;
      let [low, high] = [t - 0.5, t];
      for (let i = 0; i < 8; i++) {
        const middle = (low + high) / 2;
        if (below(middle)) high = middle;
        else low = middle;
      }
      return [origin.x + direction.x * high, origin.z + direction.z * high];
    }
    return null;
  };

  /** Le tracé tel qu'il serait construit à partir du trait en cours. */
  const pathOf = (drawn: RoadPoint[]) => {
    if (tool !== 'fence') return makeRoadPath(drawn, rivers);
    const to = snapToFence(fences(), drawn[drawn.length - 1]);
    return makeFencePath(drawn[0], to, rivers);
  };
  /** Le message expliquant ce qui gêne ce tracé, ou `null`. */
  const blocked = (path: RoadPoint[]) => {
    if (tool !== 'road' && tool !== 'fence') return null;
    if (blockingTrees(tool, path, options.trees()).length > 0) return OBSTACLE;
    if (tool === 'fence' && path.length > 0 && fenceCost(path) > options.wood()) {
      return `Pas assez de bois : il en faut ${fenceCost(path)}, tu en as ${options.wood()}.`;
    }
    return pathHitsStorage(path, storages(), tool === 'road' ? ROAD_CLEARANCE : 0.2) ? BUILDING : null;
  };
  const preview = (path: RoadPoint[]) => {
    const obstacle = blocked(path);
    const price = tool === 'fence' && path.length > 0 ? `Coût : ${fenceCost(path)} bois (tu en as ${options.wood()}).` : HINTS[tool];
    hint.textContent = obstacle ?? price;
    (tool === 'fence' ? fenceLayer : roadLayer).preview(path, obstacle !== null);
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (menu.hidden) return;
    if (event.button === 2) return cancel();
    let point = event.button === 0 ? groundAt(event) : null;
    if (!point) return;
    if (!inRange(player(), point)) {
      hint.textContent = 'Trop loin : rapproche ton personnage (cercle en pointillés).';
      return;
    }
    if (tool !== 'storage') hint.textContent = HINTS[tool];
    if (tool === 'storage') {
      const { points, problem } = aim(point);
      if (problem) return;
      storageLayer.preview(null);
      build('storage', points);
      return;
    }
    if (tool === 'erase') {
      const building = storages().find((s) => distanceToFootprint(footprint(s.points), point![0], point![1]) < 0.6);
      if (building) {
        if (building.stock) hint.textContent = 'Cet entrepôt contient du bois : il ne peut pas être démoli.';
        else erase(building.id);
        return;
      }
      // D'abord la clôture visée, puis la route : une clôture peut longer une route.
      // Tolérance large pour les clôtures : en cliquant sur une lisse, on vise le sol derrière elle.
      const all = constructions();
      const target =
        roadAt(fences(), point[0], point[1], 0.3) ?? roadAt(all.filter((c) => c.kind === 'road'), point[0], point[1], 0.6);
      if (target) erase(target.id);
      return;
    }
    if (tool === 'fence') point = snapToFence(fences(), point);
    stroke = [point];
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!menu.hidden && tool === 'storage') {
      hovered = groundAt(event);
      if (hovered) aim(hovered);
      return;
    }
    if (!stroke) return;
    const point = groundAt(event);
    const last = stroke[stroke.length - 1];
    // Hors de la zone, le tracé attend que la souris y revienne.
    if (!point || !inRange(player(), point) || Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.6) return;
    stroke.push(point);
    preview(pathOf(stroke));
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.button !== 0 || !stroke) return;
    const path = pathOf(stroke);
    const kind = tool;
    const obstacle = blocked(path);
    cancel();
    if (kind === 'erase') return;
    if (obstacle) return void (hint.textContent = obstacle);
    // Un bout raccordé peut tomber juste hors de portée.
    if (path.length > 0 && path.every((p) => inRange(player(), p))) build(kind, path);
    else hint.textContent = 'Rien construit : tracé trop court, dans l’eau ou hors de la zone.';
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    drawing: () => stroke !== null,
    open: () => !menu.hidden,
    update: () => range.show(menu.hidden ? null : player()),
  };
}
