import * as originalUtil from 'unenv/node/util';

export * from 'unenv/node/util';

const isCryptoKey = (val) => typeof CryptoKey !== 'undefined' && val instanceof CryptoKey;

// eslint-disable-next-line no-undef
const isKeyObject = (val) => typeof KeyObject !== 'undefined' && val instanceof KeyObject;

export const types = {
  ...originalUtil.types,
  isCryptoKey,
  isKeyObject,
};

// `util.debuglog()` of unenv is always enabled, so libraries that call it (e.g. readable-stream@3 with
// `debuglog('stream')`) print their debug output on every request. In Node.js it is off unless the section is listed
// in NODE_DEBUG (comma or space separated, case-insensitive, `*` is a wildcard).
const isSectionEnabled = (section) => {
  const nodeDebug = typeof process !== 'undefined' ? process.env?.NODE_DEBUG : undefined;
  if (!nodeDebug) return false;

  return nodeDebug
    .split(/[\s,]+/)
    .filter(Boolean)
    .some((pattern) => {
      const source = pattern.replace(/[|\\{}()[\]^$+?.]/g, '\\$&').replace(/\*/g, '.*');
      return new RegExp(`^${source}$`, 'i').test(section);
    });
};

export const debuglog = (section, callback) => {
  const log = originalUtil.debuglog(section, callback);
  const debuglogFn = (...args) => {
    if (debuglogFn.enabled) log(...args);
  };
  // Read NODE_DEBUG on each call, the variable can be set after the module is loaded
  Object.defineProperty(debuglogFn, 'enabled', { get: () => isSectionEnabled(section), enumerable: true });
  return debuglogFn;
};

export const debug = debuglog;

export default {
  ...originalUtil,
  debuglog,
  debug,
  types,
};
