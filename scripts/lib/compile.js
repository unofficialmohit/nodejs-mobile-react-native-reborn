'use strict';

/** Compiles a package that has a `binding.gyp` for a mobile target. */
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const release = require('../../node-release.json');
const { listFiles, emptyDirectory } = require('./project');

const COMMON_GYPI = path.join(__dirname, '..', 'gyp', 'common.gypi');

function run(command, args, options) {
  const { status, error, stdout, stderr } = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
  if (error || status !== 0) {
    const output = error ? error.message : `${stdout}\n${stderr}`;
    throw new Error(`${path.basename(args[0] ?? command)} failed\n${output}`);
  }
  return stdout;
}

/** Identifies everything that has an influence on the compiled result. */
function fingerprint(directory, dependencies, target) {
  const hash = createHash('sha256');
  const { id, flavor, toolchain } = target;
  hash.update(JSON.stringify([release.version, flavor, id, toolchain]));
  hash.update(
    JSON.stringify(
      [...dependencies].map(([name, { manifest }]) => [name, manifest.version])
    )
  );
  hash.update(fs.readFileSync(COMMON_GYPI));
  hash.update(fs.readFileSync(__filename));
  for (const [file, source] of listFiles(directory)) {
    hash.update(`\0${file}\0`);
    hash.update(fs.readFileSync(source));
  }
  return hash.digest('hex').slice(0, 24);
}

/** The headers of Node.js in the layout that node-gyp expects. */
function prepareHeaders(target, cacheDir) {
  const name = `headers-${release.version}-${target.flavor}`;
  const root = path.join(cacheDir, name);
  const include = path.join(root, 'include', 'node');
  fs.mkdirSync(path.dirname(include), { recursive: true });
  fs.cpSync(path.join(target.libnodeDir, 'include', 'node'), include, {
    recursive: true,
  });
  fs.copyFileSync(COMMON_GYPI, path.join(include, 'common.gypi'));
  fs.writeFileSync(
    path.join(include, 'config.gypi'),
    "{ 'target_defaults': {}, 'variables': {} }\n"
  );
  return root;
}

function parentModuleDirs(directory) {
  const result = [];
  for (
    let current = directory;
    path.dirname(current) !== current;
    current = path.dirname(current)
  ) {
    result.push(path.join(current, 'node_modules'));
  }
  return result.filter((item) => fs.existsSync(item));
}

/**
 * Copies a package without its prebuilt files. They are for computers, and some
 * packages skip compiling if they find one that fits the computer.
 */
function copyPackage(directory, destination) {
  for (const [file, source] of listFiles(directory)) {
    if (!file.endsWith('.node')) {
      const copy = path.join(destination, file);
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      fs.copyFileSync(source, copy);
    }
  }
}

/** All packages that a package depends on, by name. */
function findDependencies(directory, manifest, found = new Map()) {
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    const source = parentModuleDirs(directory)
      .map((parent) => path.join(parent, name))
      .find((item) => fs.existsSync(path.join(item, 'package.json')));
    if (source && !found.has(name)) {
      const file = path.join(source, 'package.json');
      const dependency = JSON.parse(fs.readFileSync(file, 'utf8'));
      found.set(name, { directory: source, manifest: dependency });
      findDependencies(source, dependency, found);
    }
  }
  return found;
}

/** Values that packages for node-pre-gyp expect. */
function preGypArguments({ binary }) {
  if (!binary?.module_name) {
    return [];
  }
  return [
    `--module_name=${binary.module_name}`,
    '--module_path=./build/Release',
    `--napi_build_version=${Math.max(...(binary.napi_versions ?? [8]))}`,
  ];
}

