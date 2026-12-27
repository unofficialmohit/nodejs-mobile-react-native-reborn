'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { findDependencies, fingerprint } = require('../lib/compile');
const { createFiles } = require('./helpers');

const TARGET = { id: 'arm64-v8a', flavor: 'full', toolchain: '/ndk/clang' };

function createProject() {
  const root = createFiles({
    'node_modules/addon/package.json':
      '{"name":"addon","version":"1.0.0","dependencies":{"headers":"*","missing":"*"}}',
    'node_modules/addon/addon.cc': '// 1',
    'node_modules/headers/package.json':
      '{"name":"headers","version":"1.0.0","dependencies":{"@scope/nested":"*","addon":"*"}}',
    'node_modules/headers/node_modules/@scope/nested/package.json':
      '{"name":"@scope/nested","version":"3.0.0"}',
  });
  const directory = path.join(root, 'node_modules/addon');
  const file = path.join(directory, 'package.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const key = (target = TARGET) =>
    fingerprint(directory, findDependencies(directory, manifest), target);
  return { root, directory, manifest, key };
}

it('finds installed dependencies, also indirect and circular ones', () => {
  const { root, directory, manifest } = createProject();
  const found = findDependencies(directory, manifest);
  expect([...found].map(([name, item]) => [name, item.directory])).toEqual([
    ['headers', `${root}/node_modules/headers`],
    [
      '@scope/nested',
      `${root}/node_modules/headers/node_modules/@scope/nested`,
    ],
    ['addon', `${root}/node_modules/addon`],
  ]);
});

it('compiles again when something relevant changes', () => {
  const { root, key } = createProject();
  const first = key();
  expect(key()).toBe(first);
  expect(key({ ...TARGET, id: 'x86_64' })).not.toBe(first);
  expect(key({ ...TARGET, flavor: 'lite' })).not.toBe(first);

  fs.writeFileSync(
    `${root}/node_modules/headers/package.json`,
    '{"name":"headers","version":"2.0.0"}'
  );
  const second = key();
  expect(second).not.toBe(first);

  fs.writeFileSync(`${root}/node_modules/addon/addon.cc`, '// 2');
  expect(key()).not.toBe(second);
});
