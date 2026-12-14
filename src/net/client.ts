import { DEFAULT_PORT, PROTOCOL, type ClientMessage, type ServerMessage, type Welcome } from './protocol';

export interface Connection {
  welcome: Welcome;
  send(message: ClientMessage): void;
  /** Reçoit les messages suivants, y compris ceux arrivés entre-temps. */
  listen(onMessage: (message: ServerMessage) => void, onLost: () => void): void;
}

/** « 192.168.1.12 » ou « 192.168.1.12:7777 », avec ou sans « http:// ». */
export function serverUrl(address: string): string {
  const host = address.trim().replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  return `ws://${/:\d+$/.test(host) ? host : `${host}:${DEFAULT_PORT}`}`;
}

export function connect(address: string, name: string, timeout = 6000): Promise<Connection> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(serverUrl(address));
    const pending: ServerMessage[] = [];
    let onMessage: (message: ServerMessage) => void = (message) => pending.push(message);
    let onLost: (() => void) | undefined;
    let closed = false;

    const fail = (reason: string) => {
      clearTimeout(timer);
      socket.close();
      reject(new Error(reason));
    };
    const unreachable = "Partie introuvable à cette adresse. Vérifie que l'hôte a lancé la partie et que son pare-feu l'autorise.";
    const timer = setTimeout(() => fail(unreachable), timeout);
    const send = (message: ClientMessage) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };

    socket.addEventListener('open', () => send({ type: 'hello', protocol: PROTOCOL, name }));
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === 'error') fail(message.message);
      else if (message.type !== 'welcome') onMessage(message);
      else {
        clearTimeout(timer);
        resolve({
          welcome: message,
          send,
          listen(receive, lost) {
            onMessage = receive;
            onLost = lost;
            pending.splice(0).forEach(receive);
            if (closed) lost();
          },
        });
      }
    });
    socket.addEventListener('close', () => {
      closed = true;
      // Sans effet si la connexion avait réussi.
      fail(unreachable);
      onLost?.();
    });
  });
}
