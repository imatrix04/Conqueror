// Orientation de la caméra à la souris (clic molette maintenu) et déplacements relatifs à la vue.
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { MoveInput } from './game/movement';

/** Inclinaison par rapport à la verticale : de presque vu du ciel à presque à hauteur d'homme. */
const MIN_BETA = 0.25;
const MAX_BETA = 1.25;

/**
 * Traduit « haut, bas, gauche, droite » à l'écran en directions sur la carte.
 * `alpha` est l'angle de la caméra ; à -π/2, le haut de l'écran est vers +z.
 */
export function relativeToCamera({ x, z }: MoveInput, alpha: number): MoveInput {
  const [sin, cos] = [Math.sin(alpha), Math.cos(alpha)];
  return { x: -sin * x - cos * z, z: cos * x - sin * z };
}

export function createCameraControl(camera: ArcRotateCamera, heightAt: (x: number, z: number) => number): { update(): void } {
  let beta = camera.beta;
  window.addEventListener('pointermove', (event) => {
    // Bit 4 : le bouton du milieu (la molette) est enfoncé.
    if (!(event.buttons & 4)) return;
    camera.alpha -= event.movementX * 0.006;
    beta = Math.max(MIN_BETA, Math.min(MAX_BETA, beta - event.movementY * 0.005));
  });
  // Empêche le défilement automatique que déclenche un clic molette.
  window.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault();
  });

  return {
    update() {
      // La caméra ne s'enfonce pas dans les collines : elle se relève au besoin.
      let angle = beta;
      const flat = () => camera.radius * Math.sin(angle);
      while (
        angle > MIN_BETA &&
        camera.target.y + camera.radius * Math.cos(angle) <
          heightAt(camera.target.x + Math.cos(camera.alpha) * flat(), camera.target.z + Math.sin(camera.alpha) * flat()) + 1
      ) {
        angle -= 0.05;
      }
      camera.beta = angle;
    },
  };
}
