'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { listProjectFiles } = require('../package-project');
const { createFiles } = require('./helpers');

/** Runs a file of a project as it is packaged, with a stand-in for the native part. */
function runPackaged(projectFiles, script) {
  const project = createFiles(projectFiles);
  const packaged = createFiles({
    'binding.js': `process._linkedBinding = () => ({
      sendMessage() {}, setListener() {}, getDataDir: () => '/data',
    });`,
  });
  for (const [file, source] of listProjectFiles(project)) {
    const copy = path.join(packaged, file);
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.copyFileSync(source, copy);
  }
  const args = ['-r', path.join(packaged, 'binding.js'), script];
  return execFileSync(process.execPath, args, {
    cwd: packaged,
    encoding: 'utf8',
  }).trim();
}

const NAME = 'nodejs-mobile-react-native-reborn';

describe('the bridge in a packaged project', () => {
  it('is the same with both names, in ES modules and CommonJS', () => {
    const output = runPackaged(
      {
        'main.mjs': `
          import { createRequire } from 'node:module';
          import { app as phone, channel } from '${NAME}/rn-bridge';
          import * as short from 'rn-bridge';
          const required = createRequire(import.meta.url)('${NAME}/rn-bridge');
          console.log(
            phone.datadir(),
            phone === short.app && channel === short.channel,
            phone === required.app && channel === required.channel
          );`,
      },
      'main.mjs'
    );
    expect(output).toBe('/data true true');
  });

  it('can be renamed with require in a CommonJS project', () => {
    const output = runPackaged(
      {
        'package.json': JSON.stringify({ type: 'commonjs' }),
        'main.js': `
          const { app: phone, channel } = require('${NAME}/rn-bridge');
          console.log(phone.datadir(), typeof channel.send);`,
      },
      'main.js'
    );
    expect(output).toBe('/data function');
  });

  it('is the same if the project has the whole package installed', () => {
    const output = runPackaged(
      {
        'main.js': `console.log(require('${NAME}/rn-bridge') === require('rn-bridge'));`,
        [`node_modules/${NAME}/package.json`]: JSON.stringify({
          name: NAME,
          exports: { './rn-bridge': './rn-bridge/index.js' },
        }),
        [`node_modules/${NAME}/rn-bridge/index.js`]: 'module.exports = {};',
      },
      'main.js'
    );
    expect(output).toBe('true');
  });
});
