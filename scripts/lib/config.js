'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PROJECT_DIR = 'nodejs-assets/nodejs-project';

/** Reads the `nodejs-mobile` section of the package.json of an app. */
function readConfig(appDir) {
  let settings = {};
  try {
    const file = path.join(appDir, 'package.json');
    settings = JSON.parse(fs.readFileSync(file, 'utf8'))['nodejs-mobile'] ?? {};
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  if (settings.flavor === 'lite') {
    console.warn(
      'warning: [nodejs-mobile] There is no "lite" flavor of Node.js anymore, so the app contains the full one. ' +
        'Remove "nodejs-mobile.flavor" from package.json.'
    );
  }
  return {
    projectDir: path.resolve(
      appDir,
      settings.projectDir ?? DEFAULT_PROJECT_DIR
    ),
    skipAddons: settings.skipAddons ?? [],
  };
}

module.exports = { readConfig };
