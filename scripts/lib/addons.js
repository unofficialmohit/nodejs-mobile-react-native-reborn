'use strict';

/**
 * Finds the native addons (`.node` files) of a project that fit a target, and
 * compiles those that only come as source code.
 *
 * A target is `{ platform, arch, id, ... }`. The platform is `android` or `ios`,
 * the architecture uses the names of `process.arch`.
 */
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { inspectBinary } = require('./binary');
const { compile, createLoader } = require('./compile');

const PREBUILD = /^(.*)prebuilds\/([^/]+)\/([^/]+)$/;

function sha(text, length) {
  return createHash('sha1').update(text).digest('hex').slice(0, length);
}

/**
 * Names the library of an addon. Prebuilt files of one addon for different
 * architectures get the same name.
 */
function libraryName(file) {
  const [, packagePath, , name] = file.match(PREBUILD) ?? [];
  const key = name ? `${packagePath}${name}` : file;
  const readable = path
    .basename(file, '.node')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .slice(0, 40);
  return `nodeaddon-${readable}-${sha(key, 8)}`;
}

function fits(binary, file, target) {
  const folder = file.match(PREBUILD)?.[2];
  if (target.platform === 'android') {
    return (
      binary.format === 'elf' &&
      binary.arch === target.arch &&
      (folder === undefined || folder.startsWith('android')) &&
      // Made for the full library, which stores the objects of V8 differently.
      !(target.compressesPointers && binary.usesV8) &&
      // Desktop Linux has different system libraries.
      !binary.needed.some((name) => /^(libc\.so\.\d|libc\.musl|ld-)/.test(name))
    );
  }
  return (
    binary.format === 'macho' &&
    binary.slices.some(
      ({ arch, platform }) =>
        arch === target.arch && platform === target.machoPlatform
    )
  );
}

/** The paths where the JavaScript code of a package may look for a prebuilt addon. */
function runtimePaths(file) {
  const [, packagePath, folder, name] = file.match(PREBUILD) ?? [];
  if (!name) {
    return [file];
  }
  return [
    // Simulators report the same platform as devices.
    `${packagePath}prebuilds/${folder.replace(/-simulator$/, '')}/${name}`,
    // The `bindings` package only looks here.
    `${packagePath}build/Release/${name}`,
  ];
}

/** Splits `.node` files off from the files of a project. */
function separateAddons(files) {
  const addons = new Map();
  const others = new Map();
  for (const [file, source] of files) {
    if (file.endsWith('.node')) {
      addons.set(file, source);
    } else if (/\.node\/[^/]+$/.test(file)) {
      // nodejs-mobile-gyp creates a directory for iOS: name.node/name
      addons.set(path.posix.dirname(file), source);
    } else {
      others.set(file, source);
    }
  }
  return { addons, others };
}

/** Lists the packages with a `binding.gyp`. */
function listSourcePackages(files, skipAddons) {
  const packages = [];
  for (const [file, source] of files) {
    if (path.posix.basename(file) !== 'binding.gyp') {
      continue;
    }
    const directory = path.dirname(source);
    const manifestFile = path.join(directory, 'package.json');
    if (!fs.existsSync(manifestFile)) {
      continue; // Part of the source code of a package, not a package itself.
    }
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (!skipAddons.includes(manifest.name)) {
      const relative = path.posix.dirname(file);
      packages.push({
        directory,
        manifest,
        prefix: relative === '.' ? '' : `${relative}/`,
      });
    }
  }
  return packages;
}

function shouldCompile(projectDir) {
  let setting = process.env.NODEJS_MOBILE_BUILD_NATIVE_MODULES;
  if (setting === undefined) {
    const file = path.join(projectDir, '..', 'BUILD_NATIVE_MODULES.txt');
    setting = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  }
  return setting.trim() !== '0';
}

/**
 * Returns the addons for a target as a list of `{ library, source, paths }`,
 * where `paths` are the places in the project that load it. Without `paths`, it
 * is a library that another addon depends on.
 */
function collectAddons({ addons, others }, target, options) {
  const { cacheDir, projectDir, skipAddons } = options;
  const result = [];
  const covered = new Set();

  for (const [file, source] of addons) {
    const binary = inspectBinary(source);
    if (!fits(binary, file, target)) {
      continue;
    }
    const library = libraryName(file);
    const paths = runtimePaths(file);
    if (
      target.platform === 'android' &&
      !binary.needed.includes('libnode.so')
    ) {
      const loader = createLoader(library, target, cacheDir);
      result.push(
        { library, source: loader, paths },
        { library: `${library}-addon`, source, paths: [] }
      );
    } else {
      result.push({ library, source, paths });
    }
    covered.add(file.match(PREBUILD)?.[1]);
  }

  const packages = listSourcePackages(others, skipAddons).filter(
    ({ prefix }) => !covered.has(prefix)
  );
  if (packages.length > 0 && !shouldCompile(projectDir)) {
    console.log('[nodejs-mobile] Compiling native addons is turned off');
    return result;
  }
  for (const item of packages) {
    for (const source of compile(item, target, cacheDir)) {
      const file = `${item.prefix}build/Release/${path.basename(source)}`;
      result.push({ library: libraryName(file), source, paths: [file] });
    }
  }
  return result;
}

module.exports = { separateAddons, collectAddons, shouldCompile };
