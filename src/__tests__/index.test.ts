type Handler = (value: any) => void;

jest.mock('../NativeNodejsMobile', () => ({
  __esModule: true,
  default: {
    start: jest.fn(() => Promise.resolve()),
    attach: jest.fn(),
    sendMessage: jest.fn(),
    isRunning: jest.fn(() => true),
    onMessage: jest.fn(),
    onExit: jest.fn(),
  },
}));

import nodejs from '../index';
import NativeNodejsMobile from '../NativeNodejsMobile';

const mockNative = NativeNodejsMobile as unknown as Record<
  'start' | 'attach' | 'sendMessage' | 'isRunning' | 'onMessage' | 'onExit',
  jest.Mock
>;
const mockHandlers: Record<'message' | 'exit', Handler> = {
  message: mockNative.onMessage.mock.calls[0]![0],
  exit: mockNative.onExit.mock.calls[0]![0],
};

const receive = (event: string, ...args: unknown[]) =>
  mockHandlers.message({
    channel: '_EVENTS_',
    data: JSON.stringify([event, ...args]),
  });

beforeEach(() => {
  mockNative.start.mockClear();
  mockNative.sendMessage.mockClear();
  nodejs.channel.removeAllListeners();
});

describe('startup', () => {
  it('subscribes before it attaches', () => {
    const order = (fn: jest.Mock) => fn.mock.invocationCallOrder[0]!;
    expect(order(mockNative.onMessage)).toBeLessThan(order(mockNative.attach));
    expect(order(mockNative.onExit)).toBeLessThan(order(mockNative.attach));
  });

  it('starts a file', async () => {
    await nodejs.start('main.js');
    expect(mockNative.start).toHaveBeenCalledWith(
      'main.js',
      false,
      [],
      [],
      true
    );
  });

  it('passes arguments, environment and output options', async () => {
    await nodejs.start('main.js', {
      args: ['--name', 'with space'],
      env: { A: '1', B: 'x=y' },
      redirectOutputToLogcat: false,
    });
    expect(mockNative.start).toHaveBeenCalledWith(
      'main.js',
      false,
      ['--name', 'with space'],
      ['A=1', 'B=x=y'],
      false
    );
  });

  it('splits a command', async () => {
    await nodejs.startWithArgs(' main.js  --a b ');
    expect(mockNative.start).toHaveBeenCalledWith(
      'main.js',
      false,
      ['--a', 'b'],
      [],
      true
    );
  });

  it('starts source code', async () => {
    await nodejs.startWithScript('1 + 1');
    expect(mockNative.start).toHaveBeenCalledWith('1 + 1', true, [], [], true);
  });

  it('rejects invalid input', async () => {
    await expect(nodejs.start(undefined as never)).rejects.toThrow(TypeError);
    await expect(nodejs.startWithArgs('  ')).rejects.toThrow(TypeError);
    await expect(nodejs.startWithScript(1 as never)).rejects.toThrow(TypeError);
    expect(mockNative.start).not.toHaveBeenCalled();
  });

  it('reports the end of Node.js', () => {
    const listener = jest.fn();
    const subscription = nodejs.addExitListener(listener);
    mockHandlers.exit({ code: 3 });
    subscription.remove();
    mockHandlers.exit({ code: 4 });
    expect(listener.mock.calls).toEqual([[3]]);
  });
});

describe('channel', () => {
  it('sends events and messages', () => {
    nodejs.channel.post('event', 1, { a: 2 });
    nodejs.channel.send('hello');
    expect(mockNative.sendMessage.mock.calls).toEqual([
      ['_EVENTS_', '["event",1,{"a":2}]'],
      ['_EVENTS_', '["message","hello"]'],
    ]);
  });

  it('delivers arguments and the context', () => {
    const context = { calls: [] as unknown[] };
    nodejs.channel.addListener(
      'event',
      function (this: typeof context, ...args) {
        this.calls.push(args);
      },
      context
    );
    receive('event', 1, 'two');
    expect(context.calls).toEqual([[1, 'two']]);
  });

  it('removes listeners by subscription and by function', () => {
    const first = jest.fn();
    const second = jest.fn();
    const subscription = nodejs.channel.addListener('event', first);
    nodejs.channel.on('event', second);
    expect(nodejs.channel.listenerCount('event')).toBe(2);

    subscription.remove();
    subscription.remove();
    receive('event');
    nodejs.channel.removeListener('event', second);
    receive('event');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(nodejs.channel.listenerCount('event')).toBe(0);
  });

  it('calls a once listener a single time', () => {
    const listener = jest.fn();
    nodejs.channel.once('event', listener);
    receive('event');
    receive('event');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps delivering when a listener throws', () => {
    jest.useFakeTimers();
    const listener = jest.fn();
    nodejs.channel.on('event', () => {
      throw new Error('broken');
    });
    nodejs.channel.on('event', listener);
    receive('event');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(() => jest.runAllTimers()).toThrow('broken');
    jest.useRealTimers();
  });
});
