// Semer et récolter : ce que fait un clic sur un champ, et le choix de la culture.
import type { Construction } from './game/constructions';
import { CROPS, stageOf, timeLeft, type Crop } from './game/farming';
import { distanceToFootprint, footprint } from './game/storage';

interface FarmOptions {
  player(): { x: number; z: number };
  fields(): readonly Construction[];
  sow(id: number, crop: Crop): void;
  /** Place restante dans les entrepôts pour cette récolte. */
  room(crop: Crop): number;
  harvest(id: number): void;
}

export interface Farm {
  /** Clic sur un champ à portée. Renvoie le message à afficher, s'il y en a un. */
  use(id: number): string | null;
  /** Referme le choix quand on s'éloigne ou que le champ n'est plus libre. */
  update(): void;
}

export function createFarm({ player, fields, sow, harvest, room }: FarmOptions): Farm {
  const picker = document.querySelector<HTMLElement>('#sow')!;
  const buttons = [...picker.querySelectorAll<HTMLButtonElement>('button[data-crop]')];
  let chosen: number | null = null;

  const close = () => {
    chosen = null;
    picker.hidden = true;
  };
  for (const button of buttons) {
    button.onclick = () => {
      if (chosen !== null) sow(chosen, button.dataset.crop as Crop);
      close();
      button.blur();
    };
  }
  window.addEventListener('keydown', (event) => {
    if (picker.hidden) return;
    if (event.code === 'Escape' || event.code === 'KeyB') close();
    else if (/^(Digit|Numpad)[1-9]$/.test(event.code)) buttons[Number(event.code.slice(-1)) - 1]?.click();
  });

  return {
    use(id) {
      const field = fields().find((f) => f.id === id);
      close();
      if (!field) return null;
      if (!field.crop) {
        chosen = id;
        picker.hidden = false;
        return null;
      }
      const age = (Date.now() - (field.sownAt ?? 0)) / 1000;
      const { name, yield: amount } = CROPS[field.crop];
      if (stageOf(field.crop, age) < 3) return `${name} : prêt dans ${timeLeft(field.crop, age)} s`;
      if (room(field.crop) === 0) return `Aucune place pour du ${name.toLowerCase()} : bâtis un entrepôt ou relève sa limite.`;
      harvest(id);
      return `Récolte : +${amount} ${name.toLowerCase()}`;
    },
    update() {
      if (chosen === null) return;
      const field = fields().find((f) => f.id === chosen);
      const at = player();
      if (!field || field.crop || distanceToFootprint(footprint(field.points, 'field'), at.x, at.z) > 3) close();
    },
  };
}
