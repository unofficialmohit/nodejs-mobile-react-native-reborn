'use strict';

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
