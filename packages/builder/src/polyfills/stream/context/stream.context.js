import stream from 'node:stream';

export const { Duplex, Writable, Readable, Transform, PassThrough, Stream } = stream;
export const { prototype } = stream;
// used by the `node:stream/promises` polyfill, Next.js uses `pipeline` to read the body of a server action
export const { pipeline, finished, promises } = stream;

// `require('stream')` is the legacy `Stream` function in Node.js, and libraries rely on it being callable:
// readable-stream@3 (winston, ...) does `Stream.call(this)` and `inherits(Readable, Stream)`. So the polyfill must be
// a function that forwards to the real `Stream`, not a plain object.
function localStream(...args) {
  return Stream.apply(this, args);
}
Object.setPrototypeOf(localStream, Stream);
localStream.prototype = Stream.prototype;

// `promises` is an accessor inherited from `Stream`, so the values are defined as own properties instead of assigned
for (const [name, value] of Object.entries({
  pipeline,
  finished,
  promises,
  Duplex,
  Writable,
  Readable,
  Transform,
  PassThrough,
  Stream,
})) {
  Object.defineProperty(localStream, name, { value, writable: true, configurable: true, enumerable: true });
}

export default localStream;
