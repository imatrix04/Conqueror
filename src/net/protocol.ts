// Messages échangés avec le serveur de partie (electron/server.cjs).
import type { PlayerState } from '../game/movement';
import type { Construction, Kind } from '../game/constructions';
import type { RoadPoint } from '../game/roads';
import type { Crop } from '../game/farming';
import type { Item, Stock } from '../game/stock';
import type { Job } from '../game/jobs';
import type { Needs } from '../game/needs';
import type { ResidentState } from '../village';

/** Doit rester égal à PROTOCOL dans electron/server.cjs. */
export const PROTOCOL = 13;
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
  /** Les paires de joueurs en coop. */
  coop: [number, number][];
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
  | { type: 'spent'; player: number; carried: number; stocks: [id: number, stock: Stock][] }
  | { type: 'stored'; id: number; stock: Stock; player: number; carried: number }
  /** Un joueur a changé la limite d'un objet dans un entrepôt. */
  | { type: 'limited'; id: number; limits: Stock }
  | { type: 'job'; id: number; resident: number; job: Job }
  /** Un nouvel habitant s'installe : l'état de toute la maison. */
  | { type: 'arrival'; id: number; needs: Needs[]; jobs: Job[] }
  | { type: 'residents'; states: ResidentState[] }
  /** L'heure du repas : l'état des habitants et le contenu des entrepôts entamés. */
  | { type: 'meal'; houses: { id: number; needs: Needs[]; jobs: Job[] }[]; stocks: [id: number, stock: Stock][] }
  | { type: 'sown'; id: number; crop: Crop }
  /** `amount` récolté ; `stocks` : les entrepôts où il a été rangé. */
  | { type: 'harvested'; id: number; player: number; crop: Crop; amount: number; stocks: [id: number, stock: Stock][] }
  | { type: 'coop'; pairs: [number, number][] }
  | { type: 'coop-request'; from: number }
  | { type: 'coop-refused'; by: number }
  | { type: 'moved'; id: number; points: RoadPoint[] }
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
  /** Fixe la limite d'un objet dans un entrepôt. */
  | { type: 'limit'; id: number; item: Item; value: number }
  | { type: 'job'; id: number; resident: number; job: Job }
  /** Ce qu'un de nos habitants vient de faire. `target` : arbre, entrepôt ou champ. */
  | { type: 'work'; id: number; resident: number; action: 'fell' | 'deliver' | 'sow' | 'harvest'; target: number; crop?: Crop }
  | { type: 'residents'; states: ResidentState[] }
  | { type: 'sow'; id: number; crop: Crop }
  | { type: 'harvest'; id: number }
  | { type: 'coop-request'; to: number }
  | { type: 'coop-answer'; from: number; accept: boolean }
  | { type: 'coop-leave' }
  | { type: 'move'; id: number; points: RoadPoint[] }
  | { type: 'erase'; id: number };
