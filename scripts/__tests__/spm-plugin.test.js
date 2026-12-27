'use strict';

const fs = require('node:fs');
const path = require('node:path');

jest.mock('node:child_process', () => ({
  spawnSync: jest.fn(() => ({ status: 0 })),
}));

const { spawnSync } = require('node:child_process');
const manifest = require('../../package.json');
const plugin = require('../spm-plugin');
const { createFiles } = require('./helpers');

const PACKAGE_DIR = path.join(__dirname, '..', '..');

function createContext() {
  const projectRoot = createFiles({ 'package.json': '{}', 'ios/Podfile': '' });
  const appRoot = path.join(projectRoot, 'ios');
  const outputDir = path.join(appRoot, 'build', 'generated', 'autolinking');
  return { projectRoot, appRoot, outputDir, react: { packageRef: {} } };
}

it('is registered in package.json', () => {
  const { autolinkingPlugin } = manifest.swiftpmConfig;
  expect(require(path.join(PACKAGE_DIR, autolinkingPlugin))).toBe(plugin);
  expect(manifest.files).toContain('Package.swift');
});

it('links the Swift package into the build directory of the app', () => {
  const context = createContext();
  const { packageDependencies, productDependencies } = plugin(context);
  const [{ name, path: relative }] = packageDependencies;
  const link = path.resolve(context.outputDir, relative);

  expect(fs.realpathSync(link)).toBe(fs.realpathSync(PACKAGE_DIR));
  expect(path.isAbsolute(fs.readlinkSync(link))).toBe(false);
  expect(productDependencies).toEqual([{ name, package: name }]);
  // Package.swift expects this location.
  expect(path.relative(context.appRoot, link)).toBe(
    `build/nodejs-mobile/${name}`
  );

  const { ino } = fs.lstatSync(link);
  plugin(context);
  expect(fs.lstatSync(link).ino).toBe(ino);
});

it('adds a build phase that works on other computers', () => {
  const context = createContext();
  const [phase] = plugin(context).scriptPhases;
  expect(phase.alwaysOutOfDate).toBe(true);
  expect(phase.script).toContain('NODEJS_MOBILE_APP_DIR="$SRCROOT/.."');
  expect(phase.script).toContain('package-project.js" ios');
  expect(phase.script).toMatch(/NODEJS_MOBILE_PACKAGE_DIR="\$SRCROOT\/\.\.\//);
});

it('reports a failed download and unsupported setups', () => {
  const context = createContext();
  spawnSync.mockReturnValueOnce({ status: 1 });
  expect(() => plugin(context)).toThrow('could not be downloaded');
  const react = { packageRef: { url: 'https://example.com' } };
  expect(() => plugin({ ...context, react })).toThrow('not supported');
});
