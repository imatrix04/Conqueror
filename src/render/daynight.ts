// Applique l'heure à la scène : ciel, soleil et lune, fenêtres éclairées,
// lanterne du joueur et lucioles.
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { daylightAt, hourAt } from '../game/daytime';

const FIREFLIES = 70;
/** Les lucioles restent dans ce carré autour du joueur. */
const SWARM = 36;

/** Matières qui luisent la nuit : leur lueur de jour, et celle ajoutée à la nuit. */
const GLOWING: Record<string, { day: Color3; night: Color3 }> = {
  'house-glow': { day: new Color3(0.12, 0.08, 0.02), night: new Color3(1, 0.68, 0.22) },
  'hall-flame': { day: new Color3(0.5, 0.25, 0.03), night: new Color3(1, 0.62, 0.12) },
};
/** L'eau a une lueur propre qui la ferait briller dans le noir. */
const WATER_GLOW = new Color3(0.04, 0.08, 0.1);

export interface DayNight {
  /** L'heure du village, de 0 à 24. */
  hour(): number;
  /** `ground` : hauteur du sol sous le joueur. */
  update(dt: number, player: { x: number; z: number }, heightAt: (x: number, z: number) => number): void;
}

export function createDayNight(scene: Scene, sun: DirectionalLight, sky: HemisphericLight): DayNight {
  const clock = document.querySelector<HTMLElement>('#clock')!;
  clock.hidden = false;
  // En développement, `?heure=22` fige l'horloge.
  const frozen = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('heure') ?? NaN) : NaN;

  const lantern = new PointLight('lantern', Vector3.Zero(), scene);
  lantern.diffuse = new Color3(1, 0.72, 0.36);
  lantern.specular = Color3.Black();
  lantern.range = 11;

  const firefly = CreateIcoSphere('firefly', { radius: 0.045, subdivisions: 1 }, scene);
  const material = new StandardMaterial('firefly', scene);
  material.disableLighting = true;
  material.emissiveColor = new Color3(0.85, 1, 0.4);
  firefly.material = material;
  firefly.isPickable = false;
  firefly.alwaysSelectAsActiveMesh = true;
  const matrices = new Float32Array(FIREFLIES * 16);
  firefly.thinInstanceSetBuffer('matrix', matrices, 16, false);
  const random = (i: number, k: number) => Math.abs(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;

  let time = 0;
  let label = '';
  const now = () => (Number.isNaN(frozen) ? hourAt(Date.now() / 1000) : frozen);
  return {
    hour: now,
    update(dt, player, heightAt) {
      time += dt;
      const hour = now();
      const light = daylightAt(hour);

      scene.clearColor = new Color4(...light.sky, 1);
      scene.fogColor.set(...light.sky);
      sun.diffuse.set(...light.sun);
      sun.intensity = light.sunStrength;
      sun.direction.set(...light.direction).normalize();
      sky.diffuse.set(...light.ambient);
      sky.intensity = light.ambientStrength;
      sky.groundColor.set(...light.ground);

      lantern.position.set(player.x, heightAt(player.x, player.z) + 2.6, player.z);
      lantern.intensity = light.night * 0.85;

      for (const painted of scene.materials) {
        if (!(painted instanceof StandardMaterial)) continue;
        const glow = GLOWING[painted.name];
        if (glow) Color3.LerpToRef(glow.day, glow.night, light.night, painted.emissiveColor);
        else if (painted.name === 'water') WATER_GLOW.scaleToRef(1 - light.night * 0.8, painted.emissiveColor);
      }

      // Les lucioles sortent à la nuit tombée.
      const shown = Math.max(0, (light.night - 0.3) / 0.7);
      firefly.isVisible = shown > 0;
      if (shown > 0) {
        for (let i = 0; i < FIREFLIES; i++) {
          // Chacune a sa place sur la carte, reprise de l'autre côté quand on s'en éloigne.
          const wrap = (home: number, around: number) => around + ((((home - around) % SWARM) + SWARM * 1.5) % SWARM) - SWARM / 2;
          const x = wrap(random(i, 1) * SWARM, player.x) + Math.sin(time * 0.6 + i) * 0.7;
          const z = wrap(random(i, 2) * SWARM, player.z) + Math.cos(time * 0.45 + i * 2) * 0.7;
          const y = heightAt(x, z) + 0.6 + random(i, 3) * 1.4 + Math.sin(time * 1.3 + i) * 0.2;
          // Clignotement lent, chacune à son rythme.
          const size = shown * Math.max(0, Math.sin(time * (1 + random(i, 4)) + i * 3));
          Matrix.Scaling(size, size, size).setTranslationFromFloats(x, y, z).copyToArray(matrices, i * 16);
        }
        firefly.thinInstanceBufferUpdated('matrix');
      }

      const minutes = Math.floor(hour * 6) * 10;
      const text = `${light.night > 0.5 ? '☾' : '☀'} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      if (text !== label) clock.textContent = label = text;
    },
  };
}
