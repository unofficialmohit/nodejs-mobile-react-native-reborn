'use strict';

/**
 * Downloads the Node.js library for a platform and unpacks it into this package.
 * Does nothing if the right version is already there.
 *
 * Usage: node fetch-libnode.js <android|ios> --app-dir <directory of the app>
 */
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout } = require('node:timers/promises');
const { parseArgs } = require('node:util');

const release = require('../node-release.json');
const { readConfig } = require('./lib/config');
const { extract } = require('./lib/zip');

/** How often a download may fail in a row without receiving more data. */
const MAX_FAILURES = 10;
const RETRY_DELAY = 500;

function cacheDir() {
  if (process.env.NODEJS_MOBILE_CACHE_DIR) {
    return path.resolve(process.env.NODEJS_MOBILE_CACHE_DIR);
  }
  const home = os.homedir();
  const base = {
    darwin: path.join(home, 'Library', 'Caches'),
    win32: process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'),
  }[process.platform];
  return path.join(
    base ?? process.env.XDG_CACHE_HOME ?? path.join(home, '.cache'),
    'nodejs-mobile'
  );
}

/** The errors of `fetch` hide the reason in their cause. */
function reasonOf(error) {
  return error.cause?.message ?? error.message;
}

function sizeOf(file) {
  return fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
}

async function hashFile(file) {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

/** Continues after what is already in the file, for unstable connections. */
async function receive(url, file) {
  const offset = sizeOf(file);
  const response = await fetch(url, {
    headers: offset > 0 ? { Range: `bytes=${offset}-` } : {},
  });
  if (!response.ok) {
    fs.rmSync(file, { force: true });
    throw new Error(`the server responded with status ${response.status}`);
  }
  await pipeline(
    Readable.fromWeb(response.body),
    fs.createWriteStream(file, { flags: response.status === 206 ? 'a' : 'w' })
  );
}

async function download(url, file, sha256) {
  const partial = `${file}.${process.pid}.partial`;
  let received = 0;
  let failures = 0;
  try {
    while (true) {
      try {
        await receive(url, partial);
        const actual = await hashFile(partial);
        if (actual !== sha256) {
          fs.rmSync(partial);
          throw new Error(`the checksum is ${actual}, but should be ${sha256}`);
        }
        fs.renameSync(partial, file);
        return;
      } catch (error) {
        const size = sizeOf(partial);
        failures = size > received ? 0 : failures + 1;
        received = Math.max(received, size);
        if (failures === MAX_FAILURES) {
          throw error;
        }
        console.log(`[nodejs-mobile] Trying again: ${reasonOf(error)}`);
        await setTimeout(RETRY_DELAY);
      }
    }
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

async function obtainArchive({ file, sha256 }) {
  const directory = cacheDir();
  const archive = path.join(directory, file);
  if (fs.existsSync(archive) && (await hashFile(archive)) === sha256) {
    return archive;
  }
  fs.mkdirSync(directory, { recursive: true });

  const url = `${process.env.NODEJS_MOBILE_MIRROR ?? release.baseUrl}/${file}`;
  console.log(`[nodejs-mobile] Downloading ${url}`);
  try {
    await download(url, archive, sha256);
  } catch (error) {
    throw new Error(
      `Could not download ${url}: ${reasonOf(error)}\n` +
        'Without access to this address, set NODEJS_MOBILE_MIRROR to a URL that has the file, ' +
        `or place the file in ${directory}`
    );
  }
  return archive;
}

/**
 * The lite library for 64-bit Android stores pointers in 32 bits. Everything that
 * includes the headers of V8 has to know that, or it reads the wrong memory.
 */
const POINTER_COMPRESSION = `// Settings that this library was built with.
#ifdef __LP64__
#ifndef V8_COMPRESS_POINTERS
#define V8_COMPRESS_POINTERS
#endif
#ifndef V8_31BIT_SMIS_ON_64BIT_ARCH
#define V8_31BIT_SMIS_ON_64BIT_ARCH
#endif
#endif

`;

/** Completes the headers, which come without the settings of the library. */
function configureHeaders(directory, platform, flavor) {
  if (platform === 'android' && flavor === 'lite') {
    // Every other header of V8 includes this one first.
    const file = path.join(directory, 'include', 'node', 'v8config.h');
    fs.writeFileSync(file, POINTER_COMPRESSION + fs.readFileSync(file, 'utf8'));
  }
}

async function fetchLibnode(platform, appDir) {
  const { flavor } = readConfig(appDir);
  const asset = release.assets[`${platform}-${flavor}`];
  const destination = path.join(__dirname, '..', platform, 'libnode');
  const marker = path.join(destination, 'installed.sha256');
  if (
    fs.existsSync(marker) &&
    fs.readFileSync(marker, 'utf8') === asset.sha256
  ) {
    return;
  }

  const archive = await obtainArchive(asset);
  const incoming = `${destination}.${process.pid}`;
  try {
    extract(archive, incoming);
    configureHeaders(incoming, platform, flavor);
    fs.writeFileSync(path.join(incoming, 'installed.sha256'), asset.sha256);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(incoming, destination);
  } finally {
    fs.rmSync(incoming, { recursive: true, force: true });
  }
  console.log(
    `[nodejs-mobile] Installed Node.js ${release.node} for ${platform} (${flavor})`
  );
}

if (require.main === module) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { 'app-dir': { type: 'string' } },
  });
  const [platform] = positionals;
  if (!['android', 'ios'].includes(platform) || !values['app-dir']) {
    console.error('Usage: node fetch-libnode.js <android|ios> --app-dir <dir>');
    process.exit(1);
  }
  fetchLibnode(platform, values['app-dir']).catch((error) => {
    console.error(`error: [nodejs-mobile] ${error.message}`);
    process.exit(1);
  });
}

module.exports = { configureHeaders, download, fetchLibnode };
