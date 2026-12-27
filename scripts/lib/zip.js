'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_ARCHIVE = 0x06054b50;
const STORED = 0;
const DEFLATED = 8;
const UTF8_NAMES = 0x0800;
const MAX_ENTRIES = 0xffff;
const FIXED_DATE = 0x0021; // 1980-01-01, keeps archives reproducible.

function findEnd(archive) {
  for (let i = archive.length - 22; i >= 0; i--) {
    if (archive.readUInt32LE(i) === END_OF_ARCHIVE) {
      return i;
    }
  }
  throw new Error('Not a zip archive');
}

function* readEntries(archive) {
  const end = findEnd(archive);
  const count = archive.readUInt16LE(end + 10);
  let position = archive.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (archive.readUInt32LE(position) !== CENTRAL_HEADER) {
      throw new Error('Damaged zip archive');
    }
    const method = archive.readUInt16LE(position + 10);
    const crc = archive.readUInt32LE(position + 16);
    const compressedSize = archive.readUInt32LE(position + 20);
    const nameLength = archive.readUInt16LE(position + 28);
    const extraLength = archive.readUInt16LE(position + 30);
    const commentLength = archive.readUInt16LE(position + 32);
    const mode = archive.readUInt32LE(position + 38) >>> 16;
    const header = archive.readUInt32LE(position + 42);
    const name = archive.toString(
      'utf8',
      position + 46,
      position + 46 + nameLength
    );
    const start =
      header +
      30 +
      archive.readUInt16LE(header + 26) +
      archive.readUInt16LE(header + 28);
    yield {
      name,
      mode,
      read() {
        const raw = archive.subarray(start, start + compressedSize);
        if (method !== STORED && method !== DEFLATED) {
          throw new Error(`Unsupported compression in ${name}`);
        }
        const data = method === STORED ? raw : zlib.inflateRawSync(raw);
        if (zlib.crc32(data) !== crc) {
          throw new Error(`Damaged file in archive: ${name}`);
        }
        return data;
      },
    };
    position += 46 + nameLength + extraLength + commentLength;
  }
}

/** Extracts an archive into a directory. */
function extract(file, destination) {
  const root = path.resolve(destination);
  for (const entry of readEntries(fs.readFileSync(file))) {
    const target = path.resolve(root, entry.name);
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Error(`Unexpected path in archive: ${entry.name}`);
    }
    if (entry.name.endsWith('/')) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.read(), {
      mode: entry.mode & 0o111 ? 0o755 : 0o644,
    });
  }
}

/**
 * Creates an archive from `[name, content]` pairs. The same input always results
 * in the same bytes.
 */
function create(files) {
  if (files.length > MAX_ENTRIES) {
    throw new Error(
      `The Node.js project has ${files.length} files, the limit is ${MAX_ENTRIES}. ` +
        'Bundle it into fewer files, for example with esbuild.'
    );
  }
  const chunks = [];
  const directory = [];
  let offset = 0;

  for (const [name, content] of files) {
    const encodedName = Buffer.from(name);
    const deflated = zlib.deflateRawSync(content);
    const isSmaller = deflated.length < content.length;
    const data = isSmaller ? deflated : content;

    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(UTF8_NAMES, 2);
    common.writeUInt16LE(isSmaller ? DEFLATED : STORED, 4);
    common.writeUInt16LE(FIXED_DATE, 8);
    common.writeUInt32LE(zlib.crc32(content), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(content.length, 18);
    common.writeUInt16LE(encodedName.length, 22);

    const local = Buffer.alloc(4);
    local.writeUInt32LE(LOCAL_HEADER);
    chunks.push(local, common, encodedName, data);

    const central = Buffer.alloc(6);
    central.writeUInt32LE(CENTRAL_HEADER);
    central.writeUInt16LE(20, 4);
    const attributes = Buffer.alloc(14);
    attributes.writeUInt32LE(offset, 10);
    directory.push(central, common, attributes, encodedName);

    offset += 30 + encodedName.length + data.length;
  }

  const directorySize = directory.reduce((sum, item) => sum + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_OF_ARCHIVE);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...directory, end]);
}

module.exports = { create, extract, readEntries };
