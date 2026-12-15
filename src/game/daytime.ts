// L'heure du village : un jour complet en quelques minutes, et la couleur du ciel
// et de la lumière à chaque moment.

/** Durée réelle d'une journée de 24 heures, en secondes. */
export const DAY_SECONDS = 600;

/**
 * L'heure du jeu (0 à 24) à l'instant donné en secondes. Elle se déduit de
 * l'horloge du poste : les joueurs d'un même réseau voient donc la même.
 */
export function hourAt(seconds: number): number {
  return (((seconds / DAY_SECONDS) * 24) % 24 + 24) % 24;
}

/** Vrai aux heures où les habitants dorment. */
export function isBedtime(hour: number): boolean {
  return hour >= 20 || hour < 6;
}

export interface Daylight {
  sky: [number, number, number];
  sun: [number, number, number];
  sunStrength: number;
  /** Direction dans laquelle tombe la lumière (soleil le jour, lune la nuit). */
  direction: [number, number, number];
  ambient: [number, number, number];
  ambientStrength: number;
  ground: [number, number, number];
  /** 0 en plein jour, 1 en pleine nuit. */
  night: number;
}

const rgb = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

const NIGHT: Daylight = {
  sky: rgb('#060b1a'), sun: rgb('#7f9ade'), sunStrength: 0.14, direction: [0.4, -1, 0.3],
  ambient: rgb('#62739f'), ambientStrength: 0.2, ground: rgb('#0a1024'), night: 1,
};
const DAY: Daylight = {
  sky: rgb('#a6cdea'), sun: rgb('#ffedc7'), sunStrength: 0.75, direction: [-0.5, -1, 0.4],
  ambient: rgb('#eef4ff'), ambientStrength: 0.72, ground: rgb('#4c5a6e'), night: 0,
};
const DAWN: Daylight = {
  sky: rgb('#f0ab85'), sun: rgb('#ffb778'), sunStrength: 0.55, direction: [-0.9, -0.55, 0.4],
  ambient: rgb('#f3d9d2'), ambientStrength: 0.55, ground: rgb('#5a4a66'), night: 0.35,
};
const DUSK: Daylight = {
  sky: rgb('#e8875c'), sun: rgb('#ff9550'), sunStrength: 0.72, direction: [0.9, -0.6, 0.4],
  ambient: rgb('#f6d3c6'), ambientStrength: 0.68, ground: rgb('#6a5078'), night: 0.4,
};

/** Les moments clés ; entre deux, tout change en douceur. */
const KEYS: [hour: number, light: Daylight][] = [
  [0, NIGHT],
  [4.5, NIGHT],
  [6, DAWN],
  [8, DAY],
  [12, { ...DAY, direction: [-0.15, -1, 0.35] }],
  [17, { ...DAY, direction: [0.55, -0.85, 0.4] }],
  [19, DUSK],
  [21, NIGHT],
  [24, NIGHT],
];

export function daylightAt(hour: number): Daylight {
  const next = Math.max(1, KEYS.findIndex(([at]) => at >= hour));
  const [[from, a], [to, b]] = [KEYS[next - 1], KEYS[next]];
  const t = Math.max(0, Math.min(1, (hour - from) / (to - from)));
  const mix = (x: number, y: number) => x + (y - x) * t;
  const blend = (x: [number, number, number], y: [number, number, number]): [number, number, number] => [
    mix(x[0], y[0]),
    mix(x[1], y[1]),
    mix(x[2], y[2]),
  ];
  return {
    sky: blend(a.sky, b.sky),
    sun: blend(a.sun, b.sun),
    sunStrength: mix(a.sunStrength, b.sunStrength),
    direction: blend(a.direction, b.direction),
    ambient: blend(a.ambient, b.ambient),
    ambientStrength: mix(a.ambientStrength, b.ambientStrength),
    ground: blend(a.ground, b.ground),
    night: mix(a.night, b.night),
  };
}
