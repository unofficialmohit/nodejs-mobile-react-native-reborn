'use strict';

const fs = require('node:fs');
const path = require('node:path');

const release = require('../../node-release.json');
const {
  compareVersions,
  describeRelease,
  requireSameIosVersion,
  updateChangelog,
  updateNodeVersion,
} = require('../update-node');

const readPackageFile = (file) =>
  fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

it('compares versions by their numbers', () => {
  expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
  expect(compareVersions('1.0.1', '1.1.0')).toBeLessThan(0);
  expect(compareVersions('1.0.1', '1.0.1')).toBe(0);
});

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

describe('updateChangelog', () => {
  const CHANGELOG = '# Changelog\n\n## 0.2.0\n\n- B\n\n## 0.1.2\n\n- A\n';

  it('starts a new section after a release', () => {
    expect(updateChangelog(CHANGELOG, '0.2.0', false, '- C')).toEqual({
      version: '0.2.1',
      changelog:
        '# Changelog\n\n## 0.2.1\n\n- C\n\n## 0.2.0\n\n- B\n\n## 0.1.2\n\n- A\n',
    });
  });

  it('adds to the section of changes that were not released yet', () => {
    expect(updateChangelog(CHANGELOG, '0.1.2', true, '- C')).toEqual({
      version: '0.2.0',
      changelog: '# Changelog\n\n## 0.2.0\n\n- B\n- C\n\n## 0.1.2\n\n- A\n',
    });
  });

  it('shows in the version that there is a new major version of Node.js', () => {
    const versionAfter = (current) =>
      updateChangelog(`## ${current}\n`, current, true, '- C').version;
    expect(versionAfter('0.2.3')).toBe('0.3.0');
    expect(versionAfter('1.2.3')).toBe('2.0.0');
  });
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
