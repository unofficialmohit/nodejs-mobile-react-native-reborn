import type { EventEmitter } from 'node:events';
import type { Server } from 'node:net';

/** Any value that JSON can represent, plus BigInt. */
export type ChannelListener = (...args: any[]) => void;

export interface PauseLock {
  /** Signals that the listener is done, so that the app may be suspended. */
  release(): void;
}

export interface EventChannel extends Omit<EventEmitter, 'emit'> {
  /** Sends an event with any number of arguments to React Native. */
  post(event: string, ...args: unknown[]): void;
  /** Sends a `message` event to React Native. */
  send(...args: unknown[]): void;
}

export interface SystemChannel extends Omit<EventEmitter, 'emit' | 'on'> {
  on(event: 'pause', listener: (lock: PauseLock) => void): this;
  on(event: 'resume', listener: () => void): this;
  /** A writable directory for persistent data. */
  datadir(): string;
}

export const app: SystemChannel;
export const channel: EventChannel;

/**
 * Keeps a server reachable after the phone was locked. iOS takes its port away when
 * that happens while the app is in the background, and Node.js does not notice.
 *
 * Whenever the app comes back, this connects to the server. If that fails or takes
 * longer than a second, it closes the server and listens again on the same port and
 * host. The server then emits `listening` again, or `error` if that did not work.
 *
 * Call it once per server, before or after `listen`. Works with the servers of
 * `node:net`, `node:http`, `node:https`, `node:http2` and everything based on them.
 */
export function keepListening(server: Server): void;
