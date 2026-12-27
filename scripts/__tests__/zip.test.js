'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { create, extract } = require('../lib/zip');
const { createFiles } = require('./helpers');

const FILES = [
  ['.hidden/ü.txt', Buffer.from('text '.repeat(1000))],
  ['_underscore/empty', Buffer.alloc(0)],
  ['a/b/random.bin', Buffer.from(Array.from({ length: 256 }, (_, i) => i))],
];

function write(archive) {
  return path.join(createFiles({ 'archive.zip': archive }), 'archive.zip');
}

it('extracts what it created', () => {
  const output = createFiles({});
  extract(write(create(FILES)), output);
  for (const [name, content] of FILES) {
    expect(fs.readFileSync(path.join(output, name))).toEqual(content);
  }
});

it('creates archives that other tools accept', () => {
  const python =
    'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.namelist()))';
  const output = execFileSync('python3', ['-c', python, write(create(FILES))]);
  expect(output.toString().trim()).toBe('3');
});

it('is reproducible', () => {
  expect(create(FILES)).toEqual(create(FILES));
});

it('refuses to write outside of the destination', () => {
  const file = write(create([['../evil', Buffer.from('x')]]));
  expect(() => extract(file, createFiles({}))).toThrow('Unexpected path');
});

it('detects damaged files', () => {
  const archive = create([['file', Buffer.from('abc')]]);
  archive[34] ^= 1;
  expect(() => extract(write(archive), createFiles({}))).toThrow('Damaged');
});
