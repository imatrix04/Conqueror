// Mode construction : le menu ouvert avec B, et le tracé à la souris autour du personnage.
import '@babylonjs/core/Culling/ray';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { blockingTrees, inRange, makeFencePath, snapToFence, type Construction, type Kind } from './game/constructions';
import { makeRoadPath, roadAt, type RoadPoint } from './game/roads';
import { snapToRoad } from './game/snap';
import { fenceCost, HOUSE_COST, LAMP_COST, MILL_COST, PASTURE_COST, QUARRY_COST, SAWMILL_COST, STORAGE_COST } from './game/economy';
import { lampObstacle, lampPoints } from './game/lamps';
import { isPlant, plantObstacle, plantPoints, PLANT_COST, type PlantKind } from './game/plants';
import { isRelief, reliefObstacle, reliefPoints, RELIEF_RADIUS } from './game/relief';
import type { River } from './game/rivers';
import { totalOf } from './game/stock';
import { pathHitsStorage, ROAD_CLEARANCE, storageObstacle, storagePoints, footprint, distanceToFootprint, corners, isPlot } from './game/storage';
import type { Tree } from './game/trees';
import type { Terrain } from './game/terrain';
import type { FenceLayer } from './render/fences';
import type { RangeCircle } from './render/range';
import type { RoadLayer } from './render/roads';
import type { TownHallLayer } from './render/townhall';
import { movedPoints, moveProblem } from './game/move';
import { alliedHalls, isAlly, TERRITORY_RADIUS, territoryProblem, townHallOf, type Builder } from './game/territory';
import type { StorageLayer } from './render/storage';
import type { FieldLayer } from './render/fields';
import type { HouseLayer } from './render/house';
import type { LampLayer } from './render/lamps';
import type { PlantLayer } from './render/plants';
import type { MillLayer } from './render/mill';
import type { PastureLayer } from './render/pasture';
import type { SawmillLayer } from './render/sawmill';
import type { QuarryLayer } from './render/quarry';
import { SAWMILL_RADIUS } from './game/sawmill';
import { QUARRY_RADIUS } from './game/quarry';

type Tool = Kind | 'erase' | 'move';

