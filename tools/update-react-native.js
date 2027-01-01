'use strict';

/**
 * Moves the development of this package to another release of React Native: changes
 * the dependencies here and in the example app, yarn.lock, the changelog and the
 * version. Apps are not affected, they bring their own React Native.
 *
 * Usage: node tools/update-react-native.js [version]           default: the newest one
 *        node tools/update-react-native.js --check [version]   only tells what it would do
 *
 * .github/workflows/update.yml runs this, tests the result and publishes it.
 */
const { execFileSync } = require('node:child_process');

const {
  ROOT,
  compareVersions,
  getJson,
  read,
  requireStableVersion,
  runTool,
  updateChangelog,
  write,
} = require('./lib/updates');

const REGISTRY = 'https://registry.npmjs.org/react-native';
const TEMPLATE =
  'https://raw.githubusercontent.com/react-native-community/template';

/**
 * Yarn refuses packages that were published less than a day ago. One more hour,
 * because the packages of a release are not all published at the same moment.
 */
const MINIMUM_AGE = 25 * 60 * 60_000;

/** These have their own versions. The template for new apps has the ones that fit. */
const FROM_TEMPLATE = ['react', '@types/react', '@react-native-community/cli'];

/** Changes the dependencies in the text of a package.json. */
function updateDependencies(text, version, template) {
  const manifest = JSON.parse(text);
  const fitting = { ...template.dependencies, ...template.devDependencies };
  for (const list of [manifest.dependencies, manifest.devDependencies]) {
    for (const name of Object.keys(list)) {
      if (name === 'react-native' || name.startsWith('@react-native/')) {
        list[name] = version;
      } else if (FROM_TEMPLATE.includes(name)) {
        if (!fitting[name]) {
          throw new Error(`The template of React Native has no ${name}`);
        }
        list[name] = fitting[name];
      }
    }
  }
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

async function plan(requested) {
  const { devDependencies } = JSON.parse(read('package.json'));
  const current = devDependencies['react-native'];
  const release = requested ?? (await getJson(`${REGISTRY}/latest`)).version;
  requireStableVersion(release);
  if (
    requested ? release === current : compareVersions(release, current) <= 0
  ) {
    return { reason: `This package already uses React Native ${current}` };
  }
  if (!requested) {
    const { time } = await getJson(REGISTRY);
    if (Date.now() - Date.parse(time[release]) < MINIMUM_AGE) {
      return { reason: `React Native ${release} is too new for Yarn` };
    }
  }
  return { release };
}

async function update(release) {
  const [major, minor] = release.split('.');
  const template = await getJson(
    `${TEMPLATE}/${major}.${minor}-stable/template/package.json`
  );
  const oldVersion = JSON.parse(read('package.json')).version;
  const { version, changelog } = updateChangelog(
    read('CHANGELOG.md'),
    oldVersion,
    false,
    `- Tested with React Native ${release}`
  );
  write('CHANGELOG.md', changelog);
  write(
    'package.json',
    updateDependencies(read('package.json'), release, template).replace(
      `"version": "${oldVersion}"`,
      `"version": "${version}"`
    )
  );
  write(
    'example/package.json',
    updateDependencies(read('example/package.json'), release, template)
  );
  // Only changes yarn.lock. Nothing that was downloaded runs here.
  execFileSync(
    'yarn',
    ['install', '--no-immutable', '--mode=update-lockfile'],
    { cwd: ROOT, stdio: ['ignore', process.stderr, 'inherit'] }
  );
  return {
    version,
    message: `Version ${version}, tested with React Native ${release}`,
  };
}

if (require.main === module) {
  runTool({ plan, update });
}

module.exports = { updateDependencies };
