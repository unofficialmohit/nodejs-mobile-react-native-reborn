'use strict';

/**
 * Packages the Node.js project of an app together with its native addons. Runs
 * as part of the Gradle build and as a build phase in Xcode.
 */
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const {
  collectAddons,
  separateAddons,
  shouldCompile,
} = require('./lib/addons');
const { detectFileFormat, inspectBinary } = require('./lib/binary');
const { run } = require('./lib/compile');
const { readConfig } = require('./lib/config');
const { emptyDirectory, listFiles } = require('./lib/project');
const { androidTarget, iosTarget } = require('./lib/targets');
const { create } = require('./lib/zip');

const PACKAGE_DIR = path.join(__dirname, '..');
const BRIDGE_DIR = path.join(PACKAGE_DIR, 'rn-bridge');
// Makes the bridge available as `nodejs-mobile-react-native-reborn/rn-bridge` too.
const NODE_PACKAGE_DIR = path.join(__dirname, 'node-package');
const ADDON_MANIFEST = 'nodejs-mobile-addons.json';

function warnMissingProject(projectDir) {
  console.warn(
    `warning: [nodejs-mobile] ${projectDir} does not exist, so the app will not contain a Node.js project. ` +
      'Run "npx nodejs-mobile-react-native-reborn init" in the root directory of the app to create one.'
  );
}

function listProjectFiles(projectDir) {
  const files = listFiles(projectDir);
  // Placed in node_modules, so that both require() and import find it.
  for (const [file, source] of listFiles(BRIDGE_DIR)) {
    if (!file.startsWith('__tests__/')) {
      files.set(`node_modules/rn-bridge/${file}`, source);
    }
  }
  for (const [file, source] of listFiles(NODE_PACKAGE_DIR)) {
    files.set(`node_modules/nodejs-mobile-react-native-reborn/${file}`, source);
  }
  return files;
}

/** The files that take the place of the addons in the project. */
function describeAddons(addons, toLibraryPath) {
  const libraries = {};
  for (const { library, paths } of addons) {
    for (const file of paths) {
      libraries[file] = toLibraryPath(library);
    }
  }
  const generated = new Map();
  if (addons.length > 0) {
    generated.set(ADDON_MANIFEST, Buffer.from(JSON.stringify(libraries)));
    for (const file of Object.keys(libraries)) {
      // Packages check whether the file exists before they load it.
      generated.set(file, Buffer.alloc(0));
    }
  }
  return generated;
}