function build(item, target, { buildDir, headersDir, dependencies }) {
  const { directory, manifest } = item;
  // A copy, so that the project stays as it is. The dependencies are next to it
  // like in a regular project, because gyp files refer to each other's files.
  const modulesDir = path.join(buildDir, 'node_modules');
  const packageDir = path.join(modulesDir, manifest.name);
  emptyDirectory(buildDir);
  copyPackage(directory, packageDir);
  for (const [name, dependency] of dependencies) {
    if (name !== manifest.name) {
      copyPackage(dependency.directory, path.join(modulesDir, name));
    }
  }

  const nodeGyp = require.resolve('node-gyp/bin/node-gyp.js');
  const env = {
    ...process.env,
    ...target.env,
    npm_config_arch: target.arch,
    npm_config_platform: target.platform,
    // Finds packages that are used but not declared as dependencies.
    NODE_PATH: parentModuleDirs(directory).join(path.delimiter),
  };
  const options = { cwd: packageDir, env };
  run(
    process.execPath,
    [
      nodeGyp,
      'configure',
      '--release',
      `--arch=${target.arch}`,
      `--nodedir=${headersDir}`,
      ...preGypArguments(manifest),
      '--',
      '-f',
      target.gypFormat,
      ...Object.entries(target.gypVariables).map(
        ([name, value]) => `-D${name}=${value}`
      ),
    ],
    options
  );
  run(process.execPath, [nodeGyp, 'build', '--release', '--jobs=max'], options);

  const output = path.join(packageDir, 'build', 'Release');
  const names = fs.existsSync(output) ? fs.readdirSync(output) : [];
  const files = names.filter((name) => name.endsWith('.node'));
  if (files.length === 0) {
    throw new Error('Its binding.gyp did not produce a .node file');
  }
  return files.map((name) => path.join(output, name));
}

/** Returns the paths of the compiled files. Unchanged packages are not compiled again. */
function compile(item, target, cacheDir) {
  const { directory, manifest } = item;
  const name = `${manifest.name}@${manifest.version}`;
  const dependencies = findDependencies(directory, manifest);
  const key = fingerprint(directory, dependencies, target);
  const resultDir = path.join(cacheDir, 'compiled', key);

  if (!fs.existsSync(resultDir)) {
    if (process.platform === 'win32') {
      throw new Error(
        `${name} has no prebuilt binary for ${target.id}. Compiling addons is supported on macOS and Linux only`
      );
    }
    console.log(`[nodejs-mobile] Compiling ${name} for ${target.id}`);
    const buildDir = path.join(cacheDir, 'build', key);
    try {
      const headersDir = prepareHeaders(target, cacheDir);
      const files = build(item, target, {
        buildDir,
        headersDir,
        dependencies,
      });
      const incoming = `${resultDir}.${process.pid}`;
      emptyDirectory(incoming);
      for (const file of files) {
        fs.copyFileSync(file, path.join(incoming, path.basename(file)));
      }
      fs.renameSync(incoming, resultDir);
    } catch (error) {
      throw new Error(
        `Could not compile ${name} for ${target.id}. If the project works without it, add ` +
          `"${manifest.name}" to "nodejs-mobile.skipAddons" in the package.json of the app.\n${error.message}`
      );
    } finally {
      fs.rmSync(buildDir, { recursive: true, force: true });
    }
  }
  return fs.readdirSync(resultDir).map((file) => path.join(resultDir, file));
}

/**
 * Creates a library that loads an Android addon together with Node.js.
 *
 * Android only resolves symbols from libraries that an addon links to. Many
 * prebuilt addons do not link to libnode.so, because their authors expect the
 * symbols to be available globally. Loading both through one library makes the
 * linker search them together.
 */
function createLoader(library, target, cacheDir) {
  const directory = path.join(cacheDir, 'loaders', target.id);
  const loader = path.join(directory, `lib${library}.so`);
  if (!fs.existsSync(loader)) {
    if (!path.isAbsolute(target.toolchain)) {
      throw new Error(
        `The Android NDK is required to use the prebuilt addon ${library}`
      );
    }
    fs.mkdirSync(directory, { recursive: true });
    const flags = ['-shared', '-nostdlib', '-x', 'c', os.devNull];
    // Stands in for the addon, only its name matters here.
    const addon = `lib${library}-addon.so`;
    run(target.toolchain, [
      ...flags,
      `-Wl,-soname,${addon}`,
      '-o',
      path.join(directory, addon),
    ]);
    run(target.toolchain, [
      ...flags,
      `-Wl,-soname,lib${library}.so`,
      '-Wl,--no-as-needed',
      '-Wl,-z,max-page-size=16384',
      `-L${directory}`,
      `-L${path.join(target.libnodeDir, 'bin', target.id)}`,
      `-l:${addon}`,
      '-lnode',
      '-o',
      loader,
    ]);
  }
  return loader;
}

module.exports = { compile, createLoader, findDependencies, fingerprint, run };
