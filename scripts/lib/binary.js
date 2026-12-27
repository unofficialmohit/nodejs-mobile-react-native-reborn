'use strict';

const fs = require('node:fs');

const ELF_MACHINES = { 40: 'arm', 62: 'x64', 183: 'arm64' };
const MACHO_CPUS = { 0x01000007: 'x64', 0x0100000c: 'arm64' };
const MACHO_PLATFORMS = { 1: 'macos', 2: 'ios', 7: 'ios-simulator' };

function readString(data, offset) {
  return data.toString('latin1', offset, data.indexOf(0, offset));
}

function parseElf(data) {
  const is64 = data[4] === 2;
  const word = (offset) =>
    is64 ? Number(data.readBigUInt64LE(offset)) : data.readUInt32LE(offset);
  const size = is64 ? 8 : 4;

  const headers = word(is64 ? 32 : 28);
  const headerSize = data.readUInt16LE(is64 ? 54 : 42);
  const headerCount = data.readUInt16LE(is64 ? 56 : 44);
  const segments = [];
  for (let i = 0; i < headerCount; i++) {
    const at = headers + i * headerSize;
    segments.push({
      type: data.readUInt32LE(at),
      offset: word(at + (is64 ? 8 : 4)),
      address: word(at + (is64 ? 16 : 8)),
      fileSize: word(at + (is64 ? 32 : 16)),
      align: word(at + (is64 ? 48 : 28)),
    });
  }
  const loads = segments.filter(({ type }) => type === 1);
  const toOffset = (address) => {
    const segment = loads.find(
      (item) =>
        address >= item.address && address < item.address + item.fileSize
    );
    return segment ? address - segment.address + segment.offset : 0;
  };

  const dynamic = segments.find(({ type }) => type === 2);
  const needed = [];
  let strings = 0;
  if (dynamic) {
    const end = dynamic.offset + dynamic.fileSize;
    for (let at = dynamic.offset; at < end; at += size * 2) {
      const tag = word(at);
      if (tag === 0) {
        break;
      } else if (tag === 1) {
        needed.push(word(at + size));
      } else if (tag === 5) {
        strings = toOffset(word(at + size));
      }
    }
  }
  return {
    format: 'elf',
    arch: ELF_MACHINES[data.readUInt16LE(18)],
    needed: needed.map((offset) => readString(data, strings + offset)),
    pageSize: Math.min(...loads.map(({ align }) => align)),
    // C++ names of V8. Addons that only use Node-API do not have them.
    usesV8: data.includes('_ZN2v8'),
  };
}

function parseMachoSlice(data) {
  const commandCount = data.readUInt32LE(16);
  let platform;
  let at = 32;
  for (let i = 0; i < commandCount; i++) {
    const command = data.readUInt32LE(at);
    if (command === 0x32) {
      platform = MACHO_PLATFORMS[data.readUInt32LE(at + 8)];
    } else if (command === 0x25) {
      platform ??= 'ios';
    } else if (command === 0x24) {
      platform ??= 'macos';
    }
    at += data.readUInt32LE(at + 4);
  }
  return { arch: MACHO_CPUS[data.readUInt32LE(4)], platform };
}

function parseMacho(data) {
  if (data.readUInt32LE(0) === 0xfeedfacf) {
    return { format: 'macho', slices: [parseMachoSlice(data)] };
  }
  const slices = [];
  const count = data.readUInt32BE(4);
  for (let i = 0; i < count; i++) {
    const slice = data.subarray(data.readUInt32BE(8 + i * 20 + 8));
    if (slice.readUInt32LE(0) === 0xfeedfacf) {
      slices.push(parseMachoSlice(slice));
    }
  }
  return { format: 'macho', slices };
}

/** Tells apart compiled code from other files by looking at the first bytes. */
function detectFormat(head) {
  if (head.length < 8) {
    return undefined;
  }
  const magic = head.readUInt32BE(0);
  if (magic === 0x7f454c46) {
    return 'elf';
  }
  if (magic === 0xcffaedfe || magic === 0xcefaedfe) {
    return 'macho';
  }
  // Java classes have the same magic number, followed by a version above 40.
  if (magic === 0xcafebabe && head.readUInt32BE(4) < 40) {
    return 'macho';
  }
  if (head.toString('latin1', 0, 8) === '!<arch>\n') {
    return 'archive';
  }
  return undefined;
}

function detectFileFormat(file) {
  const descriptor = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(8);
    const length = fs.readSync(descriptor, head, 0, 8, 0);
    return detectFormat(head.subarray(0, length));
  } finally {
    fs.closeSync(descriptor);
  }
}

/** Describes the platform that a compiled file was made for. */
function inspectBinary(file) {
  const data = fs.readFileSync(file);
  try {
    switch (detectFormat(data)) {
      case 'elf':
        return parseElf(data);
      case 'macho':
        return parseMacho(data);
      default:
        return { format: 'unknown' };
    }
  } catch (error) {
    if (error instanceof RangeError) {
      return { format: 'unknown' };
    }
    throw error;
  }
}

module.exports = { detectFileFormat, inspectBinary };
