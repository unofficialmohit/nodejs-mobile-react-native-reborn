import { decode, encode } from './codec';

// Messages are untyped JSON, so listeners decide what they expect to receive.
export type ChannelListener = (...args: any[]) => void;

export interface ChannelSubscription {
  /** Removes this listener. Safe to call more than once. */
  remove(): void;
}

type Registration = {
  listener: ChannelListener;
  context: unknown;
  once: boolean;
};

/** Exchanges events with the `rn-bridge` module on the Node.js side. */
export class Channel {
  readonly #send: (data: string) => void;
  readonly #registrations = new Map<string, readonly Registration[]>();

  constructor(send: (data: string) => void) {
    this.#send = send;
  }

  /** Listens to an event sent from Node.js. */
  addListener(
    event: string,
    listener: ChannelListener,
    context?: unknown
  ): ChannelSubscription {
    return this.#add(event, { listener, context, once: false });
  }

  /** Alias of `addListener`. */
  on(
    event: string,
    listener: ChannelListener,
    context?: unknown
  ): ChannelSubscription {
    return this.addListener(event, listener, context);
  }

  /** Listens to the next occurrence of an event only. */
  once(
    event: string,
    listener: ChannelListener,
    context?: unknown
  ): ChannelSubscription {
    return this.#add(event, { listener, context, once: true });
  }

  /** Removes a listener. Without `context`, matches the listener in any context. */
  removeListener(
    event: string,
    listener: ChannelListener,
    context?: unknown
  ): void {
    this.#filter(
      event,
      (item) =>
        item.listener !== listener ||
        (context !== undefined && item.context !== context)
    );
  }

  /** Alias of `removeListener`. */
  off(event: string, listener: ChannelListener, context?: unknown): void {
    this.removeListener(event, listener, context);
  }

  /** Removes all listeners of one event, or of every event. */
  removeAllListeners(event?: string): void {
    if (event === undefined) {
      this.#registrations.clear();
    } else {
      this.#registrations.delete(event);
    }
  }

  listenerCount(event: string): number {
    return this.#registrations.get(event)?.length ?? 0;
  }

  /** Sends an event with any number of arguments to Node.js. */
  post(event: string, ...args: unknown[]): void {
    this.#send(encode(event, args));
  }

  /** Sends a `message` event to Node.js. */
  send(...args: unknown[]): void {
    this.post('message', ...args);
  }

  /** @internal Delivers a message that arrived from Node.js. */
  receive(data: string): void {
    const [event, ...args] = decode(data);
    for (const item of this.#registrations.get(event) ?? []) {
      if (item.once) {
        this.#filter(event, (other) => other !== item);
      }
      try {
        item.listener.apply(item.context, args);
      } catch (error) {
        // One failing listener must not stop the others. Rethrowing from a task
        // of its own still reports the error as uncaught.
        setTimeout(() => {
          throw error;
        }, 0);
      }
    }
  }

  #add(event: string, registration: Registration): ChannelSubscription {
    if (typeof registration.listener !== 'function') {
      throw new TypeError('The listener must be a function');
    }
    const existing = this.#registrations.get(event) ?? [];
    this.#registrations.set(event, [...existing, registration]);
    return {
      remove: () => this.#filter(event, (item) => item !== registration),
    };
  }

  #filter(event: string, keep: (item: Registration) => boolean): void {
    const remaining = this.#registrations.get(event)?.filter(keep);
    if (remaining?.length) {
      this.#registrations.set(event, remaining);
    } else {
      this.#registrations.delete(event);
    }
  }
}
