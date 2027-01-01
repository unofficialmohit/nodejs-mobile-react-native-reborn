'use strict';

/**
 * Downloads the Node.js library for a platform and unpacks it into this package.
 * Does nothing if the right version is already there.
 *
 * Usage: node fetch-libnode.js <android|ios>
 */
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout } = require('node:timers/promises');

const release = require('../node-release.json');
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

/**
 * Downloads a file from the first address that works. All of them have the same
 * file, so each one continues where the one before has stopped.
 */
async function download(urls, file, sha256) {
  const partial = `${file}.${process.pid}.partial`;
  let received = 0;
  let failures = 0;
  let attempt = 0;
  try {
    while (true) {
      try {
        await receive(urls[attempt % urls.length], partial);
        const actual = await hashFile(partial);
        if (actual !== sha256) {
          fs.rmSync(partial);
          throw new Error(`the checksum is ${actual}, but should be ${sha256}`);
        }
        fs.renameSync(partial, file);
        return;
      } catch (error) {
        const size = sizeOf(partial);
        if (size > received) {
          failures = 0;
          received = size;
        } else {
          failures++;
          attempt++;
        }
        if (failures === MAX_FAILURES) {
          throw error;
        }
        const next = urls[attempt % urls.length];
        console.log(`[nodejs-mobile] ${reasonOf(error)}, trying ${next}`);
        await setTimeout(RETRY_DELAY);
      }
    }
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

async function obtainArchive({ file, sha256, urls }) {
  const directory = cacheDir();
  const archive = path.join(directory, file);
  if (fs.existsSync(archive) && (await hashFile(archive)) === sha256) {
    return archive;
  }
  fs.mkdirSync(directory, { recursive: true });

  const mirror = process.env.NODEJS_MOBILE_MIRROR;
  const addresses = (mirror ? [mirror] : urls).map((url) => `${url}/${file}`);
  console.log(`[nodejs-mobile] Downloading ${addresses[0]}`);
  try {
    await download(addresses, archive, sha256);
  } catch (error) {
    throw new Error(
      `Could not download ${addresses.join(' or ')}: ${reasonOf(error)}\n` +
        'Without access to this address, set NODEJS_MOBILE_MIRROR to a URL that has the file, ' +
        `or place the file in ${directory}`
    );
  }
  return archive;
}

/**
 * The library comes without the headers of Node.js, which the bridge and addons
 * are compiled with. They are the same on every platform.
 */
function extractHeaders(archive, destination) {
  // Through stdin, because some versions of tar do not accept paths of Windows.
  // OpenSSL makes up most of the archive, and addons rarely use it.
  const { status, error, stderr } = spawnSync(
    'tar',
    ['-xzf', '-', '--strip-components=1', '--exclude=*/openssl'],
    { cwd: destination, input: fs.readFileSync(archive), encoding: 'utf8' }
  );
  if (error || status !== 0) {
    throw new Error(
      `Could not extract ${archive}: ${error ? error.message : stderr}`
    );
  }
}

async function fetchLibnode(platform) {
  const { [platform]: library, headers } = release.downloads;
  const installed = `${library.sha256} ${headers.sha256}`;
  const destination = path.join(__dirname, '..', platform, 'libnode');
  const marker = path.join(destination, 'installed.sha256');
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === installed) {
    return;
  }

  const libraryArchive = await obtainArchive(library);
  const headersArchive = await obtainArchive(headers);
  const incoming = `${destination}.${process.pid}`;
  try {
    extract(libraryArchive, incoming);
    extractHeaders(headersArchive, incoming);
    fs.writeFileSync(path.join(incoming, 'installed.sha256'), installed);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(incoming, destination);
  } finally {
    fs.rmSync(incoming, { recursive: true, force: true });
  }
  console.log(
    `[nodejs-mobile] Installed Node.js ${release.node} for ${platform}`
  );
}

if (require.main === module) {
  const [platform] = process.argv.slice(2);
  if (!['android', 'ios'].includes(platform)) {
    console.error('Usage: node fetch-libnode.js <android|ios>');
    process.exit(1);
  }
  fetchLibnode(platform).catch((error) => {
    console.error(`error: [nodejs-mobile] ${error.message}`);
    process.exit(1);
  });
}

module.exports = { download, extractHeaders };
