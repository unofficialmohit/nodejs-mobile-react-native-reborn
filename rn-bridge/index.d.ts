import type { EventEmitter } from 'node:events';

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
