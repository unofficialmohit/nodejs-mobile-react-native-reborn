'use strict';

const fs = require('node:fs');
const path = require('node:path');

const release = require('../../node-release.json');
const {
  describeRelease,
  requireSameIosVersion,
  updateNodeVersion,
} = require('../update-node');

const readPackageFile = (file) =>
  fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

it('describes the current release like node-release.json does', () => {
  const { android, ios, headers } = release.downloads;
  const list = (...files) =>
    files.map(({ file, sha256 }) => `${sha256}  ${file}\n`).join('');
  const checksums = { library: list(ios, android), node: list(headers) };
  expect(describeRelease(release.version, release.node, checksums)).toEqual(
    release
  );
  expect(() =>
    describeRelease(release.version, release.node, {
      ...checksums,
      library: list(ios),
    })
  ).toThrow(`There is no checksum for ${android.file}`);
});

it('updates the version of Node.js in the documentation', () => {
  const text =
    'Node.js 26.15.1, Node.js 26, API 26, [26](x/latest-v26.x/api), /v26.0.0';
  expect(updateNodeVersion(text, '26.15.1', '26.16.0')).toBe(
    'Node.js 26.16.0, Node.js 26, API 26, [26](x/latest-v26.x/api), /v26.0.0'
  );
  expect(updateNodeVersion(text, '26.15.1', '27.2.0')).toBe(
    'Node.js 27.2.0, Node.js 27, API 26, [26](x/latest-v27.x/api), /v27.0.0'
  );
  // Otherwise an update would leave the old version there.
  expect(readPackageFile('README.md')).toContain(`Node.js ${release.node} `);
});

it('refuses a library that needs another version of iOS', () => {
  const packageSwift = readPackageFile('Package.swift');
  const podspec = "s.platform = :ios, '16.5'";
  expect(() => requireSameIosVersion(podspec, packageSwift)).not.toThrow();
  expect(() =>
    requireSameIosVersion(podspec.replace('16.5', '18.0'), packageSwift)
  ).toThrow('needs iOS 18.0');
});
