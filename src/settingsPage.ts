// La page Paramètres du menu : le mode patate, et chaque réglage à la carte.
import { isPotato, NORMAL, POTATO, saveSettings, settings, type Settings } from './settings';

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

export function setupSettingsPage(): void {
  const page = element('#settings');
  const potato = element<HTMLInputElement>('#opt-potato');
  const options: Record<keyof Settings, HTMLInputElement> = {
    shadows: element('#opt-shadows'),
    simpleBuildings: element('#opt-simple'),
    lowResolution: element('#opt-lowres'),
  };

  const read = (): Settings => ({
    shadows: options.shadows.checked,
    simpleBuildings: options.simpleBuildings.checked,
    lowResolution: options.lowResolution.checked,
  });
  const show = (values: Settings) => {
    for (const name of Object.keys(options) as (keyof Settings)[]) options[name].checked = values[name];
    potato.checked = isPotato(values);
  };

  show(settings);
  potato.onchange = () => {
    const next = potato.checked ? POTATO : NORMAL;
    saveSettings(next);
    show(next);
  };
  for (const input of Object.values(options)) {
    input.onchange = () => {
      saveSettings(read());
      potato.checked = isPotato(read());
    };
  }
  element('#open-settings').onclick = () => {
    show(settings);
    page.hidden = false;
  };
  element('#close-settings').onclick = () => (page.hidden = true);
}
