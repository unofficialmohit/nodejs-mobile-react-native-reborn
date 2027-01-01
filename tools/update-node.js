'use strict';

/**
 * Moves this package to another release of nodejs-mobile-reborn: changes
 * node-release.json, the documentation, the changelog and the version.
 *
 * Usage: node tools/update-node.js [version]           default: the newest one
 *        node tools/update-node.js --check [version]   only tells what it would do
 *
 * The output has the form of GitHub's step outputs. .github/workflows/update.yml
 * runs this, tests the result and publishes it.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const ROOT = path.join(__dirname, '..');
const LIBRARY = 'unofficialmohit/nodejs-mobile-reborn';
const MAVEN =
  'https://repo1.maven.org/maven2/io/github/unofficialmohit/nodejs-mobile-reborn';

/** How long a release may take to get to Maven Central, in milliseconds. */
const MAVEN_DELAY = 24 * 60 * 60_000;

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`${url} responded with status ${response.status}`);
  }
  return response;
}

const getText = async (url) => (await request(url)).text();

/** Negative if the first version is the older one. */
function compareVersions(a, b) {
  const [first, second] = [a, b].map((version) =>
    version.split('.').map(Number)
  );
  const index = first.findIndex((number, i) => number !== second[i]);
  return index === -1 ? 0 : first[index] - second[index];
}

/** Finds a file in the output of `sha256sum`. */
function findChecksum(list, file) {
  const line = list
    .split('\n')
    .map((item) => item.trim().split(/\s+\*?/))
    .find(([, name]) => name === file);
  if (!/^[0-9a-f]{64}$/.test(line?.[0])) {
    throw new Error(`There is no checksum for ${file}`);
  }
  return line[0];
}

/** The content of node-release.json. */
function describeRelease(version, node, checksums) {
  const github = `https://github.com/${LIBRARY}/releases/download/${version}`;
  const download = (file, list, urls) => ({
    file,
    sha256: findChecksum(list, file),
    urls,
  });
  return {
    version,
    node,
    downloads: {
      android: download(
        `nodejs-mobile-reborn-${version}.aar`,
        checksums.library,
        [`${MAVEN}/${version}`, github]
      ),
      ios: download(
        `NodeMobile-${version}.xcframework.zip`,
        checksums.library,
        [github]
      ),
      headers: download(`node-v${node}-headers.tar.gz`, checksums.node, [
        `https://nodejs.org/dist/v${node}`,
      ]),
    },
  };
}

/**
 * Adds a line to the section of the next version. That section already exists if
 * there are changes that were not released yet.
 */
function updateChangelog(changelog, current, isNewMajor, line) {
  const [, newest] = changelog.match(/^## (\d+\.\d+\.\d+)$/m);
  const start = changelog.indexOf(`## ${newest}\n`);
  if (compareVersions(newest, current) > 0) {
    const next = changelog.indexOf('\n## ', start);
    const end = next === -1 ? changelog.length : next;
    const section = changelog.slice(0, end).trimEnd();
    return {
      version: newest,
      changelog: `${section}\n${line}\n${changelog.slice(end)}`,
    };
  }
  const [major, minor, patch] = current.split('.').map(Number);
  let version = `${major}.${minor}.${patch + 1}`;
  if (isNewMajor) {
    version = major === 0 ? `0.${minor + 1}.0` : `${major + 1}.0.0`;
  }
  return {
    version,
    changelog: `${changelog.slice(0, start)}## ${version}\n\n${line}\n\n${changelog.slice(start)}`,
  };
}

/** Replaces the version of Node.js in a text. */
function updateNodeVersion(text, from, to) {
  const [oldMajor, newMajor] = [from, to].map((item) => item.split('.')[0]);
  return text
    .replaceAll(from, to)
    .replace(
      new RegExp(`(Node\\.js |version |latest-v|/v)${oldMajor}(?!\\d)`, 'g'),
      `$1${newMajor}`
    );
}

/** Apps have to raise their minimum version themselves, so a person decides that. */
function requireSameIosVersion(podspec, packageSwift) {
  const [, needed] = podspec.match(/platform = :ios, '([\d.]+)'/) ?? [];
  const [, current] = packageSwift.match(/\.iOS\("([\d.]+)"\)/) ?? [];
  if (needed !== current) {
    throw new Error(
      `The library needs iOS ${needed}, but this package has ${current}. See "Updating Node.js" in CONTRIBUTING.md`
    );
  }
}

async function findRelease(version) {
  const name = version ? `tags/${version}` : 'latest';
  const token = process.env.GH_TOKEN;
  const response = await request(
    `https://api.github.com/repos/${LIBRARY}/releases/${name}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} }
  );
  const { tag_name: tag, published_at: date } = await response.json();
  if (!/^\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Unexpected version: ${tag}`);
  }
  return { tag, age: Date.now() - Date.parse(date) };
}

/** Returns why there is nothing to do, if that is so. */
async function findReasonToWait({ tag, age }, current, isRequested) {
  if (isRequested ? tag === current : compareVersions(tag, current) <= 0) {
    return `This package already has version ${current}`;
  }
  const url = `${MAVEN}/${tag}/nodejs-mobile-reborn-${tag}.aar`;
  const { ok } = await fetch(url, { method: 'HEAD' });
  if (!ok && !isRequested && age < MAVEN_DELAY) {
    return `Version ${tag} is not on Maven Central yet`;
  }
  return undefined;
}

async function update(tag, current) {
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const write = (file, text) => fs.writeFileSync(path.join(ROOT, file), text);
  const source = `https://raw.githubusercontent.com/${LIBRARY}/${tag}`;

  const podspec = await getText(`${source}/nodejs-mobile-reborn.podspec`);
  requireSameIosVersion(podspec, read('Package.swift'));
  const node = (await getText(`${source}/engine/node-version.txt`))
    .trim()
    .replace(/^v/, '');
  const release = describeRelease(tag, node, {
    library: await getText(
      `https://github.com/${LIBRARY}/releases/download/${tag}/SHA256SUMS.txt`
    ),
    node: await getText(`https://nodejs.org/dist/v${node}/SHASUMS256.txt`),
  });

  const manifest = read('package.json');
  const oldVersion = JSON.parse(manifest).version;
  const { version, changelog } = updateChangelog(
    read('CHANGELOG.md'),
    oldVersion,
    node.split('.')[0] !== current.node.split('.')[0],
    `- Node.js ${node}, from nodejs-mobile-reborn ${tag}`
  );
  write('node-release.json', `${JSON.stringify(release, null, 2)}\n`);
  write('CHANGELOG.md', changelog);
  write(
    'package.json',
    updateNodeVersion(manifest, current.node, node).replace(
      `"version": "${oldVersion}"`,
      `"version": "${version}"`
    )
  );
  for (const file of ['README.md', 'docs/UPGRADING.md']) {
    write(file, updateNodeVersion(read(file), current.node, node));
  }
  return { node, version };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { check: { type: 'boolean' } },
  });
  const [requested] = positionals.filter(Boolean);
  const current = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'node-release.json'), 'utf8')
  );
  const found = await findRelease(requested);
  const reason = await findReasonToWait(
    found,
    current.version,
    Boolean(requested)
  );
  if (reason) {
    console.error(reason);
    console.log('update=false');
    return;
  }
  console.log(`update=true\nlibrary=${found.tag}`);
  if (!values.check) {
    const { node, version } = await update(found.tag, current);
    console.log(`node=${node}\nversion=${version}`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`error: ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  compareVersions,
  describeRelease,
  requireSameIosVersion,
  updateChangelog,
  updateNodeVersion,
};
