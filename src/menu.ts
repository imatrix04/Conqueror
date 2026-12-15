import { connect, type Connection } from './net/client';
import { DEFAULT_PORT, MAX_NAME } from './net/protocol';
import { setupSettingsPage } from './settingsPage';

declare global {
  interface Window {
    /** Présent seulement dans l'application (electron/preload.cjs). */
    conqueror?: {
      host(seed: number): Promise<{ port: number; addresses: string[] } | { error: string }>;
    };
  }
}

export interface Session {
  name: string;
  seed: number;
  /** Absente en solo. */
  connection?: Connection;
  /** Adresses à donner aux amis, pour l'hôte. */
  invite?: string[];
}

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** `?seed=123` dans l'adresse rejoue une carte ; sinon elle est tirée au sort. */
const newSeed = () => Number(new URLSearchParams(location.search).get('seed')) || 1 + Math.floor(Math.random() * 999999);

/** Affiche le menu et attend que le joueur héberge ou rejoigne une partie. */
export function showMenu(): Promise<Session> {
  const menu = element('#menu');
  const name = element<HTMLInputElement>('#name');
  const address = element<HTMLInputElement>('#address');
  const host = element<HTMLButtonElement>('#host');
  const join = element<HTMLButtonElement>('#join');
  const solo = element<HTMLButtonElement>('#solo');
  const error = element('#error');

  setupSettingsPage();
  name.maxLength = MAX_NAME;
  name.value = localStorage.getItem('name') ?? '';
  // Page servie par l'hôte : son adresse est déjà connue.
  const servedByHost = !import.meta.env.DEV && location.protocol === 'http:';
  address.value = servedByHost ? location.host : (localStorage.getItem('address') ?? '');

  host.hidden = !window.conqueror;
  // Sans l'application, le développement garde un moyen de jouer seul.
  solo.hidden = !import.meta.env.DEV || Boolean(window.conqueror);
  menu.hidden = false;
  (name.value && servedByHost ? join : name).focus();

  return new Promise((resolve) => {
    const attempt = (start: () => Promise<Session>) => async () => {
      const chosen = name.value.trim();
      if (!chosen) {
        error.textContent = 'Saisis ton nom de joueur.';
        name.focus();
        return;
      }
      localStorage.setItem('name', chosen);
      error.textContent = '';
      for (const button of [host, join, solo]) button.disabled = true;
      try {
        const session = await start();
        menu.hidden = true;
        resolve(session);
      } catch (reason) {
        error.textContent = reason instanceof Error ? reason.message : String(reason);
        for (const button of [host, join, solo]) button.disabled = false;
      }
    };

    const session = (connection: Connection, invite?: string[]): Session => ({
      name: connection.welcome.name,
      seed: connection.welcome.seed,
      connection,
      invite,
    });

    host.onclick = attempt(async () => {
      const result = await window.conqueror!.host(newSeed());
      if ('error' in result) throw new Error(result.error);
      const invite = result.addresses.map((ip) => (result.port === DEFAULT_PORT ? ip : `${ip}:${result.port}`));
      return session(await connect(`localhost:${result.port}`, name.value.trim()), invite);
    });

    element<HTMLFormElement>('#join-form').onsubmit = (event) => {
      event.preventDefault();
      void attempt(async () => {
        if (!address.value.trim()) throw new Error("Saisis l'adresse donnée par l'hôte.");
        localStorage.setItem('address', address.value.trim());
        return session(await connect(address.value, name.value.trim()));
      })();
    };

    solo.onclick = attempt(async () => ({ name: name.value.trim(), seed: newSeed() }));
  });
}
