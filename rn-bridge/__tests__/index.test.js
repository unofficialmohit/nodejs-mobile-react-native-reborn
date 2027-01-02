'use strict';

const { once } = require('node:events');
const http = require('node:http');
const net = require('node:net');

const { encode, decode } = require('../codec');

const mockFlushCompileCache = jest.fn();
jest.mock('node:module', () => ({
  flushCompileCache: mockFlushCompileCache,
}));

function load() {
  const native = {
    sendMessage: jest.fn(),
    setListener: jest.fn(),
    getDataDir: jest.fn(() => '/data'),
  };
  process._linkedBinding = jest.fn(() => native);
  let bridge;
  jest.isolateModules(() => {
    bridge = require('../index');
  });
  const deliver = native.setListener.mock.calls[0][0];
  return { native, bridge, deliver };
}

describe('rn-bridge', () => {
  it('announces that it is ready after it listens', () => {
    const { native } = load();
    expect(native.sendMessage).toHaveBeenCalledWith(
      '_SYSTEM_',
      'ready-for-app-events'
    );
    expect(native.setListener.mock.invocationCallOrder[0]).toBeLessThan(
      native.sendMessage.mock.invocationCallOrder[0]
    );
  });

  it('sends events and messages', () => {
    const { native, bridge } = load();
    bridge.channel.post('sum', 1, 2n);
    bridge.channel.send('hi');
    const sent = native.sendMessage.mock.calls.slice(1);
    expect(sent.map(([name]) => name)).toEqual(['_EVENTS_', '_EVENTS_']);
    expect(decode(sent[0][1])).toEqual(['sum', 1, 2n]);
    expect(decode(sent[1][1])).toEqual(['message', 'hi']);
  });

  it('delivers events with all arguments', () => {
    const { bridge, deliver } = load();
    const listener = jest.fn();
    bridge.channel.on('sum', listener);
    deliver('_EVENTS_', encode('sum', [1, { a: 2n }]));
    expect(listener).toHaveBeenCalledWith(1, { a: 2n });
  });

  it('does not expose emit', () => {
    const { bridge } = load();
    expect(bridge.channel.emit).toBeUndefined();
    expect(bridge.app.emit).toBeUndefined();
  });

  it('releases a pause once every listener has released it', () => {
    const { native, bridge, deliver } = load();
    const locks = [];
    bridge.app.on('pause', (lock) => locks.push(lock));
    bridge.app.on('pause', (lock) => locks.push(lock));
    native.sendMessage.mockClear();

    deliver('_SYSTEM_', 'pause|42');
    locks[0].release();
    expect(native.sendMessage).not.toHaveBeenCalled();
    locks[1].release();
    locks[1].release();
    expect(native.sendMessage.mock.calls).toEqual([
      ['_SYSTEM_', 'release-pause-event|42'],
    ]);
  });

  it('releases a pause right away without listeners', () => {
    const { native, deliver } = load();
    native.sendMessage.mockClear();
    deliver('_SYSTEM_', 'pause|7');
    expect(native.sendMessage).toHaveBeenCalledWith(
      '_SYSTEM_',
      'release-pause-event|7'
    );
  });

  it('keeps compiled code before the app may be suspended', () => {
    const { native, bridge, deliver } = load();
    mockFlushCompileCache.mockClear();
    native.sendMessage.mockClear();
    bridge.app.on('pause', (lock) => lock.release());
    deliver('_SYSTEM_', 'pause|1');
    expect(mockFlushCompileCache).toHaveBeenCalledTimes(1);
    expect(mockFlushCompileCache.mock.invocationCallOrder[0]).toBeLessThan(
      native.sendMessage.mock.invocationCallOrder[0]
    );
    deliver('_SYSTEM_', 'resume');
    expect(mockFlushCompileCache).toHaveBeenCalledTimes(1);
  });

  it('reports resume and the data directory', () => {
    const { bridge, deliver } = load();
    const listener = jest.fn();
    bridge.app.on('resume', listener);
    deliver('_SYSTEM_', 'resume');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(bridge.app.datadir()).toBe('/data');
  });
});

