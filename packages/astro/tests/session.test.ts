import { describe, expect, it, jest } from '@jest/globals';
import { createMemoryObjectStore } from '../src/runtime/object-store';
import { createRevision, headKey, revisionKey } from '../src/runtime/session-revision';
import { cleanupExpiredSessions, createSessionDriver } from '../src/session';
import { asRequest, createStaleReadStore } from './helpers';

const ID = '0b7c1a52-3f0e-4c57-9d53-0a4f3a1e2b6c';
const PREFIX = 'astro-sessions';

function setup() {
  const store = createStaleReadStore();
  const driver = createSessionDriver({}, () => store);
  return { store, driver, revisionsOf: () => [...store.objects.keys()].filter((key) => !key.endsWith('/head')) };
}

/** One request of a browser: reads the session, optionally writes it, and returns the cookie to send next. */
async function visit(
  driver: ReturnType<typeof createSessionDriver>,
  cookie: { id: string; revision: string } | undefined,
  write?: string,
) {
  const { result, context } = await asRequest(async () => {
    const read = await driver.getItem(ID);
    if (write !== undefined) await driver.setItem(ID, write);
    return read;
  }, cookie);
  const outgoing = context.outgoingRevision;
  return {
    read: result,
    cookie: outgoing ? (outgoing.revision ? { id: outgoing.id, revision: outgoing.revision } : undefined) : cookie,
  };
}

