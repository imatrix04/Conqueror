// La liste des joueurs, et les demandes de coop : proposer, accepter, refuser, quitter.
import type { ClientMessage } from './net/protocol';

interface CoopOptions {
  name: string;
  me: number;
  /** Adresses à donner aux amis, pour l'hôte. */
  invite?: string[];
  others(): readonly { id: number; name: string }[];
  send(message: ClientMessage): void;
}

export interface Coop {
  partner(): number | undefined;
  /** La liste des paires de joueurs en coop, envoyée par le serveur. */
  setPairs(pairs: readonly [number, number][]): void;
  /** Un joueur nous propose la coop. */
  requested(from: number): void;
  /** Notre proposition a été refusée. */
  refused(by: number): void;
  refresh(): void;
}

export function createCoop({ name, me, invite, others, send }: CoopOptions): Coop {
  const roster = document.querySelector<HTMLElement>('#roster')!;
  const prompt = document.querySelector<HTMLElement>('#coop-request')!;
  const question = document.querySelector<HTMLElement>('#coop-question')!;
  let pairs = new Map<number, number>();
  /** Propositions envoyées, en attente de réponse. */
  const asked = new Set<number>();
  /** Propositions reçues, traitées une à une. */
  const incoming: number[] = [];
  const nameOf = (id: number) => others().find((o) => o.id === id)?.name;

  const element = (tag: string, text: string, className = '') =>
    Object.assign(document.createElement(tag), { textContent: text, className });
  const button = (label: string, action: () => void) => {
    const result = element('button', label) as HTMLButtonElement;
    result.type = 'button';
    result.onclick = () => {
      // Le clavier reste au jeu.
      result.blur();
      action();
    };
    return result;
  };

  const showPrompt = () => {
    while (incoming.length > 0 && !nameOf(incoming[0])) incoming.shift();
    prompt.hidden = incoming.length === 0;
    if (incoming.length > 0) question.textContent = `${nameOf(incoming[0])} propose de jouer en coop avec toi.`;
  };
  const answer = (accept: boolean) => {
    const from = incoming.shift();
    if (from !== undefined) send({ type: 'coop-answer', from, accept });
    showPrompt();
  };
  document.querySelector<HTMLButtonElement>('#coop-accept')!.onclick = () => answer(true);
  document.querySelector<HTMLButtonElement>('#coop-refuse')!.onclick = () => answer(false);

  const refresh = () => {
    const mine = pairs.get(me);
    const lines = [element('div', name)];
    for (const { id, name: other } of others()) {
      const line = element('div', other);
      if (id === mine) line.append(element('span', ' · en coop'), button('Quitter', () => send({ type: 'coop-leave' })));
      else if (asked.has(id)) line.append(element('span', ' · demande envoyée'));
      else if (mine === undefined && !pairs.has(id)) {
        line.append(
          button('Proposer la coop', () => {
            asked.add(id);
            send({ type: 'coop-request', to: id });
            refresh();
          }),
        );
      }
      lines.push(line);
    }
    // Un partenaire parti reste partenaire : on doit pouvoir s'en séparer.
    if (mine !== undefined && !nameOf(mine)) {
      const line = element('div', 'Partenaire absent');
      line.append(button('Quitter', () => send({ type: 'coop-leave' })));
      lines.push(line);
    }
    roster.replaceChildren(...lines);
    if (invite) {
      roster.append(
        element('div', invite.length ? 'Adresse à donner à tes amis :' : 'Aucun réseau détecté.', 'title'),
        ...invite.map((address) => element('div', address, 'address')),
      );
    }
    roster.hidden = false;
    showPrompt();
  };

  return {
    partner: () => pairs.get(me),
    setPairs(next) {
      pairs = new Map(next.flatMap(([a, b]): [number, number][] => [[a, b], [b, a]]));
      if (pairs.has(me)) {
        asked.clear();
        incoming.length = 0;
      }
      refresh();
    },
    requested(from) {
      if (!incoming.includes(from)) incoming.push(from);
      showPrompt();
    },
    refused(by) {
      asked.delete(by);
      refresh();
    },
    refresh,
  };
}
