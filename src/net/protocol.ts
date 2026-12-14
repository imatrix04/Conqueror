// Messages échangés avec le serveur de partie (electron/server.cjs).
import type { PlayerState } from '../game/movement';
import type { Construction, Kind } from '../game/constructions';
import type { RoadPoint } from '../game/roads';

/** Doit rester égal à PROTOCOL dans electron/server.cjs. */
export const PROTOCOL = 6;
export const DEFAULT_PORT = 7777;
export const MAX_NAME = 16;

export interface RemoteState extends PlayerState {
  walking: boolean;
}

export interface RemotePlayer {
  id: number;
  name: string;
  /** Vide tant que le joueur n'a pas envoyé sa position. */
  state: RemoteState | null;
}

export interface Welcome {
  type: 'welcome';
  id: number;
  name: string;
  seed: number;
  players: RemotePlayer[];
  constructions: Construction[];
  /** Numéros des arbres abattus, dans la liste des arbres du monde. */
  felled: number[];
  /** Arbres abattus dont les bûches ont été ramassées. */
  taken: number[];
  /** Arbres dont la souche a été arrachée : ils ne repousseront pas. */
  uprooted: number[];
}

export type ServerMessage =
  | Welcome
  | { type: 'join'; player: RemotePlayer }
  | { type: 'leave'; id: number }
  | ({ type: 'state'; id: number } & RemoteState)
  | { type: 'built'; construction: Construction }
  | { type: 'erase'; id: number }
  | { type: 'felled'; tree: number }
  | { type: 'taken'; tree: number; player: number }
  | { type: 'uprooted'; tree: number; player: number }
  | { type: 'regrown'; tree: number }
  /** Un joueur a payé une construction. */
  | { type: 'spent'; player: number; carried: number; stocks: [id: number, stock: number][] }
  | { type: 'stored'; id: number; stock: number; player: number }
  | { type: 'error'; message: string };

export type ClientMessage =
  | { type: 'hello'; protocol: number; name: string }
  | ({ type: 'state' } & RemoteState)
  | { type: 'build'; kind: Kind; points: RoadPoint[] }
  /** La position de l'arbre permet au serveur de vérifier la portée. */
  | { type: 'fell'; tree: number; x: number; z: number }
  | { type: 'take'; tree: number; x: number; z: number }
  | { type: 'uproot'; tree: number; x: number; z: number }
  | { type: 'store'; id: number }
  | { type: 'erase'; id: number };