describe('session driver', () => {
  it('returns null for a session that does not exist', async () => {
    const { driver } = setup();
    expect((await visit(driver, undefined)).read).toBeNull();
  });

  it('writes a new session to a revision and tells the browser which', async () => {
    const { driver, store } = setup();
    const first = await visit(driver, undefined, 'v1');

    expect(first.cookie?.id).toBe(ID);
    expect(JSON.parse(store.objects.get(revisionKey(PREFIX, ID, first.cookie!.revision))!)).toEqual({
      v: 1,
      data: 'v1',
    });
    expect(JSON.parse(store.objects.get(headKey(PREFIX, ID))!)).toEqual({ revision: first.cookie!.revision });
  });

  it('reads what the previous response wrote, even though the bucket serves stale objects', async () => {
    const { driver } = setup();
    let { cookie } = await visit(driver, undefined, 'v1');

    for (const [expected, next] of [
      ['v1', 'v2'],
      ['v2', 'v3'],
      ['v3', 'v4'],
    ]) {
      const step = await visit(driver, cookie, next);
      expect(step.read).toBe(expected);
      cookie = step.cookie;
    }
    expect((await visit(driver, cookie)).read).toBe('v4');
  });

  it('reads the same in an isolate that has never seen the session', async () => {
    const { driver, store } = setup();
    const { cookie } = await visit(driver, undefined, 'v1');
    const second = await visit(driver, cookie, 'v2');

    const otherIsolate = createSessionDriver({}, () => store);
    expect((await visit(otherIsolate, second.cookie)).read).toBe('v2');
  });

  it('never overwrites a revision: each write is a new key', async () => {
    const { driver, revisionsOf } = setup();
    const first = await visit(driver, undefined, 'v1');
    const second = await visit(driver, first.cookie, 'v2');

    expect(second.cookie!.revision).not.toBe(first.cookie!.revision);
    expect(revisionsOf()).toHaveLength(2);
  });

  it('keeps the previous revision for requests still in flight, and deletes the one before it', async () => {
    const { driver, store, revisionsOf } = setup();
    const first = await visit(driver, undefined, 'v1');
    const second = await visit(driver, first.cookie, 'v2');

    // A request that started before the second response still has the first cookie
    expect((await visit(driver, first.cookie)).read).toBe('v1');

    const third = await visit(driver, second.cookie, 'v3');
    expect(revisionsOf().sort()).toEqual(
      [revisionKey(PREFIX, ID, second.cookie!.revision), revisionKey(PREFIX, ID, third.cookie!.revision)].sort(),
    );
    expect(store.objects.has(revisionKey(PREFIX, ID, first.cookie!.revision))).toBe(false);
  });

  it('falls back to the head when the request has no revision cookie, and sends the cookie', async () => {
    const { driver } = setup();
    const { cookie } = await visit(driver, undefined, 'v1');

    const withoutCookie = await visit(driver, undefined);
    expect(withoutCookie.read).toBe('v1');
    expect(withoutCookie.cookie).toEqual(cookie);
  });

  it('falls back to the head when the revision of the cookie is gone', async () => {
    const { driver } = setup();
    await visit(driver, undefined, 'v1');
    const gone = { id: ID, revision: createRevision(3600) };

    expect((await visit(driver, gone)).read).toBe('v1');
  });

  it('ignores an expired revision', async () => {
    const store = createMemoryObjectStore();
    const driver = createSessionDriver({}, () => store);
    const expired = createRevision(60, Date.now() - 120_000);
    await store.put(revisionKey(PREFIX, ID, expired), JSON.stringify({ v: 1, data: 'old' }));
    await store.put(headKey(PREFIX, ID), JSON.stringify({ revision: expired }));

    expect((await visit(driver, { id: ID, revision: expired })).read).toBeNull();
  });

  it('uses maxAge as the lifetime of a revision', async () => {
    const { driver } = (() => {
      const store = createMemoryObjectStore();
      return { driver: createSessionDriver({ maxAge: 60 }, () => store) };
    })();
    const { cookie } = await visit(driver, undefined, 'v1');
    const expiresInSeconds = Number.parseInt(cookie!.revision.split('-')[0], 36) - Date.now() / 1000;
    expect(expiresInSeconds).toBeGreaterThan(55);
    expect(expiresInSeconds).toBeLessThanOrEqual(61);
  });

  it('removes the head, the current revision and the one before it, and clears the cookie', async () => {
    const { driver, store } = setup();
    const first = await visit(driver, undefined, 'v1');
    const second = await visit(driver, first.cookie, 'v2');

    // `session.destroy()`: removal without a read in the same request
    const { context } = await asRequest(() => driver.removeItem(ID), second.cookie);

    expect(store.objects.size).toBe(0);
    expect(context.outgoingRevision).toEqual({ id: ID, revision: null });
  });

  it('stops serving a destroyed session from the memory of another isolate after 30 seconds', async () => {
    const store = createMemoryObjectStore();
    const first = createSessionDriver({}, () => store);
    const second = createSessionDriver({}, () => store);
    const { cookie } = await visit(first, undefined, 'v1');
    expect((await visit(second, cookie)).read).toBe('v1');

    await asRequest(() => first.removeItem(ID), cookie);

    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 31_000);
    try {
      // Someone replays the cookies of the destroyed session against the isolate that had it in memory
      expect((await visit(second, cookie)).read).toBeNull();
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('keeps the cookie of the new session when a session is regenerated', async () => {
    const { driver, store } = setup();
    const first = await visit(driver, undefined, 'v1');
    const newId = '11111111-2222-4333-8444-555555555555';

    const { context } = await asRequest(async () => {
      const data = await driver.getItem(ID);
      void driver.removeItem(ID);
      await driver.setItem(newId, data);
    }, first.cookie);

    expect(context.outgoingRevision?.id).toBe(newId);
    expect(context.outgoingRevision?.revision).toBeTruthy();
    expect([...store.objects.keys()].every((key) => key.startsWith(`${PREFIX}/${newId}/`))).toBe(true);
  });

  it('works without a request context, through the head', async () => {
    const store = createMemoryObjectStore();
    const driver = createSessionDriver({}, () => store);
    await driver.setItem(ID, 'v1');
    expect(await driver.getItem(ID)).toBe('v1');
    await driver.removeItem(ID);
    expect(await driver.getItem(ID)).toBeNull();
  });
});

describe('cleanupExpiredSessions', () => {
  it('deletes expired revisions and heads that point to nothing, and leaves everything else', async () => {
    const objects = new Map<string, string>();
    const store = createMemoryObjectStore(objects);
    const live = createRevision(3600);
    const expired = createRevision(60, Date.now() - 120_000);
    const dead = '11111111-2222-4333-8444-555555555555';

    objects.set(revisionKey(PREFIX, ID, live), '{}');
    objects.set(revisionKey(PREFIX, ID, expired), '{}');
    objects.set(headKey(PREFIX, ID), '{}');
    objects.set(revisionKey(PREFIX, dead, expired), '{}');
    objects.set(headKey(PREFIX, dead), '{}');
    objects.set('20261211085139/index.html', '<html>');
    objects.set('astro-cache/20261211085139/entries/abc.json', '{}');

    expect(await cleanupExpiredSessions({}, store)).toEqual({ scanned: 5, deleted: 3, remaining: 0 });
    expect([...objects.keys()].sort()).toEqual(
      [
        '20261211085139/index.html',
        'astro-cache/20261211085139/entries/abc.json',
        headKey(PREFIX, ID),
        revisionKey(PREFIX, ID, live),
      ].sort(),
    );
  });

  it('stops at the limit and reports what is left', async () => {
    const objects = new Map<string, string>();
    const store = createMemoryObjectStore(objects);
    for (let index = 0; index < 5; index += 1) {
      objects.set(revisionKey(PREFIX, ID, createRevision(60, Date.now() - 120_000)), '{}');
    }
    expect(await cleanupExpiredSessions({ limit: 2 }, store)).toEqual({ scanned: 5, deleted: 2, remaining: 3 });
    expect(objects.size).toBe(3);
  });
});
