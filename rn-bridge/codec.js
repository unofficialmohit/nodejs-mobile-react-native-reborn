'use strict';

/**
 * Wire format shared with `src/codec.ts`, which documents it. Any change made
 * here must be made there too.
 */
const EXTENDED_PREFIX = '!';
const BIGINT_KEY = '$bigint';
const ESCAPED_KEY = '$escaped';

function needsEscape(value) {
  return Object.hasOwn(value, BIGINT_KEY) || Object.hasOwn(value, ESCAPED_KEY);
}

function encodeValue(value, key) {
  if (typeof value === 'bigint') {
    return { [BIGINT_KEY]: value.toString() };
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof value.toJSON === 'function') {
    return encodeValue(value.toJSON(key), key);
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
  const encoded = {};
  for (const [name, item] of Object.entries(value)) {
    encoded[name] = encodeValue(item, name);
  }
  return needsEscape(value) ? { [ESCAPED_KEY]: encoded } : encoded;
}

function decodeObject(value) {
  for (const name of Object.keys(value)) {
    value[name] = decodeValue(value[name]);
  }
  return value;
}

function decodeValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(decodeValue);
  }
  if (Object.hasOwn(value, BIGINT_KEY)) {
    return BigInt(value[BIGINT_KEY]);
  }
  if (Object.hasOwn(value, ESCAPED_KEY)) {
    return decodeObject(value[ESCAPED_KEY]);
  }
  return decodeObject(value);
}

function containsBigInt(value, seen) {
  if (typeof value === 'bigint') {
    return true;
  }
  if (value === null || typeof value !== 'object' || seen.has(value)) {
    return false;
  }
  seen.add(value);
  return Object.values(value).some((item) => containsBigInt(item, seen));
}

function encode(event, args) {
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

function decode(data) {
  return data.startsWith(EXTENDED_PREFIX)
    ? decodeValue(JSON.parse(data.slice(EXTENDED_PREFIX.length)))
    : JSON.parse(data);
}

module.exports = { encode, decode };
