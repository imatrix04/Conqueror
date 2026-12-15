// Moutons et loups : des modèles à facettes, articulés, qui marchent, broutent, courent et mordent.
// Les états reçus (8 par seconde) sont rattrapés en douceur pour que tout reste fluide.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { SHEEP_HP, WOLF_HP, type AnimalKind, type AnimalState, type Mood } from '../game/animals';
import type { Terrain } from '../game/terrain';
import { flatMaterial } from './lowpoly';
import { createParts } from './parts';

export interface AnimalView {
  id: number;
  kind: AnimalKind;
  x: number;
  z: number;
  hp: number;
  wool: number;
}

export interface AnimalLayer {
  /** Les derniers états connus : les animaux absents disparaissent. */
  show(states: readonly AnimalState[]): void;
  update(dt: number): void;
  /** Les animaux là où on les voit. */
  list(): AnimalView[];
  /** Après le rendu de la caméra : les barres de vie suivent les têtes. */
  placeBars(): void;
}

/** Pose d'un modèle : de quoi animer ses articulations. */
interface Rig {
  root: TransformNode;
  /** `speed` en m/s, `time` : horloge propre à l'animal. */
  pose(mood: Mood, speed: number, time: number, wool: number, hurt: number): void;
}

interface Shown {
  state: AnimalState;
  rig: Rig;
  x: number;
  z: number;
  heading: number;
  clock: number;
  /** Secondes depuis la dernière blessure (pour le flash et la barre de vie). */
  hurt: number;
  /** Points de vie à la dernière image, pour repérer une blessure. */
  lastHp: number;
  bar: HTMLDivElement | null;
}

