'use strict';

/**
 * Runs before the project. Adapts three things that work differently when Node.js
 * is embedded in an app: ending the process, keeping compiled code for the next
 * start, and loading native addons.
 */
const fs = require('node:fs');
const { flushCompileCache } = require('node:module');
const path = require('node:path');
const { inspect } = require('node:util');
const { isMainThread } = require('node:worker_threads');

/** When most projects have loaded their modules, in milliseconds. */
const LOADED_AFTER = 5000;

const PROJECT_DIR = path.resolve(__dirname, '..', '..');

function endOnlyNode() {
  const native = process._linkedBinding('rn_bridge');

  // The original implementation calls exit(), which would end the whole app.
  process.reallyExit = (code) => native.exit(Number(code) || 0);

  process.on('uncaughtException', (error) => {
    if (process.listenerCount('uncaughtException') > 1) {
      return; // The project handles uncaught exceptions itself.
    }
    const text = error instanceof Error && error.stack;
    fs.writeSync(
      2,
      `${text ? inspect(error) : `Uncaught ${inspect(error)}`}\n`
    );
    process.exit(process.exitCode || 1);
  });
}

/**
 * Node.js writes its compile cache when it exits, but the system ends an app
 * without that. `index.js` also writes it when the app goes to the background.
 */
function keepCompiledCode() {
  setTimeout(flushCompileCache, LOADED_AFTER).unref();
}

function loadAddonsFromApp() {
  let entries;
  try {
    const manifest = path.join(PROJECT_DIR, 'nodejs-mobile-addons.json');
    entries = Object.entries(JSON.parse(fs.readFileSync(manifest, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return; // The project has no native addons.
    }
    throw error;
  }

  // Addons are packaged with the libraries of the app, where the system allows
  // code to be loaded from. Their original location only has a placeholder.
  const libraries = new Map(
    entries.map(([file, library]) => [
      path.join(PROJECT_DIR, file),
      process.platform === 'ios'
        ? path.join(PROJECT_DIR, '..', 'Frameworks', library)
        : library,
    ])
  );

  const dlopen = process.dlopen;
  process.dlopen = function (module, filename, ...rest) {
    const library = libraries.get(path.resolve(filename));
    return dlopen.call(process, module, library ?? filename, ...rest);
  };
}

if (isMainThread) {
  endOnlyNode();
  keepCompiledCode();
}
loadAddonsFromApp();
