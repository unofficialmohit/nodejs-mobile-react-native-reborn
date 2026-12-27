'use strict';

jest.mock('../lib/compile', () => ({
  compile: jest.fn(({ manifest }) => [`/compiled/${manifest.name}.node`]),
  createLoader: jest.fn((library) => `/loaders/${library}.so`),
}));

const { collectAddons, separateAddons } = require('../lib/addons');
const { detectFileFormat, inspectBinary } = require('../lib/binary');
const { compile } = require('../lib/compile');
const { listFiles } = require('../lib/project');
const { createElf, createFiles, createMacho } = require('./helpers');

const ANDROID = { platform: 'android', arch: 'arm64' };
const IOS = { platform: 'ios', arch: 'arm64', machoPlatform: 'ios' };
const SIMULATOR = { ...IOS, machoPlatform: 'ios-simulator' };

const GLIBC = createElf({ needed: ['libc.so.6'] });

function collect(files, target, options = {}) {
  const projectDir = createFiles(files);
  return collectAddons(separateAddons(listFiles(projectDir)), target, {
    projectDir,
    cacheDir: projectDir,
    skipAddons: [],
    ...options,
  });
}

const paths = (addons) => addons.map((addon) => addon.paths);

beforeEach(() => compile.mockClear());

describe('inspectBinary', () => {
  it('reads libraries for Android and iOS', () => {
    const root = createFiles({
      'a.node': createElf({ needed: ['libnode.so', 'libc.so'], align: 4096 }),
      'b.node': createMacho(7),
      'c.node': 'text',
    });
    expect(inspectBinary(`${root}/a.node`)).toEqual({
      format: 'elf',
      arch: 'arm64',
      needed: ['libnode.so', 'libc.so'],
      pageSize: 4096,
      usesV8: false,
    });
    expect(inspectBinary(`${root}/b.node`)).toEqual({
      format: 'macho',
      slices: [{ arch: 'arm64', platform: 'ios-simulator' }],
    });
    expect(inspectBinary(`${root}/c.node`)).toEqual({ format: 'unknown' });
    expect(detectFileFormat(`${root}/c.node`)).toBeUndefined();
  });
});

describe('collectAddons', () => {
  const PACKAGE = {
    'node_modules/a/package.json': '{"name":"a","gypfile":false}',
    'node_modules/a/binding.gyp': '{}',
  };
  const PREBUILDS = {
    ...PACKAGE,
    'node_modules/a/prebuilds/android-arm64/a.node': createElf({}),
    'node_modules/a/prebuilds/android-arm/a.node': createElf({ machine: 40 }),
    'node_modules/a/prebuilds/linux-arm64/a.node': createElf({}),
    'node_modules/a/prebuilds/ios-arm64/a.node': createMacho(2),
    'node_modules/a/prebuilds/ios-arm64-simulator/a.node': createMacho(7),
  };

  it('uses the prebuilt file for the target', () => {
    expect(paths(collect(PREBUILDS, ANDROID))).toEqual([
      [
        'node_modules/a/prebuilds/android-arm64/a.node',
        'node_modules/a/build/Release/a.node',
      ],
    ]);
    const [device] = collect(PREBUILDS, IOS);
    const [simulator] = collect(PREBUILDS, SIMULATOR);
    expect(device.source).toMatch('ios-arm64/a.node');
    expect(simulator.source).toMatch('ios-arm64-simulator/a.node');
    expect(simulator.paths).toEqual(device.paths);
    expect(compile).not.toHaveBeenCalled();
  });

  it('names a library alike for all architectures', () => {
    const [arm64] = collect(PREBUILDS, ANDROID);
    const [arm] = collect(PREBUILDS, { platform: 'android', arch: 'arm' });
    expect(arm.library).toBe(arm64.library);
  });

  it('compiles packages that only have files for computers', () => {
    const files = {
      ...PACKAGE,
      'node_modules/a/prebuilds/linux-arm64/a.node': GLIBC,
      'node_modules/a/prebuilds/darwin-arm64/a.node': createMacho(1),
    };
    for (const target of [ANDROID, IOS]) {
      expect(paths(collect(files, target))).toEqual([
        ['node_modules/a/build/Release/a.node'],
      ]);
    }
  });

  it('compiles addons that need other settings than their prebuilt files', () => {
    const files = {
      ...PACKAGE,
      'node_modules/a/prebuilds/android-arm64/a.node': createElf({
        needed: ['libnode.so', '_ZN2v811HandleScopeC1EPNS_7IsolateE'],
      }),
    };
    collect(files, { ...ANDROID, compressesPointers: false });
    expect(compile).not.toHaveBeenCalled();
    collect(files, { ...ANDROID, compressesPointers: true });
    expect(compile).toHaveBeenCalledTimes(1);
    // Addons for Node-API work with every library.
    collect(PREBUILDS, { ...ANDROID, compressesPointers: true });
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it('does not compile when that is turned off', () => {
    expect(collect(PACKAGE, ANDROID, { skipAddons: ['a'] })).toEqual([]);
    process.env.NODEJS_MOBILE_BUILD_NATIVE_MODULES = '0';
    try {
      expect(collect(PACKAGE, ANDROID)).toEqual([]);
    } finally {
      delete process.env.NODEJS_MOBILE_BUILD_NATIVE_MODULES;
    }
    expect(compile).not.toHaveBeenCalled();
  });

  it('adds a loader for addons that do not link to Node.js', () => {
    const [loader, addon] = collect(
      { 'x/x.android-arm64.node': createElf({ needed: ['libc.so'] }) },
      ANDROID
    );
    expect(loader.source).toMatch('/loaders/');
    expect(loader.paths).toEqual(['x/x.android-arm64.node']);
    expect(addon.library).toBe(`${loader.library}-addon`);
    expect(addon.paths).toEqual([]);
  });

  it('supports the directories that nodejs-mobile-gyp creates for iOS', () => {
    const [addon] = collect(
      { 'node_modules/a/prebuilds/ios-arm64/a.node/a': createMacho(2) },
      IOS
    );
    expect(addon.source).toMatch('a.node/a');
    expect(addon.paths[0]).toBe('node_modules/a/prebuilds/ios-arm64/a.node');
  });

  it('ignores a binding.gyp that is not part of a package', () => {
    expect(collect({ 'a/deps/binding.gyp': '{}' }, ANDROID)).toEqual([]);
  });
});
