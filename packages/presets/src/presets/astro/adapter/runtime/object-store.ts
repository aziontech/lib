/**
 * Text objects in the Object Storage bucket bound to the function.
 *
 * Three facts about the bucket shape everything built on this module (measured in production, December 2026):
 * - `put` is slow: about 0.8 s, up to 1.8 s.
 * - A key that was read stays cached for about 30 s. If it is overwritten or deleted in that time, readers still
 *   get the old object. A key that never existed is not cached: it is readable as soon as it is written.
 * - There is no listing by prefix: `list` returns every key of the bucket.
 *
 * So callers write each value to a new key instead of overwriting one, and use overwritten keys only where a
 * stale read is harmless.
 */
export interface ObjectStore {
  /** The object, or `undefined` when there is none under `key`. */
  get(key: string): Promise<string | undefined>;
  put(key: string, value: string): Promise<void>;
  /** Deletes the object. Deleting a missing object is not an error. */
  delete(key: string): Promise<void>;
  /** Every key of the bucket. */
  list(): Promise<string[]>;
}

interface AzionStorageObject {
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface AzionStorageBucket {
  get(key: string): Promise<AzionStorageObject>;
  put(key: string, value: ArrayBuffer, options?: Record<string, string>): Promise<unknown>;
  delete(key: string): Promise<unknown>;
  list(): Promise<{ entries?: { key: string }[] }>;
}

interface AzionGlobals {
  Azion?: { Storage?: new (bucket: string) => AzionStorageBucket };
  AZION_BUCKET_NAME?: string;
  AZION_BUCKET_PREFIX?: string;
}

const azionGlobals = () => globalThis as unknown as AzionGlobals;

/** "Object not found" in production; `azion dev` reads the file system and reports ENOENT. */
const NOT_FOUND = /not found|no such file|ENOENT/i;

const isNotFound = (error: unknown) => NOT_FOUND.test(String((error as Error)?.message ?? error));

/**
 * Prefix of the current deploy in the bucket. The Azion CLI changes it on every deploy,
 * so a key that includes it is left behind by the next deploy.
 */
export function getDeployId(): string {
  return azionGlobals().AZION_BUCKET_PREFIX || 'local';
}

/** The bucket bound to the function, or `undefined` when there is none (`astro dev`, or a function without the binding). */
export function getBoundObjectStore(): ObjectStore | undefined {
  const { Azion, AZION_BUCKET_NAME } = azionGlobals();
  if (!Azion?.Storage || !AZION_BUCKET_NAME) return undefined;

  const bucket = new Azion.Storage(AZION_BUCKET_NAME);
  return {
    async get(key) {
      try {
        const object = await bucket.get(key);
        return new TextDecoder().decode(await object.arrayBuffer());
      } catch (error) {
        // Any other failure must reach the caller: reading "nothing" for a session would sign the user out
        if (isNotFound(error)) return undefined;
        throw error;
      }
    },
    async put(key, value) {
      const bytes = new TextEncoder().encode(value);
      await bucket.put(key, bytes.buffer as ArrayBuffer, { 'content-type': 'application/json' });
    },
    async delete(key) {
      try {
        await bucket.delete(key);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    },
    async list() {
      const { entries = [] } = await bucket.list();
      return entries.map((entry) => entry.key);
    },
  };
}

/** A store that lives in the memory of the process: for `astro dev` and for tests. */
export function createMemoryObjectStore(objects = new Map<string, string>()): ObjectStore {
  return {
    async get(key) {
      return objects.get(key);
    },
    async put(key, value) {
      objects.set(key, value);
    },
    async delete(key) {
      objects.delete(key);
    },
    async list() {
      return [...objects.keys()];
    },
  };
}

/** A map that drops its least recently used entry when it grows past `max`. */
export class LruMap<Value> {
  readonly #entries = new Map<string, Value>();
  readonly #max: number;

  constructor(max: number) {
    this.#max = Math.max(1, max);
  }

  get(key: string): Value | undefined {
    const value = this.#entries.get(key);
    if (value !== undefined) {
      this.#entries.delete(key);
      this.#entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: Value): void {
    this.#entries.delete(key);
    if (this.#entries.size >= this.#max) {
      const oldest = this.#entries.keys().next().value;
      if (oldest !== undefined) this.#entries.delete(oldest);
    }
    this.#entries.set(key, value);
  }

  delete(key: string): void {
    this.#entries.delete(key);
  }

  get size(): number {
    return this.#entries.size;
  }
}