interface BuildOptions {
  scene: Scene;
  camera: Camera;
  canvas: HTMLCanvasElement;
  terrain: Terrain;
  rivers: readonly River[];
  roadLayer: RoadLayer;
  fenceLayer: FenceLayer;
  storageLayer: StorageLayer;
  townHallLayer: TownHallLayer;
  fieldLayer: FieldLayer;
  houseLayer: HouseLayer;
  lampLayer: LampLayer;
  plantLayer: PlantLayer;
  millLayer: MillLayer;
  pastureLayer: PastureLayer;
  sawmillLayer: SawmillLayer;
  quarryLayer: QuarryLayer;
  /** Les zones des carrières déjà posées, et celle de la carrière qu'on place. */
  quarryRings: RangeCircle[];
  quarryPreview: RangeCircle;
  /** Les forêts des scieries déjà posées, et celle de la scierie qu'on place. */
  forestRings: RangeCircle[];
  forestPreview: RangeCircle;
  /** Zone remuée par la prochaine pelletée. */
  reliefPreview: RangeCircle;
  range: RangeCircle;
  /** Les terrains où l\'on construit : le sien, et celui du partenaire. */
  territory: RangeCircle;
  allyTerritory: RangeCircle;
  builder(): Builder;
  player(): { x: number; z: number };
  constructions(): readonly Construction[];
  /** Bois disponible : porté et entreposé. */
  wood(): number;
  /** Les arbres et les souches : on ne construit pas dessus. */
  trees(): readonly Tree[];
  build(kind: Kind, points: RoadPoint[]): void;
  erase(id: number): void;
  move(id: number, points: RoadPoint[]): void;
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
  storage: `Clique pour poser l’entrepôt (${STORAGE_COST} bois). R pour le tourner. Il s’aligne sur les routes (Maj : poser librement).`,
  townhall: 'Clique pour poser ton hôtel de ville : il délimite le terrain de ton village. R pour le tourner. Il s’aligne sur les routes (Maj : poser librement).',
  house: `Clique pour bâtir une maison (${HOUSE_COST} bois, 2 adultes). R pour la tourner. Elle s’aligne sur les routes (Maj : poser librement).`,
  sawmill: `Clique pour bâtir une scierie (${SAWMILL_COST} bois) : elle délimite une forêt de ${SAWMILL_RADIUS} m de rayon où tes bûcherons (un par scierie) abattent les arbres, replantés en moins d’une minute. Dans ton village uniquement. R pour la tourner (Maj : poser librement).`,
  quarry: `Clique pour bâtir une carrière (${QUARRY_COST} bois) : elle délimite une zone de ${QUARRY_RADIUS} m de rayon où tes mineurs (un par carrière) tirent la pierre des rochers. Dans ton village uniquement. R pour la tourner (Maj : poser librement).`,
  pasture: `Clique pour tracer un pré (${PASTURE_COST} bois) : les moutons des environs viennent s’y mettre à l’abri des loups, et leur laine se tond d’un clic. R pour le tourner (Maj : poser librement).`,
  mill: `Clique pour bâtir un moulin (${MILL_COST} bois). Un meunier y moud 2 blé en 1 farine. R pour le tourner. Il s’aligne sur les routes (Maj : poser librement).`,
  lamp: `Clique pour planter un lampadaire en bois (${LAMP_COST} bois). Il éclaire les allées la nuit : pose-les le long des routes.`,
  raise: 'Clique pour monter le sol (colline, talus). Clique plusieurs fois au même endroit pour monter plus haut. Dans ton village uniquement.',
  lower: 'Clique pour creuser le sol (fossé, cuvette). Clique plusieurs fois au même endroit pour creuser plus bas. Dans ton village uniquement.',
  level: 'Clique pour aplanir le sol à la hauteur du point visé. Dans ton village uniquement.',
  field: 'Clique pour labourer un champ (R pour le tourner, Maj pour ignorer les routes). Puis ferme ce menu et clique dessus pour semer.',
  hydrangea: `Clique pour planter un hortensia (${PLANT_COST} bois) : de grosses boules de fleurs bleues et roses.`,
  fern: `Clique pour planter une fougère (${PLANT_COST} bois) : un feuillage vert qui retombe en arc.`,
  lavender: `Clique pour planter de la lavande (${PLANT_COST} bois) : des épis violets, en touffe.`,
  sunflower: `Clique pour planter un tournesol (${PLANT_COST} bois) : une grande fleur jaune.`,
  rose: `Clique pour planter un rosier (${PLANT_COST} bois) : un buisson parsemé de roses rouges.`,
  erase: 'Clique sur une route, une clôture, un lampadaire, une plante, un coup de pelle (le plus récent sous le clic), un champ en friche ou un entrepôt vide pour le supprimer.',
  move: 'Clique sur un bâtiment, un champ ou une clôture pour le prendre.',
};

