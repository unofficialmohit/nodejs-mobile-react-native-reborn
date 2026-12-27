#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { readConfig } = require('./lib/config');

function init(appDir) {
  if (!fs.existsSync(path.join(appDir, 'package.json'))) {
    throw new Error('Run this command in the root directory of your app');
  }
  const { projectDir } = readConfig(appDir);
  const name = path.relative(appDir, projectDir);
  if (fs.existsSync(projectDir)) {
    console.log(`${name} already exists, nothing was changed`);
    return;
  }
  const template = path.join(__dirname, '..', 'template', 'nodejs-project');
  fs.cpSync(template, projectDir, { recursive: true });
  console.log(`Created ${name}. Rebuild the app to include it.`);
}

const [command] = process.argv.slice(2);
if (command !== 'init') {
  console.log('Usage: npx nodejs-mobile-react-native-reborn init');
  process.exitCode = command === undefined || command === '--help' ? 0 : 1;
} else {
  try {
    init(process.cwd());
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}
