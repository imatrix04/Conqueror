import type { MoveInput } from './game/movement';

// `event.code` désigne la position physique de la touche :
// KeyW/KeyA correspondent à Z/Q sur un clavier AZERTY.
export function createKeyboardInput(): () => MoveInput {
  const pressed = new Set<string>();
  window.addEventListener('keydown', (event) => pressed.add(event.code));
  window.addEventListener('keyup', (event) => pressed.delete(event.code));
  window.addEventListener('blur', () => pressed.clear());

  const axis = (positive: string[], negative: string[]) =>
    Number(positive.some((k) => pressed.has(k))) - Number(negative.some((k) => pressed.has(k)));

  return () => ({
    x: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
    z: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']),
  });
}