export function createBuildMode(options: BuildOptions): BuildMode {
  const { scene, camera, canvas, terrain, rivers, roadLayer, fenceLayer, storageLayer, range } = options;
  const { houseLayer, lampLayer, plantLayer, millLayer, pastureLayer, sawmillLayer, quarryLayer, quarryRings, quarryPreview, forestRings, forestPreview } = options;
  const { townHallLayer, fieldLayer, territory, allyTerritory, builder, reliefPreview } = options;
  const digging = () => tool === 'raise' || tool === 'lower' || tool === 'level';
  const hall = () => townHallOf(constructions(), builder().me);
  const halls = () => alliedHalls(constructions(), builder());
  /** Ce qu'on a le droit d'effacer : le sien et celui du partenaire. */
  const ours = () => constructions().filter((c) => isAlly(builder(), c.owner));
  const buildings = () => constructions().filter(isPlot);
  const { player, constructions, build, erase } = options;
  const fences = () => constructions().filter((c) => c.kind === 'fence');
  const roads = () => constructions().filter((c) => c.kind === 'road');
  const menu = document.querySelector<HTMLElement>('#build')!;
  const hint = document.querySelector<HTMLElement>('#build-hint')!;
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button[data-tool]')];
  const woodLabel = document.querySelector<HTMLElement>('#build-wood')!;
  const prices: Partial<Record<Tool, number>> = { fence: 1, storage: STORAGE_COST, house: HOUSE_COST, lamp: LAMP_COST, hydrangea: PLANT_COST, fern: PLANT_COST, lavender: PLANT_COST, sunflower: PLANT_COST, rose: PLANT_COST, mill: MILL_COST, pasture: PASTURE_COST, sawmill: SAWMILL_COST, quarry: QUARRY_COST };
  let tool: Tool = 'road';
  let stroke: RoadPoint[] | null = null;
  /** La construction en cours de déplacement, et ses rotations. */
  let moving: Construction | null = null;
  let turns = 0;

  const cancel = () => {
    stroke = null;
    moving = null;
    roadLayer.preview(null);
    fenceLayer.preview(null);
    storageLayer.preview(null);
    townHallLayer.preview(null);
    fieldLayer.preview(null);
    houseLayer.preview(null);
    lampLayer.preview(null);
    plantLayer.preview(null);
    millLayer.preview(null);
    pastureLayer.preview(null);
    sawmillLayer.preview(null);
    quarryLayer.preview(null);
    quarryPreview.show(null);
    forestPreview.show(null);
    reliefPreview.show(null);
  };
  const tabs = [...menu.querySelectorAll<HTMLButtonElement>('button[data-tab]')];
  const panels = [...menu.querySelectorAll<HTMLElement>('[data-panel]')];
  const showTab = (name: string) => {
    for (const tab of tabs) {
      tab.classList.toggle('active', tab.dataset.tab === name);
      tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
    }
    for (const panel of panels) panel.hidden = panel.dataset.panel !== name;
  };
  for (const tab of tabs) {
    tab.onclick = () => {
      showTab(tab.dataset.tab!);
      tab.blur();
    };
  }
  const select = (next: Tool) => {
    tool = next;
    cancel();
    hint.textContent = HINTS[tool];
    for (const button of buttons) button.classList.toggle('active', button.dataset.tool === tool);
    // L'onglet de l'outil choisi s'ouvre.
    const own = buttons.find((button) => button.dataset.tool === tool)?.closest<HTMLElement>('[data-panel]')?.dataset.panel;
    if (own) showTab(own);
  };
  const toggle = (open: boolean) => {
    menu.hidden = !open;
    canvas.style.cursor = open ? 'crosshair' : '';
    // Sans hôtel de ville, c'est la seule chose à construire.
    select(open && halls().length === 0 ? 'townhall' : tool);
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
  /** Vrai si l'outil choisi pose un rectangle : bâtiment ou champ. */
  const placing = () => tool === 'storage' || tool === 'townhall' || tool === 'field' || tool === 'house' || tool === 'mill' || tool === 'pasture' || tool === 'sawmill' || tool === 'quarry';
  const layerOf = (kind: Kind) =>
    kind === 'fence' ? fenceLayer : kind === 'house' ? houseLayer : kind === 'mill' ? millLayer : kind === 'pasture' ? pastureLayer : kind === 'sawmill' ? sawmillLayer : kind === 'quarry' ? quarryLayer : kind === 'townhall' ? townHallLayer : kind === 'field' ? fieldLayer : storageLayer;
  let hovered: RoadPoint | null = null;
  /** Montre où irait le bâtiment choisi, et dit ce qui gêne. */
  const aim = (point: RoadPoint, free = false) => {
    const kind = tool === 'townhall' || tool === 'field' || tool === 'house' || tool === 'mill' || tool === 'pasture' || tool === 'sawmill' || tool === 'quarry' ? tool : 'storage';
    // Près d'une route, le bâtiment s'aligne dessus, façade vers elle (Maj pour l'éviter).
    const points = (free ? null : snapToRoad(point, kind, roads(), quarter)) ?? storagePoints(point, quarter);
    const area = footprint(points, kind);
    const cost = kind === 'storage' ? STORAGE_COST : kind === 'house' ? HOUSE_COST : kind === 'mill' ? MILL_COST : kind === 'pasture' ? PASTURE_COST : kind === 'sawmill' ? SAWMILL_COST : kind === 'quarry' ? QUARRY_COST : 0;
    const missing = options.wood() < cost;
    const problem = territoryProblem(kind, corners(area), constructions(), builder()) ??
      (!inRange(player(), points[0])
        ? 'trop loin du personnage'
        : storageObstacle(points, options.trees(), rivers, roads(), fences(), buildings(), kind) ??
          (kind !== 'field' && kind !== 'pasture' && distanceToFootprint(area, player().x, player().z) < 0.5 ? 'tu es sur l’emplacement' : null));
    layerOf(kind).preview(points, missing || problem !== null);
    // La forêt que la scierie délimiterait.
    forestPreview.show(kind === 'sawmill' ? { x: points[0][0], z: points[0][1] } : null);
    quarryPreview.show(kind === 'quarry' ? { x: points[0][0], z: points[0][1] } : null);
    hint.textContent = problem
      ? `Impossible ici : ${problem}.`
      : missing
        ? `Pas assez de bois : il en faut ${cost}, tu en as ${options.wood()}.`
        : HINTS[kind];
    return { kind, points, problem: problem ?? (missing ? 'pas assez de bois' : null) } as const;
  };
  /** Montre où irait la plante, et dit ce qui gêne. */
  const aimPlant = (kind: PlantKind, point: RoadPoint) => {
    const points = plantPoints(point);
    const missing = options.wood() < PLANT_COST;
    const problem =
      territoryProblem(kind, [points[0]], constructions(), builder()) ??
      (!inRange(player(), points[0]) ? 'trop loin du personnage' : plantObstacle(points[0], options.trees(), rivers, constructions()));
    plantLayer.preview(kind, points[0], missing || problem !== null);
    hint.textContent = problem
      ? `Impossible ici : ${problem}.`
      : missing
        ? `Pas assez de bois : il en faut ${PLANT_COST}, tu en as ${options.wood()}.`
        : `${HINTS[kind]}`;
    return { points, problem: problem ?? (missing ? 'pas assez de bois' : null) } as const;
  };
  /** Montre où irait le lampadaire, et dit ce qui gêne. */
  const aimLamp = (point: RoadPoint) => {
    const points = lampPoints(point);
    const missing = options.wood() < LAMP_COST;
    const problem =
      territoryProblem('lamp', [points[0]], constructions(), builder()) ??
      (!inRange(player(), points[0]) ? 'trop loin du personnage' : lampObstacle(points[0], options.trees(), rivers, constructions()));
    lampLayer.preview(points[0], missing || problem !== null);
    hint.textContent = problem
      ? `Impossible ici : ${problem}.`
      : missing
        ? `Pas assez de bois : il en faut ${LAMP_COST}, tu en as ${options.wood()}.`
        : HINTS.lamp;
    return { points, problem: problem ?? (missing ? 'pas assez de bois' : null) } as const;
  };
  /** Montre la zone que la pelle remuerait, et dit ce qui gêne. */
  const aimDig = (point: RoadPoint) => {
    const points = reliefPoints(point);
    const problem =
      territoryProblem(tool as Kind, [points[0]], constructions(), builder()) ??
      (!inRange(player(), points[0]) ? 'trop loin du personnage' : reliefObstacle(points[0], rivers));
    reliefPreview.show({ x: points[0][0], z: points[0][1] });
    hint.textContent = problem ? `Impossible ici : ${problem}.` : HINTS[tool];
    return { points, problem } as const;
  };
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyR' || menu.hidden || !placing()) return;
    quarter++;
    if (hovered) aim(hovered);
  });

  /** Montre où irait la construction tenue, et dit ce qui gêne. */
  const aimMove = (target: Construction, point: RoadPoint, free = false) => {
    const snapped = !free && isPlot(target) ? snapToRoad(point, target.kind, roads(), turns) : null;
    const points = snapped ?? movedPoints(target, point, turns);
    const problem = moveProblem(target, points, {
      constructions: constructions(),
      builder: builder(),
      trees: options.trees(),
      rivers,
      player: player(),
    });
    layerOf(target.kind).preview(points, problem !== null);
    hint.textContent = problem ? `Impossible ici : ${problem}.` : 'Clique pour poser. R pour tourner, Maj pour ignorer les routes, clic droit pour annuler.';
    return { points, problem };
  };
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyR' || menu.hidden || !moving) return;
    turns++;
    if (hovered) aimMove(moving, hovered);
  });

  /** La construction à soi sous le point cliqué, pour la déplacer. */
  const movableAt = ([x, z]: RoadPoint): Construction | undefined => {
    const own = ours();
    // Un champ se traverse : à côté d'un bâtiment, c'est le bâtiment qu'on prend.
    const under = (c: Construction) => isPlot(c) && distanceToFootprint(footprint(c.points, c.kind), x, z) < 0.6;
    const building = own.find((c) => c.kind !== 'field' && c.kind !== 'pasture' && under(c)) ?? own.find(under);
    const fence = roadAt(own.filter((c) => c.kind === 'fence'), x, z, 0.3);
    return building ?? own.find((c) => c.id === fence?.id);
  };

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

    const outside = territoryProblem(tool, path, constructions(), builder());
    if (outside) return `Impossible : ${outside}.`;
    if (blockingTrees(tool, path, options.trees()).length > 0) return OBSTACLE;
    if (tool === 'fence' && path.length > 0 && fenceCost(path) > options.wood()) {
      return `Pas assez de bois : il en faut ${fenceCost(path)}, tu en as ${options.wood()}.`;
    }
    return pathHitsStorage(path, buildings(), tool === 'road' ? ROAD_CLEARANCE : 0.2) ? BUILDING : null;
  };
  const preview = (path: RoadPoint[]) => {
    const obstacle = blocked(path);
    const price = tool === 'fence' && path.length > 0 ? `Coût : ${fenceCost(path)} bois (tu en as ${options.wood()}).` : HINTS[tool];
    hint.textContent = obstacle ?? price;
    (tool === 'fence' ? fenceLayer : roadLayer).preview(path, obstacle !== null);
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (menu.hidden) return;
    if (event.button === 2) return select(tool);
    let point = event.button === 0 ? groundAt(event) : null;
    if (!point) return;
    if (tool === 'move' && moving) {
      const { points, problem } = aimMove(moving, point, event.shiftKey);
      if (problem) return;
      const { id } = moving;
      select('move');
      options.move(id, points);
      return;
    }
    if (!inRange(player(), point)) {
      hint.textContent = 'Trop loin : rapproche ton personnage (cercle en pointillés).';
      return;
    }
    if (isPlant(tool)) {
      const { points, problem } = aimPlant(tool, point);
      if (problem) return;
      cancel();
      build(tool, points);
      return;
    }
    if (tool === 'lamp') {
      const { points, problem } = aimLamp(point);
      if (problem) return;
      cancel();
      build('lamp', points);
      return;
    }
    if (digging()) {
      const { points, problem } = aimDig(point);
      if (!problem) build(tool as Kind, points);
      return;
    }
    if (placing()) {
      const { kind, points, problem } = aim(point, event.shiftKey);
      if (problem) return;
      cancel();
      build(kind, points);
      return;
    }
    hint.textContent = HINTS[tool];
    if (tool === 'move') {
      moving = movableAt(point) ?? null;
      turns = 0;
      hovered = point;
      if (moving) aimMove(moving, point);
      else if (roadAt(constructions(), point[0], point[1], 0.6)) {
        hint.textContent = 'Impossible : seuls tes bâtiments et tes clôtures se déplacent.';
      }
      return;
    }
    if (tool === 'erase') {
      const clicked = point;
      const own = ours();
      const townHall = hall();
      if (townHall && distanceToFootprint(footprint(townHall.points, 'townhall'), clicked[0], clicked[1]) < 0.6) {
        const [hx, hz] = townHall.points[0];
        const inside = constructions().some(
          (c) => c.kind !== 'townhall' && !isRelief(c.kind) && c.points.some(([x, z]) => Math.hypot(x - hx, z - hz) <= TERRITORY_RADIUS),
        );
        if (inside) hint.textContent = 'Cet hôtel de ville est utile : efface d’abord ce qui est sur son terrain.';
        else erase(townHall.id);
        return;
      }
      const building = own.find(
        (c) => (c.kind === 'storage' || c.kind === 'house' || c.kind === 'mill' || c.kind === 'sawmill' || c.kind === 'quarry') && distanceToFootprint(footprint(c.points, c.kind), clicked[0], clicked[1]) < 0.6,
      );
      if (building) {
        if (totalOf(building.stock ?? {}) > 0) hint.textContent = 'Cet entrepôt n’est pas vide : il ne peut pas être démoli.';
        else erase(building.id);
        return;
      }
      // Le coup de pelle le plus récent dont la zone contient le clic.
      const dug = own
        .filter((c) => isRelief(c.kind) && Math.hypot(c.points[0][0] - clicked[0], c.points[0][1] - clicked[1]) <= RELIEF_RADIUS / 2)
        .sort((a, b) => b.id - a.id)[0];
      if (dug && !(roadAt(own.filter((c) => c.kind === 'road' || c.kind === 'fence'), clicked[0], clicked[1], 0.3))) {
        erase(dug.id);
        return;
      }
      const lamp = own.find((c) => (c.kind === 'lamp' || isPlant(c.kind)) && Math.hypot(c.points[0][0] - clicked[0], c.points[0][1] - clicked[1]) < 0.7);
      if (lamp) {
        erase(lamp.id);
        return;
      }
      const field = own.find(
        (c) => (c.kind === 'field' || c.kind === 'pasture') && distanceToFootprint(footprint(c.points, c.kind), clicked[0], clicked[1]) < 0.3,
      );
      if (field) {
        if (field.crop) hint.textContent = 'Impossible : ce champ est semé, récolte-le d’abord.';
        else erase(field.id);
        return;
      }
      // D'abord la clôture visée, puis la route : une clôture peut longer une route.
      // Tolérance large pour les clôtures : en cliquant sur une lisse, on vise le sol derrière elle.
      const target =
        roadAt(own.filter((c) => c.kind === 'fence'), clicked[0], clicked[1], 0.3) ??
        roadAt(own.filter((c) => c.kind === 'road'), clicked[0], clicked[1], 0.6);
      if (target) erase(target.id);
      else if (roadAt(constructions(), clicked[0], clicked[1], 0.6)) {
        hint.textContent = 'Impossible : cette construction n’est pas à toi.';
      }
      return;
    }
    if (tool === 'fence') point = snapToFence(fences(), point);
    stroke = [point];
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!menu.hidden && tool === 'move') {
      hovered = groundAt(event);
      if (moving && hovered) aimMove(moving, hovered, event.shiftKey);
      return;
    }
    if (!menu.hidden && digging()) {
      hovered = groundAt(event);
      if (hovered) aimDig(hovered);
      return;
    }
    if (!menu.hidden && isPlant(tool)) {
      hovered = groundAt(event);
      if (hovered) aimPlant(tool, hovered);
      return;
    }
    if (!menu.hidden && tool === 'lamp') {
      hovered = groundAt(event);
      if (hovered) aimLamp(hovered);
      return;
    }
    if (!menu.hidden && placing()) {
      hovered = groundAt(event);
      if (hovered) aim(hovered, event.shiftKey);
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
    if (kind === 'erase' || kind === 'move') return;
    if (obstacle) return void (hint.textContent = obstacle);
    // Un bout raccordé peut tomber juste hors de portée.
    if (path.length > 0 && path.every((p) => inRange(player(), p))) build(kind, path);
    else hint.textContent = 'Rien construit : tracé trop court, dans l’eau ou hors de la zone.';
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    drawing: () => stroke !== null,
    open: () => !menu.hidden,
    update: () => {
      range.show(menu.hidden ? null : player());
      const centers = menu.hidden ? [] : halls().map((h) => ({ x: h.points[0][0], z: h.points[0][1] }));
      const forests = menu.hidden ? [] : constructions().filter((c) => c.kind === 'sawmill' && isAlly(builder(), c.owner));
      const pits = menu.hidden ? [] : constructions().filter((c) => c.kind === 'quarry' && isAlly(builder(), c.owner));
      quarryRings.forEach((ring, i) => ring.show(pits[i] ? { x: pits[i].points[0][0], z: pits[i].points[0][1] } : null));
      forestRings.forEach((ring, i) => ring.show(forests[i] ? { x: forests[i].points[0][0], z: forests[i].points[0][1] } : null));
      territory.show(centers[0] ?? null);
      allyTerritory.show(centers[1] ?? null);
      if (menu.hidden) return;
      const wood = options.wood();
      woodLabel.textContent = `${wood} bois disponible`;
      for (const button of buttons) {
        const name = button.dataset.tool as Tool;
        // Grisé : trop cher, ou pas encore permis.
        const locked = name === 'townhall' ? hall() !== undefined : name !== 'erase' && name !== 'move' && halls().length === 0;
        button.classList.toggle('poor', locked || wood < (prices[name] ?? 0));
      }
      hint.classList.toggle('warn', /^(Impossible|Pas assez|Trop loin|Cet entrepôt|Cet hôtel|Rien)/.test(hint.textContent ?? ''));
    },
  };
}
