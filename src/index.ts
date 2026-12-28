import { Channel, type ChannelSubscription } from './Channel';
import NativeNodejsMobile, { type Spec } from './NativeNodejsMobile';

export type { ChannelListener, ChannelSubscription } from './Channel';
export type { Channel } from './Channel';

export interface StartupOptions {
  /**
   * Android only. Shows the output of Node.js in logcat.
   * @default true
   */
  redirectOutputToLogcat?: boolean;
  /**
   * Arguments for the script. They start at `process.argv[2]`, or at
   * `process.argv[1]` with `startWithScript`, because there is no file name.
   */
  args?: readonly string[];
  /** Environment variables, set before Node.js starts. */
  env?: Readonly<Record<string, string>>;
}

export type ExitListener = (code: number) => void;

const EVENTS_CHANNEL = '_EVENTS_';

const exitListeners = new Set<ExitListener>();

function requireNative(): Spec {
  if (!NativeNodejsMobile) {
    throw new Error(
      'nodejs-mobile-react-native-reborn: the native module was not found. ' +
        'Rebuild the app after installing the package (on iOS run "pod install" first) ' +
        'and make sure that the New Architecture is enabled. Expo Go is not supported, ' +
        'use a development build.'
    );
  }
  return NativeNodejsMobile;
}

/** Exchanges events with the Node.js project. */
export const channel = new Channel((data) =>
  requireNative().sendMessage(EVENTS_CHANNEL, data)
);

if (NativeNodejsMobile) {
  NativeNodejsMobile.onMessage(({ data }) => channel.receive(data));
  NativeNodejsMobile.onExit(({ code }) => {
    exitListeners.forEach((listener) => listener(code));
  });
  NativeNodejsMobile.attach();
}

async function launch(
  entry: string,
  isSource: boolean,
  options: StartupOptions = {},
  leadingArgs: readonly string[] = []
): Promise<void> {
  const { args = [], env = {}, redirectOutputToLogcat = true } = options;
  await requireNative().start(
    entry,
    isSource,
    [...leadingArgs, ...args].map(String),
    Object.entries(env).map(([name, value]) => `${name}=${value}`),
    redirectOutputToLogcat
  );
}

/**
 * Starts Node.js with a file of the `nodejs-assets/nodejs-project` directory.
 *
 * Node.js runs once per app process. Calling this again while it is running
 * does nothing, which also makes it safe across JavaScript reloads.
 */
export async function start(
  scriptFileName: string,
  options?: StartupOptions
): Promise<void> {
  if (typeof scriptFileName !== 'string' || scriptFileName === '') {
    throw new TypeError(
      'start() expects the file name of a script, for example start("main.js")'
    );
  }
  await launch(scriptFileName, false, options);
}

/**
 * Starts Node.js with a script file followed by arguments separated by spaces.
 * Use the `args` option of `start` for arguments that contain spaces.
 */
export async function startWithArgs(
  command: string,
  options?: StartupOptions
): Promise<void> {
  const [script, ...args] =
    typeof command === 'string' ? command.trim().split(/\s+/) : [];
  if (!script) {
    throw new TypeError(
      'startWithArgs() expects a script and its arguments, for example startWithArgs("main.js --verbose")'
    );
  }
  await launch(script, false, options, args);
}

/** Starts Node.js with JavaScript source code instead of a file. */
export async function startWithScript(
  source: string,
  options?: StartupOptions
): Promise<void> {
  if (typeof source !== 'string') {
    throw new TypeError('startWithScript() expects JavaScript source code');
  }
  await launch(source, true, options);
}

/** Whether Node.js is currently running. */
export function isRunning(): boolean {
  return NativeNodejsMobile?.isRunning() ?? false;
}

/**
 * Called when Node.js ends, for example after `process.exit()` or an uncaught
 * exception. The app keeps running, but Node.js cannot be started again until
 * the app process restarts.
 */
export function addExitListener(listener: ExitListener): ChannelSubscription {
  exitListeners.add(listener);
  return {
    remove: () => {
      exitListeners.delete(listener);
    },
  };
}

const nodejs = {
  start,
  startWithArgs,
  startWithScript,
  isRunning,
  addExitListener,
  channel,
};

export default nodejs;
