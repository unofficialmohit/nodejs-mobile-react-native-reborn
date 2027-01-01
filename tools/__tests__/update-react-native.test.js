'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { updateDependencies } = require('../update-react-native');

const TEMPLATE = {
  dependencies: { 'react': '20.0.0', 'react-native': '0.90.0' },
  devDependencies: {
    '@react-native-community/cli': '22.0.0',
    '@types/react': '^20.0.0',
    'typescript': '^7.0.0',
  },
};

const readPackageFile = (file) =>
  fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

it.each(['package.json', 'example/package.json'])(
  'moves everything of React Native in %s to the new version',
  (file) => {
    const text = readPackageFile(file);
    const old = JSON.parse(text);
    const result = JSON.parse(updateDependencies(text, '0.90.1', TEMPLATE));
    const all = { ...result.dependencies, ...result.devDependencies };
    for (const [name, version] of Object.entries(all)) {
      if (/^(react-native$|@react-native\/)/.test(name)) {
        expect([name, version]).toEqual([name, '0.90.1']);
      }
    }
    expect(all.react).toBe('20.0.0');
    expect(all['@types/react']).toBe('^20.0.0');
    // Apps with an older React Native still have to be able to install it.
    expect(result.peerDependencies).toEqual(old.peerDependencies);
    expect(result.devDependencies.typescript).toBe(
      old.devDependencies.typescript
    );
  }
);

it('takes the command line tools from the template', () => {
  const text = readPackageFile('example/package.json');
  const { devDependencies } = JSON.parse(
    updateDependencies(text, '0.90.1', TEMPLATE)
  );
  expect(devDependencies['@react-native-community/cli']).toBe('22.0.0');
  expect(() =>
    updateDependencies(text, '0.90.1', { dependencies: { react: '20.0.0' } })
  ).toThrow('The template of React Native has no');
});

it('changes nothing else in the files', () => {
  for (const file of ['package.json', 'example/package.json']) {
    const text = readPackageFile(file);
    const { dependencies, devDependencies } = JSON.parse(text);
    const version =
      devDependencies['react-native'] ?? dependencies['react-native'];
    const current = { dependencies, devDependencies };
    expect(updateDependencies(text, version, current)).toBe(text);
  }
});
