// Les champs : billons de terre labourée qui épousent le sol, bordure de rondins,
// plants, épouvantail, et la récolte qui attend quand c'est mûr.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Crop, Stage } from '../game/farming';
import type { RoadPoint } from '../game/roads';
import { footprint, footprintPoint } from '../game/storage';
import type { Terrain } from '../game/terrain';
import { applyTriangles, flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface FieldView {
  points: RoadPoint[];
  crop?: Crop;
  stage: Stage;
}

export interface FieldLayer {
  show(fields: readonly FieldView[]): void;
  /** Aperçu avant de poser : en rouge si la place n'est pas libre. */
  preview(points: RoadPoint[] | null, blocked?: boolean): void;
}

/** Nombre de billons, et de plants par billon. */
const ROWS = 6;
const PLANTS = { wheat: 13, potato: 6 };
/** Hauteur de la terre entre les billons, et au sommet. */
const FURROW = 0.05;
const CREST = 0.19;

/** Tirage fixe entre -0,5 et 0,5 : rien ne bouge d'un stade à l'autre. */
const jitter = (i: number, j: number) => (Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) - 0.5;

export function createFieldLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): FieldLayer {
  const paint = (name: string, hex: string) => flatMaterial(scene, `field-${name}`, hex);
  const soil = paint('soil', '#ffffff');
  // Passe devant le sol là où les deux surfaces se touchent.
  soil.zOffset = -2;
  const wood = paint('log', '#8a5d36');
  const dark = paint('post', '#5e3d25');
  const sprout = paint('sprout', '#8cc94a');
  const green = paint('green', '#5c9a36');
  const straw = paint('gold', '#d2a234');
  const ears = [paint('ear', '#f2ce5c'), paint('earDark', '#dfae3e')];
  const leaves = [paint('leaf', '#3f7d38'), paint('leafLight', '#56983f')];
  const bloom = paint('bloom', '#f4f1e4');
  const heart = paint('heart', '#b98ad8');
  const tuber = paint('tuber', '#cfa264');
  const cloth = paint('cloth', '#9c4a33');
  const sack = paint('sack', '#c4a97a');
  const hat = paint('hat', '#b8923f');
  const free = paint('free', '#e9d9a8');
  free.alpha = 0.55;
  free.zOffset = -4;
  const taken = paint('taken', '#d8382c');
  taken.alpha = 0.55;
  taken.zOffset = -4;
  taken.emissiveColor = new Color3(0.4, 0, 0);
  const DIRT = ['#4f331f', '#6b4729', '#7d5632', '#8c633b'].map((h) => Color3.FromHexString(h));

  /** La terre : des billons en relief séparés par des sillons sombres. */
  const ground = (points: RoadPoint[], ghost?: StandardMaterial) => {
    const area = footprint(points, 'field');
    const positions: number[] = [];
    const colors: number[] = [];
    /** Sommet à `across` le long de la façade et `out` vers l'avant. */
    const vertex = (across: number, out: number, lift: number) => {
      const [px, pz] = footprintPoint(area, across, out);
      return [px, terrain.heightAt(px, pz) + lift, pz];
    };
    const cells = 8;
    const band = (area.hd * 2) / ROWS;
    for (let row = 0; row < ROWS; row++) {
      const start = -area.hd + row * band;
      // Profil en travers d'un billon : sillon, flanc, crête, flanc, sillon.
      const profile = [[0, FURROW], [0.18, FURROW], [0.38, CREST], [0.66, CREST], [0.86, FURROW], [1, FURROW]];
      for (let k = 0; k < profile.length - 1; k++) {
        const [[t0, h0], [t1, h1]] = [profile[k], profile[k + 1]];
        for (let column = 0; column < cells; column++) {
          const x0 = -area.hw + (column / cells) * area.hw * 2;
          const x1 = -area.hw + ((column + 1) / cells) * area.hw * 2;
          const [a, b] = [vertex(x0, start + t0 * band, h0), vertex(x1, start + t0 * band, h0)];
          const [c, d] = [vertex(x1, start + t1 * band, h1), vertex(x0, start + t1 * band, h1)];
          positions.push(...a, ...b, ...c, ...a, ...c, ...d);
          const flat = h0 === h1 ? (h0 === CREST ? 3 : 0) : 1;
          const shade = DIRT[flat === 3 && jitter(row, column) < 0 ? 2 : flat];
          for (let i = 0; i < 6; i++) colors.push(shade.r, shade.g, shade.b, 1);
        }
      }
    }
    const mesh = new Mesh('soil', scene);
    applyTriangles(mesh, positions, undefined, colors);
    mesh.material = ghost ?? soil;
    mesh.useVertexColors = !ghost;
    mesh.isPickable = false;
    mesh.receiveShadows = !ghost;
    return mesh;
  };

  const build = ({ points, crop, stage }: FieldView): Mesh[] => {
    const area = footprint(points, 'field');
    const { hw, hd } = area;
    const turn = Math.atan2(area.fx, area.fz);
    const parts = createParts(scene);
    const { box, cylinder, ball } = parts;
    /** Pose une pièce à `lift` au-dessus du sol, tournée comme le champ. */
    const add = (mesh: Mesh, material: StandardMaterial, across: number, lift: number, out: number) => {
      const [px, pz] = footprintPoint(area, across, out);
      parts.add(mesh, material, px, terrain.heightAt(px, pz) + lift, pz);
      mesh.rotation.y = turn;
      return mesh;
    };

    // Bordure de rondins, ouverte au milieu de la façade, et piquets.
    const edge = 0.14;
    const run = (from: [number, number], to: [number, number], pieces: number) => {
      const along = from[1] === to[1];
      for (let i = 0; i < pieces; i++) {
        const t = (i + 0.5) / pieces;
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]) / pieces - 0.04;
        const log = add(cylinder(length, 0.15, 0.15, 6), wood, from[0] + (to[0] - from[0]) * t, 0.11, from[1] + (to[1] - from[1]) * t);
        if (along) log.rotation.z = Math.PI / 2;
        else log.rotation.x = Math.PI / 2;
      }
    };
    run([-hw - edge, -hd - edge], [hw + edge, -hd - edge], 4);
    for (const sx of [-hw - edge, hw + edge]) run([sx, -hd - edge], [sx, hd + edge], 4);
    run([-hw - edge, hd + edge], [-0.55, hd + edge], 2);
    run([0.55, hd + edge], [hw + edge, hd + edge], 2);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      add(cylinder(0.6, 0.13, 0.17, 6), dark, sx * (hw + edge), 0.27, sz * (hd + edge));
    }
    for (const sx of [-0.55, 0.55]) add(cylinder(0.45, 0.11, 0.14, 6), dark, sx, 0.2, hd + edge);

    if (!crop) return [ground(points), ...parts.merge(shadows)];

    const count = PLANTS[crop];
    const band = (hd * 2) / ROWS;
    for (let row = 0; row < ROWS; row++) {
      const pz = -hd + (row + 0.52) * band;
      for (let i = 0; i < count; i++) {
        const px = -hw + ((i + 0.5) / count) * hw * 2 + jitter(row, i) * 0.1;
        const tone = jitter(i, row) < 0 ? 0 : 1;
        if (stage === 0) {
          add(ball(0.04), crop === 'wheat' ? ears[tone] : tuber, px, CREST + 0.02, pz);
        } else if (crop === 'wheat') {
          const height = [0, 0.15, 0.4, 0.58][stage] + jitter(i, row) * 0.1;
          const material = stage === 1 ? sprout : stage === 2 ? green : straw;
          // Une touffe de trois tiges qui s'écartent, chacune avec son épi.
          for (const [dx, dz, lean] of [[-0.06, -0.03, 0.2], [0.06, -0.02, -0.2], [0, 0.06, 0.03]]) {
            add(box(0.028, height, 0.028), material, px + dx, CREST + height / 2, pz + dz).rotation.z = lean;
            if (stage < 3) continue;
            const ear = add(box(0.065, 0.17, 0.065), ears[tone], px + dx - lean * height * 0.5, CREST + height + 0.06, pz + dz);
            ear.rotation.z = lean * 1.6;
            ear.rotation.y = turn + 0.78;
          }
        } else {
          const size = [0, 0.08, 0.15, 0.19][stage];
          const material = stage === 1 ? sprout : leaves[tone];
          // Un buisson de fanes : un cœur et des feuilles autour.
          add(ball(size), material, px, CREST + size * 0.6, pz).scaling.y = 0.8;
          if (stage > 1) {
            for (let k = 0; k < 3; k++) {
              const angle = k * 2.1 + jitter(row, i) * 3;
              const [dx, dz] = [Math.cos(angle) * size, Math.sin(angle) * size];
              add(ball(size * 0.6), leaves[(tone + k) % 2], px + dx, CREST + size * 0.35, pz + dz).scaling.y = 0.55;
            }
          }
          if (stage === 3) {
            for (const [dx, dz] of [[0.03, 0.05], [-0.09, -0.02]]) {
              add(ball(0.045), bloom, px + dx, CREST + size * 1.45, pz + dz);
              add(ball(0.022), heart, px + dx, CREST + size * 1.45 + 0.04, pz + dz);
            }
            add(ball(0.085), tuber, px + 0.19, CREST, pz + 0.1).scaling.y = 0.7;
          }
        }
      }
    }

    // Un épouvantail veille au fond du champ.
    const [sx, sz] = [-hw + 0.55, -hd + 0.35];
    add(box(0.09, 1.35, 0.09), dark, sx, 0.67, sz);
    add(box(0.9, 0.07, 0.07), dark, sx, 1.02, sz);
    add(box(0.42, 0.45, 0.22), cloth, sx, 0.95, sz);
    for (const side of [-0.34, 0.34]) add(box(0.26, 0.15, 0.15), cloth, sx + side, 1.02, sz);
    for (const side of [-0.5, 0.5]) add(box(0.09, 0.13, 0.09), hat, sx + side, 0.99, sz);
    add(ball(0.17), sack, sx, 1.34, sz);
    add(cylinder(0.05, 0.5, 0.5, 9), hat, sx, 1.47, sz);
    add(cylinder(0.24, 0.08, 0.27, 9), hat, sx, 1.6, sz);

    if (stage === 3) {
      // La récolte attend à l'entrée : gerbes liées ou panier plein.
      const [bx, bz] = [hw - 0.45, hd + 0.42];
      if (crop === 'wheat') {
        for (const [dx, dz] of [[0, 0], [-0.45, 0.08]]) {
          add(cylinder(0.55, 0.36, 0.16, 7), straw, bx + dx, 0.28, bz + dz);
          add(cylinder(0.08, 0.22, 0.22, 7), cloth, bx + dx, 0.24, bz + dz);
          add(ball(0.17), ears[1], bx + dx, 0.58, bz + dz).scaling.y = 0.55;
        }
      } else {
        add(cylinder(0.28, 0.5, 0.38, 9), wood, bx, 0.14, bz);
        for (let k = 0; k < 7; k++) {
          const angle = k * 0.9;
          const radius = k === 0 ? 0 : 0.14;
          add(ball(0.09), tuber, bx + Math.cos(angle) * radius, 0.3 + (k === 0 ? 0.08 : 0), bz + Math.sin(angle) * radius);
        }
      }
    }
    return [ground(points), ...parts.merge(shadows)];
  };

  /** Les champs déjà dessinés : on ne refait que ceux qui ont changé. */
  const built = new Map<string, Mesh[]>();
  let ghost: Mesh | undefined;
  const keyOf = (field: FieldView) => {
    const heights = [-1, 1].flatMap((i) =>
      [-1, 1].map((j) => {
        const area = footprint(field.points, 'field');
        return terrain.heightAt(...footprintPoint(area, i * area.hw, j * area.hd)).toFixed(2);
      }),
    );
    return `${field.points.join()}:${field.crop}:${field.stage}:${heights.join()}`;
  };

  return {
    show(fields) {
      const wanted = new Map(fields.map((field) => [keyOf(field), field]));
      for (const [key, meshes] of built) {
        if (wanted.has(key)) continue;
        for (const mesh of meshes) {
          shadows.removeShadowCaster(mesh);
          mesh.dispose();
        }
        built.delete(key);
      }
      for (const [key, field] of wanted) if (!built.has(key)) built.set(key, build(field));
    },
    preview(points, blocked) {
      ghost?.dispose();
      ghost = points ? ground(points, blocked ? taken : free) : undefined;
    },
  };
}
