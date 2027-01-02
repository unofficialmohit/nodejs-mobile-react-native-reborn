'use strict';

const { EventEmitter } = require('node:events');
const { flushCompileCache } = require('node:module');
const { isMainThread } = require('node:worker_threads');
const { encode, decode } = require('./codec');

const native = process._linkedBinding('rn_bridge');

const EVENTS_CHANNEL = '_EVENTS_';
const SYSTEM_CHANNEL = '_SYSTEM_';

/** How long a server may take to accept a connection, in milliseconds. */
const CONNECT_TIMEOUT = 1000;

/** Where to reach a server that listens on all addresses. */
const LOOPBACK = { '0.0.0.0': '127.0.0.1', '::': '::1' };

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

/**
 * iOS takes the ports of an app away when the phone is locked while the app is in
 * the background. Node.js is not told, so the server looks fine, but nobody can
 * connect. This tries it whenever the app comes back, and opens the port again.
 */
function keepListening(server) {
  // Not at the top, because most projects have no server and start faster without.
  const net = require('node:net');
  let port;
  let host;
  let attempt;

  const finish = (isReachable) => {
    attempt.destroy();
    attempt = undefined;
    // The project may have closed the server in the meantime.
    if (!isReachable && server.listening) {
      server.close();
      server.listen(port, host);
    }
  };

  const check = () => {
    if (attempt || !server.listening) {
      return;
    }
    attempt = net.connect(port, LOOPBACK[host] ?? host);
    attempt.once('connect', () => finish(true));
    attempt.once('error', () => finish(false));
    attempt.setTimeout(CONNECT_TIMEOUT, () => finish(false));
  };

  const watch = () => {
    // Asked now, because a server that lost its port may not know it anymore.
    ({ port, address: host } = server.address());
    app.off('resume', check).on('resume', check);
  };

  server.on('listening', watch);
  server.on('close', () => app.off('resume', check));
  if (server.listening) {
    watch();
  }
}

// Worker threads can send messages. Only the main thread receives them.
if (isMainThread) {
  native.setListener((name, data) => {
    (name === SYSTEM_CHANNEL ? app : channel).receive(data);
  });
  native.sendMessage(SYSTEM_CHANNEL, 'ready-for-app-events');
}

module.exports = { app, channel, keepListening };
