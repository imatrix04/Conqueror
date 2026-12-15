// Les autres joueurs de la partie, et le nom affiché au-dessus de chaque tête.
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '../game/terrain';
import type { RemotePlayer, RemoteState } from '../net/protocol';
import { createCharacter, type Character } from './character';

/** Couleur du gilet, pour distinguer les joueurs. */
const VESTS = ['#5f7048', '#9c3f35', '#3d5f8c', '#c08a2e', '#6e4a82', '#2f7d77', '#b0567a', '#4a4a55'];
export const vestColor = (id: number) => VESTS[(id - 1) % VESTS.length];

export function createNameTag(scene: Scene, name: string): { place(position: Vector3): void; hide(): void; dispose(): void } {
  const label = document.createElement('div');
  label.className = 'name-tag';
  label.textContent = name;
  document.body.append(label);
  return {
    place(position) {
      const engine = scene.getEngine();
      const viewport = scene.activeCamera!.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
      const point = Vector3.Project(
        position.add(new Vector3(0, 2.15, 0)),
        Matrix.IdentityReadOnly,
        scene.getTransformMatrix(),
        viewport,
      );
      const scale = engine.getHardwareScalingLevel();
      label.style.display = point.z > 0 && point.z < 1 ? '' : 'none';
      label.style.transform = `translate(${point.x * scale}px, ${point.y * scale}px) translate(-50%, -100%)`;
    },
    hide: () => (label.style.display = 'none'),
    dispose: () => label.remove(),
  };
}

interface Other {
  name: string;
  character: Character;
  tag: ReturnType<typeof createNameTag>;
  /** Position affichée, qui rattrape en douceur la dernière reçue. */
  shown: RemoteState;
  target: RemoteState;
  age: number;
}

export function createOthers(scene: Scene, shadows: ShadowGenerator, terrain: Terrain, spawn: { x: number; z: number }) {
  const others = new Map<number, Other>();
  const standing: RemoteState = { ...spawn, heading: Math.PI, walking: false };

  return {
    list: () => [...others].map(([id, other]) => ({ id, name: other.name })),
    /** Où sont les autres joueurs. */
    positions: () => [...others].map(([id, other]) => ({ id, x: other.target.x, z: other.target.z })),
    add({ id, name, state }: RemotePlayer) {
      const start = state ?? standing;
      others.set(id, {
        name,
        character: createCharacter(scene, shadows, vestColor(id)),
        tag: createNameTag(scene, name),
        shown: { ...start },
        target: { ...start },
        age: 0,
      });
    },
    move(id: number, state: RemoteState) {
      const other = others.get(id);
      if (!other) return;
      other.target = state;
      other.age = 0;
    },
    remove(id: number) {
      const other = others.get(id);
      if (!other) return;
      other.character.dispose();
      other.tag.dispose();
      others.delete(id);
    },
    update(dt: number) {
      const ratio = Math.min(1, dt * 15);
      for (const { character, shown, target, tag, ...other } of others.values()) {
        shown.x += (target.x - shown.x) * ratio;
        shown.z += (target.z - shown.z) * ratio;
        // Par le plus court chemin autour du cercle.
        shown.heading += Math.atan2(Math.sin(target.heading - shown.heading), Math.cos(target.heading - shown.heading)) * ratio;
        // Sans nouvelles (fenêtre réduite, réseau coupé), il cesse de marcher.
        const walking = target.walking && other.age < 0.5;
        character.update(shown, terrain.heightAt(shown.x, shown.z), walking, dt);
      }
      for (const other of others.values()) other.age += dt;
    },
    /** Après le rendu de la caméra : les noms suivent les têtes sans retard. */
    placeTags() {
      for (const { character, tag } of others.values()) tag.place(character.root.position);
    },
  };
}
