'use strict';

/**
 * Plugin for React Native's integration of Swift Package Manager. Adds the Swift
 * package to the app and does what a package cannot do itself: download Node.js
 * and add a build phase. CocoaPods apps get the same from the podspec and
 * react-native.config.js.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PACKAGE_DIR = path.join(__dirname, '..');
const SWIFT_NAME = 'NodejsMobileReactNativeReborn';

function fetchLibnode(appDir) {
  // A process of its own, because plugins cannot be asynchronous.
  const { status } = spawnSync(
    process.execPath,
    [path.join(__dirname, 'fetch-libnode.js'), 'ios', '--app-dir', appDir],
    { stdio: 'inherit' }
  );
  if (status !== 0) {
    throw new Error(
      'Node.js for iOS could not be downloaded, see the messages above.'
    );
  }
}

/**
 * Links this package into the build directory of the app, where Package.swift
 * finds React Native with relative paths. Returns the path of the link.
 */
function linkPackage(appRoot) {
  const link = path.join(appRoot, 'build', 'nodejs-mobile', SWIFT_NAME);
  const target = path.relative(
    fs.realpathSync(appRoot),
    fs.realpathSync(PACKAGE_DIR)
  );
  const relative = path.join('..', '..', target);
  // Xcode loses the package if an unchanged link is created again.
  const isCurrent =
    fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() &&
    fs.readlinkSync(link) === relative;
  if (!isCurrent) {
    fs.rmSync(link, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(relative, link);
  }
  return link;
}

/** `appRoot` is the directory of the Xcode project, `projectRoot` the one of package.json. */
module.exports = function plugin({ appRoot, projectRoot, outputDir, react }) {
  if (react?.packageRef.url) {
    throw new Error(
      'Loading React Native as a remote Swift package is not supported.'
    );
  }
  fetchLibnode(projectRoot);
  const link = linkPackage(appRoot);

  // Becomes part of the Xcode project, so it must not contain absolute paths.
  const fromXcodeProject = (directory) =>
    `$SRCROOT/${path.relative(fs.realpathSync(appRoot), fs.realpathSync(directory))}`;
  const script = fs.readFileSync(
    path.join(__dirname, 'ios-package-project.sh'),
    'utf8'
  );
  return {
    packageDependencies: [
      { name: SWIFT_NAME, path: path.relative(outputDir, link) },
    ],
    productDependencies: [{ name: SWIFT_NAME, package: SWIFT_NAME }],
    scriptPhases: [
      {
        id: 'nodejs-mobile-react-native-reborn/package-project',
        name: '[nodejs-mobile] Package Node.js project',
        script: [
          `export NODEJS_MOBILE_PACKAGE_DIR="${fromXcodeProject(PACKAGE_DIR)}"`,
          `export NODEJS_MOBILE_APP_DIR="${fromXcodeProject(projectRoot)}"`,
          script,
        ].join('\n'),
        position: 'end',
        alwaysOutOfDate: true,
      },
    ],
  };
};
