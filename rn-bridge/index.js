'use strict';

const { EventEmitter } = require('node:events');
const { flushCompileCache } = require('node:module');
const { isMainThread } = require('node:worker_threads');
const { encode, decode } = require('./codec');

const native = process._linkedBinding('rn_bridge');

const EVENTS_CHANNEL = '_EVENTS_';
const SYSTEM_CHANNEL = '_SYSTEM_';

/** `emit` would suggest that events reach React Native, so it is hidden. */
class ChannelBase extends EventEmitter {
  constructor() {
    super();
    Object.defineProperty(this, 'emitLocal', { value: super.emit });
    Object.defineProperty(this, 'emit', { value: undefined });
  }
}

/** Exchanges events with `nodejs.channel` on the React Native side. */
class EventChannel extends ChannelBase {
  post(event, ...args) {
    native.sendMessage(EVENTS_CHANNEL, encode(event, args));
  }

  send(...args) {
    this.post('message', ...args);
  }

  receive(data) {
    this.emitLocal(...decode(data));
  }
}

/** Lets the app suspend once every `pause` listener has called `release`. */
class PauseLock {
  #pending;
  #onReleased;

  constructor(pending, onReleased) {
    this.#pending = pending;
    this.#onReleased = onReleased;
    this.#check();
  }

  release() {
    this.#pending--;
    this.#check();
  }

  #check() {
    if (this.#pending <= 0 && this.#onReleased) {
      const onReleased = this.#onReleased;
      this.#onReleased = null;
      onReleased();
    }
  }
}

/** Reports when the app goes to the background and comes back. */
class SystemChannel extends ChannelBase {
  datadir() {
    return native.getDataDir();
  }

  receive(data) {
    const [event, id] = data.split('|');
    if (event !== 'pause') {
      this.emitLocal(event);
      return;
    }
    // The system may end the app at any time from now on, without Node.js
    // noticing. This comes first, because the app is suspended after the release.
    flushCompileCache();
    const lock = new PauseLock(this.listenerCount('pause'), () =>
      native.sendMessage(SYSTEM_CHANNEL, `release-pause-event|${id}`)
    );
    this.emitLocal('pause', lock);
  }
}

const app = new SystemChannel();
const channel = new EventChannel();

// Worker threads can send messages. Only the main thread receives them.
if (isMainThread) {
  native.setListener((name, data) => {
    (name === SYSTEM_CHANNEL ? app : channel).receive(data);
  });
  native.sendMessage(SYSTEM_CHANNEL, 'ready-for-app-events');
}

module.exports = { app, channel };
