'use strict';

/**
 * Runs the self-test of the example app in an emulator or simulator and shows
 * its results. Needs a release build of the app.
 *
 * Usage: node tools/self-test.js android <file.apk>
 *        node tools/self-test.js ios <directory.app>
 *
 * Android uses the connected device. iOS uses the simulator in the environment
 * variable SIMULATOR, or creates one and deletes it afterwards.
 */
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const readline = require('node:readline');

const APP_ID = 'nodejsmobilereactnativereborn.example';

/** How long the app may take for a single check, in milliseconds. */
const PATIENCE = 3 * 60_000;

function run(command, ...args) {
  return execFileSync(command, args, { encoding: 'utf8' });
}

const android = {
  prepare() {
    run('adb', 'logcat', '-c');
    return () => {};
  },
  watch: () => ['adb', 'logcat', '-v', 'brief'],
  // Messages of the app and of Node.js, and the reason if Android ends the app.
  isInteresting: (line) =>
    /^\w\/(ReactNativeJS|NODEJS-MOBILE|NodejsMobile|AndroidRuntime|DEBUG|libc) *\(/.test(
      line
    ),
  start(app) {
    run('adb', 'install', '-r', app);
    run('adb', 'shell', 'am', 'start', '-W', '-n', `${APP_ID}/.MainActivity`);
  },
  stop: () => run('adb', 'shell', 'am', 'force-stop', APP_ID),
};

let simulator = process.env.SIMULATOR;

const ios = {
  prepare() {
    let cleanUp = () => {};
    if (!simulator) {
      const { runtimes } = JSON.parse(
        run('xcrun', 'simctl', 'list', '-j', 'runtimes', 'available')
      );
      const [newest] = runtimes
        .filter(({ platform }) => platform === 'iOS')
        .sort((a, b) =>
          b.version.localeCompare(a.version, 'en', { numeric: true })
        );
      const phone = newest.supportedDeviceTypes.find(
        ({ productFamily }) => productFamily === 'iPhone'
      );
      simulator = run(
        'xcrun',
        'simctl',
        'create',
        'nodejs-mobile-self-test',
        phone.identifier,
        newest.identifier
      ).trim();
      cleanUp = () => run('xcrun', 'simctl', 'delete', simulator);
    }
    try {
      run('xcrun', 'simctl', 'bootstatus', simulator, '-b');
    } catch (error) {
      cleanUp();
      throw error;
    }
    return cleanUp;
  },
  watch: () => [
    ...['xcrun', 'simctl', 'spawn', simulator, 'log', 'stream'],
    ...['--level', 'debug', '--style', 'compact', '--predicate'],
    'subsystem == "com.facebook.react.log"',
  ],
  isInteresting: () => true,
  start(app) {
    run('xcrun', 'simctl', 'install', simulator, app);
    run('xcrun', 'simctl', 'launch', simulator, APP_ID);
  },
  stop: () => run('xcrun', 'simctl', 'terminate', simulator, APP_ID),
};

/**
 * `results` resolves with the number of checks that passed and failed. It rejects
 * if nothing arrives for too long. `expectMore` starts that time again.
 */
function readResults(log, isInteresting) {
  let expectMore;
  const results = new Promise((resolve, reject) => {
    let timer;
    expectMore = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => reject(new Error('The app stopped reporting results')),
        PATIENCE
      );
    };
    expectMore();
    log.once('error', reject);
    log.once('exit', () => reject(new Error('The log of the device ended')));
    readline.createInterface({ input: log.stdout }).on('line', (line) => {
      if (isInteresting(line)) {
        console.log(line);
      }
      if (line.includes('SELF-TEST')) {
        expectMore();
      }
      const end = line.match(/SELF-TEST DONE (\d+) passed, (\d+) failed/);
      if (end) {
        clearTimeout(timer);
        resolve({ passed: Number(end[1]), failed: Number(end[2]) });
      }
    });
  });
  return { results, expectMore };
}

async function selfTest(platform, app) {
  const cleanUp = platform.prepare();
  const [command, ...args] = platform.watch();
  const log = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const firstOutput = once(log.stdout, 'data');
    const { results, expectMore } = readResults(log, platform.isInteresting);
    // Reported below, also if the app cannot be started.
    results.catch(() => {});
    // The log of a simulator has only what happens after it was opened, and
    // opening it can take longer than the whole self-test.
    await Promise.race([firstOutput, results]);
    platform.start(app);
    // Opening the log and installing the app do not count.
    expectMore();
    const { passed, failed } = await results;
    platform.stop();
    if (failed > 0 || passed === 0) {
      throw new Error(`${failed} checks failed`);
    }
    console.log(`All ${passed} checks passed`);
  } finally {
    log.removeAllListeners('exit');
    log.kill();
    cleanUp();
  }
}

if (require.main === module) {
  const [name, app] = process.argv.slice(2);
  const platform = { android, ios }[name];
  if (!platform || !app) {
    console.error('Usage: node tools/self-test.js <android|ios> <app>');
    process.exit(1);
  }
  selfTest(platform, app).then(
    () => process.exit(),
    (error) => {
      console.error(`error: ${error.message}`);
      process.exit(1);
    }
  );
}
