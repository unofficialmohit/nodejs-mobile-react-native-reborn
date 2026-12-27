'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Creates a temporary directory with files from `{ path: content }`. */
function createFiles(files) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'nodejs-mobile-'))
  );
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

/** A minimal 64-bit Android or Linux library. */
function createElf({ machine = 183, needed = ['libnode.so'], align = 16384 }) {
  const strings = Buffer.from(`\0${needed.join('\0')}\0`);
  const headers = 64 + 2 * 56;
  const dynamicSize = (needed.length + 2) * 16;
  const data = Buffer.alloc(headers + dynamicSize + strings.length);
  data.write('\x7fELF', 0, 'latin1');
  data[4] = 2;
  data.writeUInt16LE(machine, 18);
  data.writeBigUInt64LE(64n, 32);
  data.writeUInt16LE(56, 54);
  data.writeUInt16LE(2, 56);

  const segment = (at, type, offset, size) => {
    data.writeUInt32LE(type, at);
    data.writeBigUInt64LE(BigInt(offset), at + 8);
    data.writeBigUInt64LE(BigInt(offset), at + 16);
    data.writeBigUInt64LE(BigInt(size), at + 32);
    data.writeBigUInt64LE(BigInt(align), at + 48);
  };
  segment(64, 1, 0, data.length);
  segment(120, 2, headers, dynamicSize);

  let at = headers;
  const entry = (tag, value) => {
    data.writeBigUInt64LE(BigInt(tag), at);
    data.writeBigUInt64LE(BigInt(value), at + 8);
    at += 16;
  };
  let position = 1;
  for (const name of needed) {
    entry(1, position);
    position += name.length + 1;
  }
  entry(5, headers + dynamicSize);
  strings.copy(data, headers + dynamicSize);
  return data;
}

/** A minimal arm64 library for iOS (platform 2) or its simulator (7). */
function createMacho(platform) {
  const data = Buffer.alloc(56);
  data.writeUInt32LE(0xfeedfacf, 0);
  data.writeUInt32LE(0x0100000c, 4);
  data.writeUInt32LE(1, 16);
  data.writeUInt32LE(0x32, 32);
  data.writeUInt32LE(24, 36);
  data.writeUInt32LE(platform, 40);
  return data;
}

module.exports = { createElf, createFiles, createMacho };
