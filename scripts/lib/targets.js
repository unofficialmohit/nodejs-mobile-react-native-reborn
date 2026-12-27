'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ANDROID_ABIS = {
  'arm64-v8a': { arch: 'arm64', triple: 'aarch64-linux-android' },
  'armeabi-v7a': { arch: 'arm', triple: 'armv7a-linux-androideabi' },
  'x86_64': { arch: 'x64', triple: 'x86_64-linux-android' },
};

/** The lowest Android version that the Node.js library supports. */
const MIN_ANDROID_SDK = 24;

function findNdkTools(ndkDir) {
  if (!ndkDir) {
    return undefined;
  }
  const prebuilt = path.join(ndkDir, 'toolchains', 'llvm', 'prebuilt');
  const [host] = fs.existsSync(prebuilt)
    ? fs.readdirSync(prebuilt).filter((name) => !name.startsWith('.'))
    : [];
  return host && path.join(prebuilt, host, 'bin');
}

function androidTarget(abi, { ndkDir, minSdk, libnodeDir, flavor }) {
  const { arch, triple } = ANDROID_ABIS[abi];
  const tools = findNdkTools(ndkDir) ?? '';
  const clang = path.join(
    tools,
    `${triple}${Math.max(minSdk, MIN_ANDROID_SDK)}-clang`
  );
  return {
    platform: 'android',
    id: abi,
    arch,
    flavor,
    compressesPointers: flavor === 'lite' && arch !== 'arm',
    libnodeDir,
    toolchain: clang,
    gypFormat: 'make-android',
    gypVariables: {
      OS: 'android',
      android_ndk_path: ndkDir ?? '',
      libnode_dir: path.join(libnodeDir, 'bin', abi),
    },
    env: {
      CC: clang,
      CXX: `${clang}++`,
      LINK: `${clang}++`,
      AR: path.join(tools, 'llvm-ar'),
      RANLIB: path.join(tools, 'llvm-ranlib'),
    },
  };
}

function iosTarget({ sdk, minVersion, libnodeDir, flavor }) {
  const isSimulator = sdk === 'iphonesimulator';
  const platformName = isSimulator ? 'ios-simulator' : 'ios';
  const flags = `-target arm64-apple-ios${minVersion}${isSimulator ? '-simulator' : ''}`;
  return {
    platform: 'ios',
    id: `${platformName}-arm64`,
    arch: 'arm64',
    machoPlatform: platformName,
    flavor,
    libnodeDir,
    toolchain: flags,
    gypFormat: 'make-mac',
    gypVariables: {
      OS: 'ios',
      mobile_sdk: sdk,
      iossim: String(isSimulator),
      libnode_dir: path.join(
        libnodeDir,
        'NodeMobile.xcframework',
        isSimulator ? 'ios-arm64-simulator' : 'ios-arm64'
      ),
    },
    env: {
      CC: `xcrun --sdk ${sdk} clang ${flags}`,
      CXX: `xcrun --sdk ${sdk} clang++ ${flags}`,
      LINK: `xcrun --sdk ${sdk} clang++ ${flags}`,
    },
  };
}

module.exports = { androidTarget, iosTarget, findNdkTools };