describe('keepListening', () => {
  const servers = [];
  const clients = [];

  async function listen(...args) {
    const server = http.createServer((_request, response) =>
      response.end('hello')
    );
    servers.push(server);
    await once(server.listen(...args), 'listening');
    return server;
  }

  async function ask(port, host = '127.0.0.1') {
    const response = await fetch(`http://${host}:${port}`, {
      headers: { connection: 'close' },
    });
    return await response.text();
  }

  function connect(port) {
    const client = net.connect(port, '127.0.0.1');
    clients.push(client);
    return client;
  }

  /** Does what iOS does: the port is gone, and the server does not know it. */
  function losePort(server) {
    server._handle.close();
    expect(server.listening).toBe(true);
  }

  /** Long enough for a check that finds nothing to do. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

  function setup() {
    const { bridge, deliver } = load();
    return { ...bridge, resume: () => deliver('_SYSTEM_', 'resume') };
  }

  afterEach(async () => {
    jest.restoreAllMocks();
    clients.splice(0).forEach((client) => client.destroy());
    for (const server of servers.splice(0)) {
      server.removeAllListeners('error');
      server.close();
    }
  });

  it.each([
    ['one address', '127.0.0.1', '127.0.0.1'],
    ['all IPv4 addresses', '0.0.0.0', '127.0.0.1'],
    ['all addresses', undefined, '127.0.0.1'],
  ])('opens a lost port of %s again', async (_name, host, client) => {
    const { keepListening, resume } = setup();
    const server = await listen(0, host);
    keepListening(server);
    const before = server.address();

    // Twice, because it has to go on after the first time.
    for (let i = 0; i < 2; i++) {
      losePort(server);
      await expect(ask(before.port, client)).rejects.toThrow();
      resume();
      await once(server, 'listening');
      expect(server.address()).toEqual(before);
      expect(await ask(before.port, client)).toBe('hello');
    }
  });

  it('can be called before the server listens', async () => {
    const { keepListening, resume } = setup();
    const server = http.createServer((_request, response) =>
      response.end('hello')
    );
    servers.push(server);
    keepListening(server);
    resume();
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const { port } = server.address();
    losePort(server);
    resume();
    await once(server, 'listening');
    expect(await ask(port)).toBe('hello');
  });

  it('opens the port again if connecting takes too long', async () => {
    const { keepListening, resume } = setup();
    const server = await listen(0, '127.0.0.1');
    keepListening(server);
    const { port } = server.address();
    // A socket that never connects.
    jest.spyOn(net, 'connect').mockReturnValueOnce(new net.Socket());
    const startedAt = Date.now();
    resume();
    await once(server, 'listening');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(990);
    expect(await ask(port)).toBe('hello');
  });

  it('leaves a server alone that works', async () => {
    const { keepListening, resume } = setup();
    const server = await listen(0, '127.0.0.1');
    keepListening(server);
    const close = jest.spyOn(server, 'close');
    const connected = once(server, 'connection');
    resume();
    await connected;
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('keeps going while an old connection stays open', async () => {
    const { app, keepListening, resume } = setup();
    const server = net.createServer((socket) => socket.write('hello'));
    servers.push(server);
    await once(server.listen(0, '127.0.0.1'), 'listening');
    keepListening(server);
    const { port } = server.address();
    const old = connect(port);
    await once(old, 'data');

    losePort(server);
    resume();
    await once(server, 'listening');
    expect(String(await once(connect(port), 'data'))).toBe('hello');
    expect(old.destroyed).toBe(false);
    expect(app.listenerCount('resume')).toBe(1);
  });

  it('checks once at a time', async () => {
    const { keepListening, resume } = setup();
    const server = await listen(0, '127.0.0.1');
    keepListening(server);
    const attempts = jest.spyOn(net, 'connect');
    losePort(server);
    resume();
    resume();
    await once(server, 'listening');
    await settle();
    expect(attempts).toHaveBeenCalledTimes(1);
  });

  it('does not open a server that the project closed', async () => {
    const { app, keepListening, resume } = setup();
    const server = await listen(0, '127.0.0.1');
    keepListening(server);
    expect(app.listenerCount('resume')).toBe(1);

    // During the check.
    resume();
    await once(server.close(), 'close');
    await settle();
    expect(server.listening).toBe(false);

    // And before it.
    expect(app.listenerCount('resume')).toBe(0);
    resume();
    await settle();
    expect(server.listening).toBe(false);
  });

  it('reports with an error event that the port is taken', async () => {
    const { keepListening, resume } = setup();
    const server = await listen(0, '127.0.0.1');
    keepListening(server);
    const { port } = server.address();
    losePort(server);
    // It accepts no connection in time, as if it belonged to another app.
    const other = await listen(port, '127.0.0.1');
    jest.spyOn(net, 'connect').mockReturnValueOnce(new net.Socket());
    resume();
    const [error] = await once(server, 'error');
    expect(error.code).toBe('EADDRINUSE');
    expect(other.listening).toBe(true);
  });
});
