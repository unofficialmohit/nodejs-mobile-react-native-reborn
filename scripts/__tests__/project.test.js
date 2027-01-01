'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { readConfig } = require('../lib/config');
const { listFiles } = require('../lib/project');
const { createFiles } = require('./helpers');

describe('listFiles', () => {
  it('keeps unusual names and leaves out what an app does not need', () => {
    const root = createFiles({
      'main.js': '',
      '.env': '',
      '_private/x.js': '',
      'data.gz': '',
      '.npmrc': 'token',
      '.git/HEAD': '',
      'node_modules/.bin/tool': '',
      'node_modules/a/build/index.js': '',
      'node_modules/b/binding.gyp': '',
      'node_modules/b/build/Release/b.node': '',
      'node_modules/b/x.o': '',
    });
    expect([...listFiles(root).keys()]).toEqual([
      '.env',
      '_private/x.js',
      'data.gz',
      'main.js',
      'node_modules/a/build/index.js',
      'node_modules/b/binding.gyp',
    ]);
  });

  it('follows links, but not in circles', () => {
    const root = createFiles({
      'project/main.js': '',
      'shared/index.js': '',
    });
    const project = path.join(root, 'project');
    fs.symlinkSync(path.join(root, 'shared'), path.join(project, 'linked'));
    fs.symlinkSync(project, path.join(root, 'shared', 'back'));
    expect([...listFiles(project).keys()]).toEqual([
      'linked/index.js',
      'main.js',
    ]);
  });
});

describe('readConfig', () => {
  const read = (settings) =>
    readConfig(
      createFiles({
        'package.json': JSON.stringify({ 'nodejs-mobile': settings }),
      })
    );

  it('has defaults', () => {
    const root = createFiles({});
    expect(readConfig(root)).toEqual({
      projectDir: path.join(root, 'nodejs-assets', 'nodejs-project'),
      skipAddons: [],
    });
  });

  it('reads settings and warns about the flavor that no longer exists', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(read({ flavor: 'full', skipAddons: ['a'] })).toMatchObject({
      skipAddons: ['a'],
    });
    expect(warn).not.toHaveBeenCalled();
    read({ flavor: 'lite' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"lite"'));
    warn.mockRestore();
  });
});
