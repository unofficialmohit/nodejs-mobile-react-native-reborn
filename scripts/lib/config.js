'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FLAVORS = ['full', 'lite'];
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
  const flavor = settings.flavor ?? 'full';
  if (!FLAVORS.includes(flavor)) {
    throw new Error(
      `"nodejs-mobile.flavor" in package.json must be one of ${FLAVORS.join(', ')}, not "${flavor}"`
    );
  }
  return {
    flavor,
    projectDir: path.resolve(
      appDir,
      settings.projectDir ?? DEFAULT_PROJECT_DIR
    ),
    skipAddons: settings.skipAddons ?? [],
  };
}

module.exports = { readConfig };
