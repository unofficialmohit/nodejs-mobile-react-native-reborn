'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PRELOAD = path.join(__dirname, '..', 'preload.js');

describe('preload', () => {
  let directory;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'preload-'));
  });

  afterEach(() => fs.rmSync(directory, { recursive: true }));

  /** Runs a script after preload.js, in the Node.js of this computer. */
  function run(script) {
    const before = path.join(directory, 'before.js');
    // Stands in for the app, and makes the timer of preload.js visible.
    fs.writeFileSync(
      before,
      `process._linkedBinding = () => ({ exit: () => {} });
      const { setTimeout } = globalThis;
      globalThis.timers = [];
      globalThis.setTimeout = (callback, delay) => {
        const timer = setTimeout(callback, delay);
        timers.push({ callback, delay, timer });
        return timer;
      };`
    );
    const main = path.join(directory, 'main.js');
    fs.writeFileSync(main, script);
    return execFileSync(process.execPath, ['-r', before, '-r', PRELOAD, main], {
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_COMPILE_CACHE: path.join(directory, 'cache'),
      },
    });
  }

  it('writes the compile cache a few seconds after the start', () => {
    const output = run(`
      const fs = require('node:fs');
      const { getCompileCacheDir } = require('node:module');
      const count = () => fs.readdirSync(getCompileCacheDir()).length;
      const [{ callback, delay, timer }] = timers;
      const before = count();
      callback();
      console.log(JSON.stringify([delay, timer.hasRef(), before, count() > 0]));
    `);
    expect(JSON.parse(output)).toEqual([5000, false, 0, true]);
  });
});