function packageForAndroid(options) {
  const { flavor, projectDir, skipAddons } = readConfig(options['app-dir']);
  const assetsDir = path.join(options['assets-dir'], 'nodejs-mobile');
  const jniLibsDir = options['jni-libs-dir'];
  emptyDirectory(options['assets-dir']);
  emptyDirectory(jniLibsDir);
  if (!fs.existsSync(projectDir)) {
    warnMissingProject(projectDir);
    return;
  }

  const files = separateAddons(listProjectFiles(projectDir));
  const toFileName = (library) => `lib${library}.so`;

  const allAddons = [];
  for (const abi of options.abis.split(',')) {
    const target = androidTarget(abi, {
      ndkDir: options['ndk-dir'],
      minSdk: Number(options['min-sdk']),
      libnodeDir: path.join(PACKAGE_DIR, 'android', 'libnode'),
      flavor,
    });
    const addons = collectAddons(files, target, {
      projectDir,
      skipAddons,
      cacheDir: options['cache-dir'],
    });
    for (const { library, source, paths } of addons) {
      const { pageSize } = inspectBinary(source);
      if (target.arch !== 'arm' && pageSize < 16384) {
        console.warn(
          `warning: [nodejs-mobile] ${paths[0] ?? library} does not support devices with 16 KB pages, which Google Play requires`
        );
      }
      const directory = path.join(jniLibsDir, abi);
      fs.mkdirSync(directory, { recursive: true });
      fs.copyFileSync(source, path.join(directory, toFileName(library)));
    }
    allAddons.push(...addons);
  }

  const contents = new Map(describeAddons(allAddons, toFileName));
  for (const [file, source] of files.others) {
    contents.set(file, fs.readFileSync(source));
  }
  const archive = create(
    [...contents].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
  const hash = createHash('sha256').update(archive).digest('hex');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(path.join(assetsDir, 'project.zip'), archive);
  fs.writeFileSync(path.join(assetsDir, 'project.sha256'), hash);
}

function createFramework({ library, source }, frameworksDir, minVersion, sdk) {
  const framework = path.join(frameworksDir, `${library}.framework`);
  const binary = path.join(framework, library);
  emptyDirectory(framework);
  fs.copyFileSync(source, binary);
  fs.chmodSync(binary, 0o755);
  run('install_name_tool', [
    '-id',
    `@rpath/${library}.framework/${library}`,
    binary,
  ]);
  const plist = {
    CFBundleDevelopmentRegion: 'en',
    CFBundleExecutable: library,
    CFBundleIdentifier: `org.nodejs-mobile.${library}`,
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: library,
    CFBundlePackageType: 'FMWK',
    CFBundleShortVersionString: '1.0',
    CFBundleVersion: '1',
    CFBundleSupportedPlatforms: [
      sdk === 'iphonesimulator' ? 'iPhoneSimulator' : 'iPhoneOS',
    ],
    MinimumOSVersion: minVersion,
  };
  run(
    'plutil',
    ['-convert', 'binary1', '-o', path.join(framework, 'Info.plist'), '-'],
    { input: JSON.stringify(plist) }
  );
  run('codesign', [
    '--force',
    '--timestamp=none',
    '--sign',
    process.env.EXPANDED_CODE_SIGN_IDENTITY || '-',
    framework,
  ]);
}

/** Changes whenever the app would get different files. */
function describeInput(files, target, settings) {
  const hash = createHash('sha256').update(target.id + target.toolchain);
  hash.update(JSON.stringify(settings));
  hash.update(process.env.EXPANDED_CODE_SIGN_IDENTITY ?? '');
  for (const file of listFiles(__dirname).values()) {
    hash.update(fs.readFileSync(file));
  }
  for (const [file, source] of files) {
    const { size, mtimeMs } = fs.statSync(source);
    hash.update(`\0${file}\0${source}\0${size}\0${mtimeMs}`);
  }
  return hash.digest('hex');
}

function packageForIos(env) {
  const iosDir = path.resolve(env.NODEJS_MOBILE_IOS_DIR);
  const appDir = env.NODEJS_MOBILE_APP_DIR ?? path.dirname(iosDir);
  const { flavor, projectDir, skipAddons } = readConfig(appDir);
  const outputDir = path.join(env.CODESIGNING_FOLDER_PATH, 'nodejs-project');
  if (!fs.existsSync(projectDir)) {
    fs.rmSync(outputDir, { recursive: true, force: true });
    warnMissingProject(projectDir);
    return;
  }

  const sdk = env.PLATFORM_NAME;
  const minVersion = env.IPHONEOS_DEPLOYMENT_TARGET;
  const target = iosTarget({
    sdk,
    minVersion,
    libnodeDir: path.join(PACKAGE_DIR, 'ios', 'libnode'),
    flavor,
  });
  const projectFiles = listProjectFiles(projectDir);
  const input = describeInput(projectFiles, target, [
    flavor,
    skipAddons,
    shouldCompile(projectDir),
  ]);
  const stateFile = path.join(env.TARGET_TEMP_DIR, 'nodejs-mobile.sha256');
  if (
    fs.existsSync(outputDir) &&
    fs.existsSync(stateFile) &&
    fs.readFileSync(stateFile, 'utf8') === input
  ) {
    return;
  }
  fs.rmSync(stateFile, { force: true });

  const files = separateAddons(projectFiles);
  const addons = collectAddons(files, target, {
    projectDir,
    skipAddons,
    cacheDir: path.join(iosDir, 'build', 'nodejs-mobile-addons'),
  });

  const frameworksDir = path.join(
    env.TARGET_BUILD_DIR,
    env.FRAMEWORKS_FOLDER_PATH
  );
  fs.mkdirSync(frameworksDir, { recursive: true });
  for (const name of fs.readdirSync(frameworksDir)) {
    if (name.startsWith('nodeaddon-')) {
      fs.rmSync(path.join(frameworksDir, name), { recursive: true });
    }
  }
  for (const addon of addons) {
    createFramework(addon, frameworksDir, minVersion, sdk);
  }

  emptyDirectory(outputDir);
  const generated = describeAddons(
    addons,
    (library) => `${library}.framework/${library}`
  );
  for (const [file, content] of generated) {
    const copy = path.join(outputDir, file);
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.writeFileSync(copy, content);
  }
  for (const [file, source] of files.others) {
    if (['macho', 'archive'].includes(detectFileFormat(source))) {
      // The App Store rejects apps that have compiled code outside of frameworks.
      console.log(`[nodejs-mobile] Leaving out ${file}, it cannot run on iOS`);
      continue;
    }
    const copy = path.join(outputDir, file);
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.copyFileSync(source, copy);
  }
  fs.mkdirSync(env.TARGET_TEMP_DIR, { recursive: true });
  fs.writeFileSync(stateFile, input);
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      'app-dir': { type: 'string' },
      'assets-dir': { type: 'string' },
      'jni-libs-dir': { type: 'string' },
      'cache-dir': { type: 'string' },
      'ndk-dir': { type: 'string' },
      'abis': { type: 'string' },
      'min-sdk': { type: 'string' },
    },
  });
  if (positionals[0] === 'android') {
    packageForAndroid(values);
  } else {
    packageForIos(process.env);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`error: [nodejs-mobile] ${error.message}`);
    process.exit(1);
  }
}

module.exports = { listProjectFiles, packageForAndroid, packageForIos };
