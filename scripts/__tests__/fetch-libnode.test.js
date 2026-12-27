'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

jest.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));

const { configureHeaders, download } = require('../fetch-libnode');
const { createFiles } = require('./helpers');

const CONTENT = Buffer.alloc(1000, 'content');
const SHA256 = createHash('sha256').update(CONTENT).digest('hex');

let server;
let requests;

/** Serves CONTENT, but cuts every connection after `limit` bytes. */
async function serve(limit, { ranges = true, content = CONTENT } = {}) {
  requests = [];
  server = http.createServer((request, response) => {
    const { range } = request.headers;
    requests.push(range);
    const offset = ranges && range ? Number(range.match(/\d+/)[0]) : 0;
    const body = content.subarray(offset);
    response.writeHead(ranges && range ? 206 : 200, {
      'content-length': body.length,
    });
    response.write(body.subarray(0, limit), () => {
      if (body.length > limit) {
        setTimeout(() => response.destroy(), 5);
      } else {
        response.end();
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}/file.zip`;
}

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = undefined;
  }
});

it('continues an interrupted download', async () => {
  const file = path.join(createFiles({}), 'file.zip');
  await download(await serve(40), file, SHA256);
  expect(fs.readFileSync(file).equals(CONTENT)).toBe(true);
  expect(requests[0]).toBeUndefined();
  expect(requests.length).toBeGreaterThan(10);
  expect(requests.at(-1)).toMatch(/^bytes=\d+-$/);
  expect(fs.readdirSync(path.dirname(file))).toEqual(['file.zip']);
});

it('starts again if the server cannot continue', async () => {
  const file = path.join(createFiles({ 'file.zip.partial': 'x' }), 'file.zip');
  const url = await serve(CONTENT.length, { ranges: false });
  fs.writeFileSync(`${file}.${process.pid}.partial`, 'half');
  await download(url, file, SHA256);
  expect(requests).toEqual(['bytes=4-']);
  expect(fs.readFileSync(file).equals(CONTENT)).toBe(true);
});

it('never keeps a file with a wrong checksum', async () => {
  const file = path.join(createFiles({}), 'file.zip');
  const url = await serve(CONTENT.length, { content: Buffer.from('other') });
  await expect(download(url, file, SHA256)).rejects.toThrow('checksum');
  expect(requests).toHaveLength(10);
  expect(fs.readdirSync(path.dirname(file))).toEqual([]);
});

it('adds the settings of the lite library for Android to its headers', () => {
  const root = createFiles({ 'include/node/v8config.h': '#define X\n' });
  const read = () => fs.readFileSync(`${root}/include/node/v8config.h`, 'utf8');
  configureHeaders(root, 'android', 'full');
  configureHeaders(root, 'ios', 'lite');
  expect(read()).toBe('#define X\n');
  configureHeaders(root, 'android', 'lite');
  expect(read()).toMatch(
    /#ifdef __LP64__[^]*V8_COMPRESS_POINTERS[^]*#define X/
  );
});
