// Messages échangés avec le serveur de partie (electron/server.cjs).
import type { PlayerState } from '../game/movement';

/** Doit rester égal à PROTOCOL dans electron/server.cjs. */
export const PROTOCOL = 1;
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
}

export type ServerMessage =
  | Welcome
  | { type: 'join'; player: RemotePlayer }
  | { type: 'leave'; id: number }
  | ({ type: 'state'; id: number } & RemoteState)
  | { type: 'error'; message: string };

export type ClientMessage =
  | { type: 'hello'; protocol: number; name: string }
  | ({ type: 'state' } & RemoteState);
