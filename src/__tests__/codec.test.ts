import * as reactNative from '../codec';

const node = require('../../rn-bridge/codec') as typeof reactNative;

const values: [string, unknown][] = [
  ['null', null],
  ['text with emoji and a lone surrogate', 'héllo 👋🏽 \ud83d end\u0000'],
  ['nested data', { a: [1, 'b', { c: true, d: null }], e: 1.5 }],
  ['BigInt', 12345678901234567890n],
  ['nested BigInt', { list: [1n, { deep: -2n }], other: 'x' }],
  ['keys that look like the encoding', { $bigint: 'no', $escaped: { n: 1 } }],
  ['such keys next to a BigInt', { n: 1n, o: { $bigint: 'no', $escaped: 5n } }],
  ['boxed primitives next to a BigInt', [1n, 'text', 3]],
];

const pairs: [string, typeof reactNative, typeof reactNative][] = [
  ['React Native to Node.js', reactNative, node],
  ['Node.js to React Native', node, reactNative],
];

describe.each(pairs)('%s', (_direction, sender, receiver) => {
  it.each(values)('keeps %s', (_name, value) => {
    const data = sender.encode('event', [value, 'last']);
    expect(receiver.decode(data)).toEqual(['event', value, 'last']);
  });

  it('serializes dates like JSON, also next to a BigInt', () => {
    const date = new Date(0);
    const expected = date.toJSON();
    expect(receiver.decode(sender.encode('e', [date]))).toEqual([
      'e',
      expected,
    ]);
    expect(receiver.decode(sender.encode('e', [1n, { date }]))).toEqual([
      'e',
      1n,
      { date: expected },
    ]);
  });

  it('rejects circular structures', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => sender.encode('e', [circular])).toThrow(TypeError);
    circular.big = 1n;
    expect(() => sender.encode('e', [circular])).toThrow(TypeError);
  });
});

it('produces identical data on both sides', () => {
  for (const [, value] of values) {
    expect(reactNative.encode('e', [value])).toBe(node.encode('e', [value]));
  }
});
