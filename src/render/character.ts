import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { PlayerState } from '../game/movement';
import { facet, flatMaterial } from './lowpoly';

export interface Character {
  root: TransformNode;
  update(state: PlayerState, groundHeight: number, walking: boolean, dt: number): void;
  /** Donne un coup de hache. */
  chop(): void;
  /** Montre les bûches portées sur le dos. */
  carry(amount: number): void;
  dispose(): void;
}

/** Un villageois (chemise de lin, gilet, besace) ou une villageoise (robe et tablier). */
export function createCharacter(
  scene: Scene,
  shadows: ShadowGenerator,
  vestColor = '#5f7048',
  female = false,
): Character {
  // Un peu de lumière propre : sans elle, les facettes tournées vers le bas sont presque noires.
  const material = (name: string, hex: string) => {
    const result = flatMaterial(scene, name, hex);
    result.emissiveColor = result.diffuseColor.scale(0.16);
    return result;
  };
  const skin = material('skin', '#e8b48a');
  const lips = material('lips', '#b9705c');
  const hair = material('hair', female ? '#8a5226' : '#5a3a22');
  const eyes = material('eyes', '#2b2430');
  const shirt = material('shirt', '#e6dcc3');
  const vest = material('vest', vestColor);
  const pants = material('pants', '#6b5a48');
  const leather = material('leather', '#7a4b2a');
  const shoes = material('shoes', '#3f2c20');
  const brass = material('brass', '#c99b4a');

  const root = new TransformNode('character', scene);

  /** Point d'articulation : ce qui y est attaché tourne autour de lui. */
  const joint = (parent: TransformNode, x: number, y: number, z = 0) => {
    const node = new TransformNode('joint', scene);
    node.parent = parent;
    node.position.set(x, y, z);
    return node;
  };
  const attach = (mesh: Mesh, color: StandardMaterial, parent: TransformNode, x: number, y: number, z: number) => {
    facet(mesh, color);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    shadows.addShadowCaster(mesh);
    return mesh;
  };
  const box = (width: number, height: number, depth: number) => CreateBox('box', { width, height, depth }, scene);
  /** Tronc de cône à huit pans, une face tournée vers l'avant. */
  const prism = (height: number, top: number, bottom: number, depth = 1) => {
    const mesh = CreateCylinder('prism', { height, diameterTop: top, diameterBottom: bottom, tessellation: 8 }, scene);
    mesh.rotation.y = Math.PI / 8;
    mesh.bakeCurrentTransformIntoVertices();
    mesh.scaling.z = depth;
    return mesh;
  };
  const ball = (radius: number, subdivisions = 1) => CreateIcoSphere('ball', { radius, subdivisions }, scene);

  // --- Bassin et buste (hauteurs mesurées depuis le sol) ---
  attach(prism(0.18, 0.4, 0.36, 0.68), pants, root, 0, 0.86, 0);
  const upper = joint(root, 0, 0.93);
  attach(prism(0.07, 0.43, 0.43, 0.68), leather, upper, 0, 0, 0);
  attach(box(0.08, 0.06, 0.03), brass, upper, 0, 0, 0.145);
  attach(prism(0.45, 0.52, 0.41, 0.66), vest, upper, 0, 0.25, 0);
  attach(prism(0.06, 0.34, 0.52, 0.66), vest, upper, 0, 0.5, 0);

  // Devant de la chemise entre les pans du gilet, boutons et col ouvert.
  attach(box(0.13, 0.42, 0.02), shirt, upper, 0, 0.26, 0.145).rotation.x = 0.08;
  for (const y of [0.13, 0.23, 0.33]) attach(box(0.025, 0.025, 0.02), leather, upper, 0, y, 0.148 + y * 0.08);
  for (const side of [-1, 1]) {
    const collar = attach(box(0.11, 0.05, 0.06), shirt, upper, side * 0.065, 0.51, 0.12);
    collar.rotation.set(0.35, 0, side * -0.45);
  }

  if (female) {
    // Robe longue évasée et tablier.
    attach(prism(0.78, 0.42, 0.7, 0.72), vest, root, 0, 0.5, 0);
    attach(prism(0.07, 0.71, 0.72, 0.72), leather, root, 0, 0.13, 0);
    attach(box(0.24, 0.6, 0.02), shirt, root, 0, 0.56, 0.2).rotation.x = -0.17;
  }

  // Bandoulière (devant et dos) et besace sur la hanche.
  // De l'épaule droite à la besace, sur la hanche gauche.
  if (!female) {
    for (const z of [0.163, -0.158]) {
      attach(box(0.055, 0.6, 0.02), leather, upper, 0, 0.24, z).rotation.z = 0.68;
    }
    attach(box(0.065, 0.02, 0.32), leather, upper, -0.175, 0.49, 0);
    attach(box(0.12, 0.19, 0.22), leather, upper, 0.265, -0.07, 0);
    attach(box(0.13, 0.08, 0.23), shoes, upper, 0.268, 0, 0);
    attach(box(0.02, 0.04, 0.04), brass, upper, 0.34, -0.03, 0);
  }

  // --- Tête ---
  attach(prism(0.1, 0.13, 0.15), skin, upper, 0, 0.56, 0);
  const head = joint(upper, 0, 0.57);
  attach(ball(0.19, 2), skin, head, 0, 0.17, 0).scaling.set(0.95, 1.08, 0.95);
  for (const side of [-1, 1]) {
    attach(box(0.036, 0.046, 0.03), eyes, head, side * 0.068, 0.185, 0.17);
    attach(box(0.07, 0.018, 0.03), hair, head, side * 0.07, 0.235, 0.17).rotation.z = side * -0.08;
    attach(ball(0.042), skin, head, side * 0.185, 0.16, 0).scaling.x = 0.55;
  }
  attach(CreateCylinder('nose', { height: 0.08, diameterTop: 0.015, diameterBottom: 0.06, tessellation: 4 }, scene), skin, head, 0, 0.14, 0.185);
  attach(box(0.075, 0.016, 0.02), lips, head, 0, 0.08, 0.165);

  // Cheveux courts : calotte, nuque, pattes et mèches sur le front.
  attach(ball(0.205, 2), hair, head, 0, 0.245, -0.035).scaling.set(1, 0.82, 1);
  attach(box(0.27, 0.18, 0.09), hair, head, 0, 0.15, -0.14);
  for (const side of [-1, 1]) attach(box(0.035, 0.12, 0.09), hair, head, side * 0.17, 0.2, -0.04);
  [-0.09, 0, 0.09].forEach((x, i) => {
    const lock = attach(box(0.095, 0.055, 0.08), hair, head, x, 0.305 - i * 0.008, 0.125);
    lock.rotation.set(0.35, x * 1.5, -0.2);
  });

  if (female) {
    // Longue chevelure dans le dos, mèches encadrant le visage et chignon.
    attach(box(0.34, 0.34, 0.11), hair, head, 0, 0.06, -0.15);
    for (const side of [-1, 1]) attach(box(0.07, 0.3, 0.13), hair, head, side * 0.18, 0.1, -0.03);
    attach(ball(0.11), hair, head, 0, 0.34, -0.16);
    attach(box(0.3, 0.04, 0.24), leather, head, 0, 0.36, 0);
  }

  // --- Jambes : cuisse, genou, tibia, chaussure ---
  const legs = [-0.105, 0.105].map((x) => {
    const hip = joint(root, x, 0.82);
    attach(prism(0.4, 0.19, 0.145), pants, hip, 0, -0.19, 0);
    const knee = joint(hip, 0, -0.39);
    attach(prism(0.3, 0.15, 0.13), pants, knee, 0, -0.13, 0);
    attach(prism(0.13, 0.155, 0.145), shoes, knee, 0, -0.32, 0);
    attach(box(0.15, 0.09, 0.25), shoes, knee, 0, -0.385, 0.045);
    return { hip, knee };
  });

  // --- Bras : manche retroussée, coude, avant-bras, main ---
  const arms = [-1, 1].map((side) => {
    const shoulder = joint(upper, side * 0.29, 0.42);
    shoulder.rotation.z = side * 0.11;
    attach(ball(0.085), shirt, shoulder, 0, 0, 0);
    attach(prism(0.27, 0.14, 0.115), shirt, shoulder, 0, -0.12, 0);
    const elbow = joint(shoulder, 0, -0.26);
    attach(prism(0.07, 0.135, 0.135), shirt, elbow, 0, 0, 0);
    attach(prism(0.22, 0.095, 0.075), skin, elbow, 0, -0.12, 0);
    attach(box(0.07, 0.1, 0.09), skin, elbow, 0, -0.27, 0);
    attach(box(0.03, 0.05, 0.03), skin, elbow, -side * 0.035, -0.25, 0.05);
    return { shoulder, elbow };
  });

  // La hache, dans la main droite, sortie seulement pour couper.
  const axe = joint(arms[1].elbow, 0, -0.28);
  attach(box(0.045, 0.045, 0.62), material('handle', '#8a5a30'), axe, 0, 0, 0.22);
  attach(box(0.04, 0.24, 0.15), material('blade', '#aeb7c2'), axe, 0, -0.08, 0.47);
  axe.setEnabled(false);

  // Fagot sur le dos : une bûche visible par tranche de trois portées.
  const load = [1.0, 1.17, 1.34].map((height) => {
    const log = CreateCylinder('load', { height: 0.66, diameter: 0.16, tessellation: 7 }, scene);
    log.rotation.z = Math.PI / 2;
    attach(log, material('loadBark', '#7a5232'), upper, 0, height - 0.93, -0.27);
    log.setEnabled(false);
    return log;
  });

  const CHOP_TIME = 0.55;
  let chopping = 0;
  let stride = 0;
  let idle = 0;
  /** 0 à l'arrêt, 1 en marche : évite les à-coups entre les deux poses. */
  let blend = 0;
  return {
    root,
    chop: () => {
      chopping = CHOP_TIME;
    },
    carry: (amount) => load.forEach((log, i) => log.setEnabled(amount > i * 3)),
    dispose: () => root.dispose(false, true),
    update(state, groundHeight, walking, dt) {
      stride = walking ? stride + dt * 11 : stride;
      idle += dt;
      blend += ((walking ? 1 : 0) - blend) * Math.min(1, dt * 10);
      const swing = Math.sin(stride) * blend;
      const breath = Math.sin(idle * 2.2) * (1 - blend);

      root.position.set(state.x, groundHeight + Math.abs(swing) * 0.045, state.z);
      root.rotation.y = state.heading;
      upper.rotation.set(blend * 0.07, swing * 0.09, 0);
      upper.scaling.y = 1 + breath * 0.008;
      head.rotation.set(-blend * 0.05, -swing * 0.07 + Math.sin(idle * 0.6) * 0.18 * (1 - blend), 0);

      legs.forEach(({ hip, knee }, i) => {
        const way = i === 0 ? 1 : -1;
        // Sous la robe, de plus petits pas.
        hip.rotation.x = swing * way * (female ? 0.3 : 0.6);
        // Le genou plie pendant que la jambe revient vers l'avant.
        knee.rotation.x = Math.max(0, -Math.cos(stride) * way) * 0.95 * blend;
      });
      arms.forEach(({ shoulder, elbow }, i) => {
        const way = i === 0 ? -1 : 1;
        shoulder.rotation.x = swing * way * 0.55 + breath * 0.02;
        elbow.rotation.x = -0.18 - blend * 0.3 + Math.min(0, swing * way) * 0.35;
      });

      chopping = Math.max(0, chopping - dt);
      axe.setEnabled(chopping > 0);
      if (chopping > 0) {
        // Lever lent (55 % du temps), puis frappe sèche.
        const t = 1 - chopping / CHOP_TIME;
        const lift = t < 0.55 ? t / 0.55 : 1 - ((t - 0.55) / 0.45) ** 0.5;
        for (const { shoulder, elbow } of arms) {
          shoulder.rotation.x = -0.9 - lift * 1.7;
          elbow.rotation.x = -0.35 - lift * 0.5;
        }
        upper.rotation.x = 0.28 - lift * 0.4;
      }
    },
  };
}
