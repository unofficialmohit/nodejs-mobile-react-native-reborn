/**
 * Wire format shared with `rn-bridge/codec.js`. Any change made here must be
 * made there too, the test suite checks both against each other.
 *
 * A message is the JSON array `[event, ...args]`. If it contains a BigInt the
 * JSON is prefixed with `!` and every BigInt is encoded as `{ "$bigint": "1" }`.
 * Objects that already have a `$bigint` or `$escaped` key are wrapped in
 * `{ "$escaped": ... }` so that they survive the round trip unchanged.
 */
const EXTENDED_PREFIX = '!';
const BIGINT_KEY = '$bigint';
const ESCAPED_KEY = '$escaped';

type JsonObject = Record<string, unknown>;

function needsEscape(value: object): boolean {
  return Object.hasOwn(value, BIGINT_KEY) || Object.hasOwn(value, ESCAPED_KEY);
}

function encodeValue(value: unknown, key: string): unknown {
  if (typeof value === 'bigint') {
    return { [BIGINT_KEY]: value.toString() };
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const { toJSON } = value as { toJSON?: unknown };
  if (typeof toJSON === 'function') {
    return encodeValue(toJSON.call(value, key), key);
  }
  if (
    value instanceof Number ||
    value instanceof String ||
    value instanceof Boolean
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => encodeValue(item, String(index)));
  }
  const encoded: JsonObject = {};
  for (const [name, item] of Object.entries(value)) {
    encoded[name] = encodeValue(item, name);
  }
  return needsEscape(value) ? { [ESCAPED_KEY]: encoded } : encoded;
}

function decodeObject(value: JsonObject): JsonObject {
  for (const name of Object.keys(value)) {
    value[name] = decodeValue(value[name]);
  }
  return value;
}

function decodeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(decodeValue);
  }
  const object = value as JsonObject;
  if (Object.hasOwn(object, BIGINT_KEY)) {
    return BigInt(object[BIGINT_KEY] as string);
  }
  if (Object.hasOwn(object, ESCAPED_KEY)) {
    return decodeObject(object[ESCAPED_KEY] as JsonObject);
  }
  return decodeObject(object);
}

function containsBigInt(value: unknown, seen: Set<object>): boolean {
  if (typeof value === 'bigint') {
    return true;
  }
  if (value === null || typeof value !== 'object' || seen.has(value)) {
    return false;
  }
  seen.add(value);
  return Object.values(value).some((item) => containsBigInt(item, seen));
}

export function encode(event: string, args: readonly unknown[]): string {
  const message = [event, ...args];
  try {
    return JSON.stringify(message);
  } catch (error) {
    // JSON.stringify also throws for circular structures. Those stay errors.
    if (!(error instanceof TypeError) || !containsBigInt(message, new Set())) {
      throw error;
    }
  }
  try {
    return EXTENDED_PREFIX + JSON.stringify(encodeValue(message, ''));
  } catch (error) {
    if (error instanceof RangeError) {
      throw new TypeError('Cannot send a circular structure');
    }
    throw error;
  }
}

export function decode(data: string): [event: string, ...args: unknown[]] {
  const decoded = data.startsWith(EXTENDED_PREFIX)
    ? decodeValue(JSON.parse(data.slice(EXTENDED_PREFIX.length)))
    : JSON.parse(data);
  return decoded as [string, ...unknown[]];
}
