// Réglages graphiques, gardés d'une partie à l'autre. Ils s'appliquent au lancement
// d'une partie : on les change depuis la page Paramètres du menu.

export interface Settings {
  /** Ombres portées par le soleil. */
  shadows: boolean;
  /** Maisons et hôtel de ville en version légère : peu de pièces, pas de chaume détaillé. */
  simpleBuildings: boolean;
  /** Image moins définie, sans lissage, et horizon plus proche. */
  lowResolution: boolean;
}

export const NORMAL: Settings = { shadows: true, simpleBuildings: false, lowResolution: false };
/** Le mode patate : tout ce qui coûte cher est coupé, pour les petits PC. */
export const POTATO: Settings = { shadows: false, simpleBuildings: true, lowResolution: true };

const KEY = 'settings';

export const isPotato = (s: Settings): boolean =>
  s.shadows === POTATO.shadows && s.simpleBuildings === POTATO.simpleBuildings && s.lowResolution === POTATO.lowResolution;

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const pick = (name: keyof Settings) => (typeof saved[name] === 'boolean' ? saved[name]! : NORMAL[name]);
    return { shadows: pick('shadows'), simpleBuildings: pick('simpleBuildings'), lowResolution: pick('lowResolution') };
  } catch {
    return { ...NORMAL };
  }
}

/** Les réglages en vigueur : lus à chaque démarrage de partie et par les bâtiments. */
export let settings: Settings = loadSettings();

export function saveSettings(next: Settings): void {
  settings = { ...next };
  localStorage.setItem(KEY, JSON.stringify(settings));
}