const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function createAnimalLayer(scene: Scene, terrain: Terrain, shadows: ShadowGenerator): AnimalLayer {
  const paint = (name: string, hex: string, glow = 0.14) => {
    const material = flatMaterial(scene, `animal-${name}`, hex);
    // Un peu de lumière propre : sans elle, le dessous du ventre est presque noir.
    material.emissiveColor = material.diffuseColor.scale(glow);
    return material;
  };
  const wool = paint('wool', '#f1ecde');
  const woolShade = paint('woolShade', '#ddd6c2');
  const skin = paint('skin', '#d9b6a2');
  const face = paint('face', '#3b3532');
  const hoof = paint('hoof', '#252021');
  const eye = paint('eye', '#f3e9a8', 0.8);
  const pinkNose = paint('pinkNose', '#c98f8f');
  const pupil = paint('pupil', '#1b1718');
  const skinLight = paint('skinLight', '#ecd0c0');
  const muzzle = paint('muzzle', '#6a5c54');
  const fur = paint('fur', '#6d6965');
  const furDark = paint('furDark', '#4b4845');
  const belly = paint('belly', '#b4aca0');
  const fangs = paint('fangs', '#f4f1e4', 0.5);
  const nose = paint('nose', '#1e1b1b');
  const fire = paint('fire', '#f0b43a', 1);
  const tongue = paint('tongue', '#c4524a');

  const joint = (parent: TransformNode, x: number, y: number, z: number) => {
    const node = new TransformNode('joint', scene);
    node.parent = parent;
    node.position.set(x, y, z);
    return node;
  };

  /** Un mouton : toison en nuage, tête sombre au museau clair, oreilles mobiles, pattes fines. */
  const makeSheep = (): Rig => {
    const root = new TransformNode('sheep', scene);
    const body = joint(root, 0, 0, 0);

    // Toison de base : le gros du corps, qui rétrécit quand on tond.
    const fleece = joint(body, 0, 0.6, 0);
    const base = createParts(scene);
    base.add(base.ball(0.4), wool, 0, 0.02, 0).scaling.set(0.95, 0.9, 1.5);
    // Le dessous reste plus sombre, comme un ventre à l'ombre.
    base.add(base.ball(0.34), woolShade, 0, -0.1, 0).scaling.set(0.95, 0.7, 1.5);
    base.merge(shadows, fleece);

    // Boucles de laine posées sur l'ellipsoïde du corps : elles poussent en dernier.
    const puffs = joint(body, 0, 0.6, 0);
    const curls = createParts(scene);
    const radii = [0.4, 0.36, 0.62];
    for (let i = 0; i < 30; i++) {
      // Répartition en spirale sur la sphère, sans tirage au sort : chaque mouton est le même.
      const t = (i + 0.5) / 30;
      const lift = Math.acos(1 - 1.7 * t);
      const turn = i * 2.4;
      const [dx, dy, dz] = [Math.sin(lift) * Math.cos(turn), Math.cos(lift), Math.sin(lift) * Math.sin(turn)];
      if (dy < -0.45) continue;
      const size = 0.15 + ((i * 7) % 5) * 0.012;
      curls.add(curls.ball(size), dy < 0.1 ? woolShade : wool, dx * radii[0] * 0.95, dy * radii[1] * 0.95, dz * radii[2] * 0.95);
    }
    // Un bonnet de laine sur le dos, et des « culottes » au-dessus des pattes.
    curls.add(curls.ball(0.2), wool, 0, 0.34, 0.1);
    curls.add(curls.ball(0.18), wool, 0, 0.32, -0.25);
    for (const [x, z] of [[0.22, 0.38], [-0.22, 0.38], [0.22, -0.38], [-0.22, -0.38]]) curls.add(curls.ball(0.16), woolShade, x, -0.2, z);
    curls.merge(shadows, puffs);

    // Tondu, on voit la peau rose, plus petite, et le ventre plus clair.
    const bare = createParts(scene);
    bare.add(bare.ball(0.29), skin, 0, 0.58, 0).scaling.set(0.78, 0.8, 1.45);
    bare.add(bare.ball(0.22), skinLight, 0, 0.5, 0.02).scaling.set(0.8, 0.6, 1.4);
    bare.merge(shadows, body);

    // Cou et tête : crâne, museau clair, nez rose, yeux, houppe.
    const neck = joint(body, 0, 0.74, 0.5);
    const head = createParts(scene);
    head.add(head.ball(0.17), face, 0, 0.02, 0.08).scaling.set(0.95, 1.05, 1.1);
    head.add(head.ball(0.16), face, 0, 0.0, 0.2).scaling.set(0.92, 1.05, 1.2);
    head.add(head.ball(0.1), muzzle, 0, -0.07, 0.35).scaling.set(0.85, 0.78, 1.25);
    head.add(head.box(0.06, 0.04, 0.03), pinkNose, 0, -0.06, 0.46);
    for (const side of [-1, 1]) {
      head.add(head.box(0.045, 0.05, 0.03), eye, side * 0.095, 0.05, 0.3);
      head.add(head.box(0.02, 0.025, 0.02), pupil, side * 0.105, 0.05, 0.315);
    }
    head.add(head.ball(0.12), wool, 0, 0.17, 0.14).scaling.set(1, 0.9, 1.1);
    head.merge(shadows, neck);

    // Les oreilles pendent sur les côtés et frétillent de temps en temps.
    const ears = [-1, 1].map((side) => {
      const ear = joint(neck, side * 0.14, 0.08, 0.14);
      const shape = createParts(scene);
      shape.add(shape.ball(0.1), face, side * 0.09, -0.01, 0).scaling.set(1.1, 0.35, 0.65);
      shape.merge(shadows, ear);
      ear.rotation.z = side * 0.35;
      return { ear, side };
    });

    const tail = joint(body, 0, 0.72, -0.84);
    const stub = createParts(scene);
    stub.add(stub.ball(0.1), wool, 0, -0.08, -0.04).scaling.set(0.8, 1.1, 0.9);
    stub.merge(shadows, tail);

    const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([side, end]) => {
      const hip = joint(body, side * 0.19, 0.4, end * 0.36);
      const leg = createParts(scene);
      leg.add(leg.cylinder(0.4, 0.1, 0.07, 5), face, 0, -0.2, 0);
      leg.add(leg.box(0.1, 0.06, 0.13), hoof, 0, -0.39, 0.02);
      leg.merge(shadows, hip);
      return { hip, phase: side * end > 0 ? 0 : Math.PI };
    });

    return {
      root,
      pose(mood, speed, time, amount, hurt) {
        const moving = Math.min(1, speed / 1.2);
        const running = mood === 'run';
        const stride = time * (running ? 16 : 7);
        body.position.y = Math.abs(Math.sin(stride)) * (running ? 0.07 : 0.025) * moving;
        // Le corps roule légèrement d'un côté à l'autre en marchant.
        body.rotation.z = Math.sin(stride) * 0.03 * moving;
        body.rotation.x = running ? Math.sin(stride * 2) * 0.04 : 0;
        for (const { hip, phase } of legs) hip.rotation.x = Math.sin(stride + phase) * (running ? 0.9 : 0.5) * moving;
        // Il broute au repos (tête basse par à-coups), tête haute en marchant.
        const graze = mood === 'rest' ? 0.5 + 0.5 * Math.sin(time * 0.8) : 0;
        const chew = mood === 'rest' && graze > 0.5 ? Math.sin(time * 14) * 0.03 : 0;
        neck.rotation.x = 0.05 + graze * 0.85 - moving * 0.1 + chew;
        neck.rotation.y = Math.sin(time * 0.5) * 0.12 * (1 - moving);
        // Oreilles : un petit frétillement, plus vif en courant.
        for (const { ear, side } of ears) ear.rotation.z = side * (0.35 + Math.max(0, Math.sin(time * 1.7 + side)) ** 12 * 0.5 + (running ? 0.3 : 0));
        tail.rotation.x = Math.sin(time * 5) * 0.12 + 0.2;
        // La laine repousse par étapes : un peu de duvet, une toison, puis les boucles.
        fleece.setEnabled(amount > 0.08);
        fleece.scaling.setAll(0.72 + 0.28 * Math.min(1, amount / 0.6));
        puffs.setEnabled(amount > 0.45);
        puffs.scaling.setAll(0.7 + 0.3 * Math.min(1, (amount - 0.45) / 0.55));
        root.scaling.setAll(1 + hurt * 0.1);
      },
    };
  };

  /** Un loup : poil gris, museau pointu, queue touffue ; la gueule s'ouvre quand il mord. */
  const makeWolf = (): Rig => {
    const root = new TransformNode('wolf', scene);
    const body = joint(root, 0, 0, 0);
    const torso = createParts(scene);
    torso.add(torso.ball(0.3), fur, 0, 0.66, 0.28).scaling.set(1, 1.02, 1.1);
    torso.add(torso.ball(0.28), fur, 0, 0.62, -0.22).scaling.set(0.95, 0.95, 1.2);
    torso.add(torso.ball(0.24), belly, 0, 0.5, 0.02).scaling.set(0.95, 0.7, 1.5);
    // Crinière sur le dos.
    for (const z of [0.4, 0.15, -0.1]) torso.add(torso.box(0.14, 0.1, 0.22), furDark, 0, 0.9 - z * 0.1, z);
    torso.merge(shadows, body);

    const neck = joint(body, 0, 0.74, 0.5);
    const jaw = joint(neck, 0, -0.01, 0.3);
    const head = createParts(scene);
    head.add(head.ball(0.2), fur, 0, 0.05, 0.12).scaling.set(0.95, 0.9, 1.05);
    head.add(head.box(0.16, 0.11, 0.26), furDark, 0, -0.01, 0.37);
    head.add(head.box(0.07, 0.05, 0.04), nose, 0, 0.02, 0.51);
    for (const side of [-1, 1]) {
      const ear = head.add(head.cylinder(0.2, 0.0, 0.13, 3), furDark, side * 0.12, 0.26, 0.04);
      ear.rotation.z = side * -0.25;
      head.add(head.box(0.04, 0.035, 0.035), fire, side * 0.1, 0.1, 0.27);
    }
    head.merge(shadows, neck);
    const mouth = createParts(scene);
    mouth.add(mouth.box(0.13, 0.05, 0.24), furDark, 0, -0.06, 0.15);
    mouth.add(mouth.box(0.1, 0.03, 0.14), tongue, 0, -0.03, 0.14);
    for (const side of [-1, 1]) mouth.add(mouth.box(0.015, 0.05, 0.02), fangs, side * 0.045, 0.0, 0.26);
    mouth.merge(shadows, jaw);

    const tail = joint(body, 0, 0.74, -0.46);
    const brush = createParts(scene);
    const bush = brush.add(brush.cylinder(0.55, 0.09, 0.2, 5), fur, 0, -0.2, -0.1);
    bush.rotation.x = -0.5;
    brush.add(brush.ball(0.1), furDark, 0, -0.45, -0.22);
    brush.merge(shadows, tail);

    const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([side, end]) => {
      const hip = joint(body, side * 0.17, 0.55, end > 0 ? 0.42 : -0.4);
      const leg = createParts(scene);
      leg.add(leg.cylinder(0.56, 0.16, 0.08, 5), fur, 0, -0.26, 0);
      leg.add(leg.box(0.11, 0.06, 0.18), furDark, 0, -0.55, 0.03);
      leg.merge(shadows, hip);
      return { hip, phase: side * end > 0 ? 0 : Math.PI };
    });

    return {
      root,
      pose(mood, speed, time, _amount, hurt) {
        const running = mood === 'run';
        const moving = Math.min(1, speed / 1.5);
        const stride = time * (running ? 15 : 6);
        body.position.y = Math.abs(Math.sin(stride)) * (running ? 0.09 : 0.03) * moving;
        for (const { hip, phase } of legs) hip.rotation.x = Math.sin(stride + phase) * (running ? 1.0 : 0.5) * moving;
        // Au galop, le dos s'allonge ; à l'affût, la tête est basse.
        body.rotation.x = running ? Math.sin(stride * 2) * 0.05 : 0;
        const biting = mood === 'attack';
        neck.rotation.x = running ? 0.25 : biting ? -0.2 : 0.1 + Math.sin(time * 1.3) * 0.05;
        jaw.rotation.x = biting ? 0.55 : 0.04;
        body.position.z = biting ? 0.2 : 0;
        tail.rotation.x = running ? -0.6 : 0.3 + Math.sin(time * 2.4) * 0.1;
        tail.rotation.y = Math.sin(time * 3) * 0.25;
        root.scaling.setAll(1 + hurt * 0.12);
      },
    };
  };

  const shown = new Map<number, Shown>();

  const bar = () => {
    const holder = document.createElement('div');
    holder.className = 'hp-bar';
    holder.append(document.createElement('i'));
    document.body.append(holder);
    return holder;
  };

  return {
    show(states) {
      const present = new Set<number>();
      for (const state of states) {
        present.add(state.id);
        const known = shown.get(state.id);
        if (!known) {
          const rig = state.kind === 'wolf' ? makeWolf() : makeSheep();
          shown.set(state.id, { state, rig, x: state.x, z: state.z, heading: state.heading, clock: Math.random() * 10, hurt: 99, lastHp: state.hp, bar: null });
          continue;
        }
        if (state.hp < known.lastHp) known.hurt = 0;
        known.lastHp = state.hp;
        known.state = state;
      }
      for (const [id, one] of shown) {
        if (present.has(id)) continue;
        one.rig.root.dispose(false, true);
        one.bar?.remove();
        shown.delete(id);
      }
    },
    update(dt) {
      const ratio = Math.min(1, dt * 9);
      for (const one of shown.values()) {
        const { state } = one;
        const [px, pz] = [one.x, one.z];
        one.x += (state.x - one.x) * ratio;
        one.z += (state.z - one.z) * ratio;
        one.heading += angleDelta(one.heading, state.heading) * Math.min(1, dt * 8);
        one.hurt += dt;
        // Vitesse réellement vue, pour que les pattes suivent le mouvement affiché.
        const speed = Math.hypot(one.x - px, one.z - pz) / Math.max(dt, 1e-3);
        one.clock += dt;
        one.rig.root.position.set(one.x, terrain.heightAt(one.x, one.z), one.z);
        one.rig.root.rotation.y = one.heading;
        one.rig.pose(state.mood, speed, one.clock, state.wool, Math.max(0, 1 - one.hurt * 5));
      }
    },
    list: () => [...shown.values()].map(({ state, x, z }) => ({ id: state.id, kind: state.kind, x, z, hp: state.hp, wool: state.wool })),
    placeBars() {
      const engine = scene.getEngine();
      const camera = scene.activeCamera;
      if (!camera) return;
      const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
      const scale = engine.getHardwareScalingLevel();
      for (const one of shown.values()) {
        const { state } = one;
        const max = state.kind === 'wolf' ? WOLF_HP : SHEEP_HP;
        // Une barre de vie quelques secondes après chaque coup reçu.
        const wanted = state.hp < max && one.hurt < 6;
        if (wanted && !one.bar) one.bar = bar();
        if (!one.bar) continue;
        if (!wanted) {
          one.bar.style.display = 'none';
          continue;
        }
        const point = Vector3.Project(
          one.rig.root.position.add(new Vector3(0, state.kind === 'wolf' ? 1.3 : 1.25, 0)),
          Matrix.IdentityReadOnly,
          scene.getTransformMatrix(),
          viewport,
        );
        one.bar.style.display = point.z > 0 && point.z < 1 ? '' : 'none';
        one.bar.style.transform = `translate(${point.x * scale}px, ${point.y * scale}px) translate(-50%, -100%)`;
        (one.bar.firstElementChild as HTMLElement).style.width = `${Math.max(0, (state.hp / max) * 100)}%`;
      }
    },
  };
}
