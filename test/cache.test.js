const { createTTLCache } = require("../src/cache");

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

test("reuses values until TTL expires, then refreshes", async () => {
  let now = 0;
  const cache = createTTLCache({ ttl: 100, maxEntries: 2, now: () => now });
  const load = jest
    .fn()
    .mockResolvedValueOnce("first")
    .mockResolvedValueOnce("next");
  expect(await cache.get("a", load)).toBe("first");
  now = 99;
  expect(await cache.get("a", load)).toBe("first");
  now = 100;
  expect(await cache.get("a", load)).toBe("next");
  expect(load).toHaveBeenCalledTimes(2);
});

test("coalesces concurrent requests without caching rejections", async () => {
  const cache = createTTLCache({ ttl: 100, maxEntries: 2 });
  const first = deferred();
  const load = jest
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce("retry");
  const a = cache.get("a", load);
  const b = cache.get("a", load);
  const failed = Promise.allSettled([a, b]);
  first.reject(new Error("offline"));
  expect((await failed).map((result) => result.status)).toEqual([
    "rejected",
    "rejected",
  ]);
  expect(load).toHaveBeenCalledTimes(1);
  expect(cache.size()).toBe(0);
  expect(await cache.get("a", load)).toBe("retry");
});

test("evicts the least recently used entry at capacity", async () => {
  const cache = createTTLCache({ ttl: 1000, maxEntries: 2 });
  await cache.get("a", () => "A");
  await cache.get("b", () => "B");
  await cache.get("a", () => "unused");
  await cache.get("c", () => "C");
  expect(cache.size()).toBe(2);
  expect(await cache.get("b", () => "refreshed B")).toBe("refreshed B");
});

test.each(["invalidate", "clear", "evict"])(
  "%s prevents stale in-flight work from repopulating the cache",
  async (operation) => {
    const cache = createTTLCache({ ttl: 1000, maxEntries: 1 });
    const stale = deferred();
    const pending = cache.get("a", () => stale.promise);
    if (operation === "invalidate") cache.invalidate("a");
    else if (operation === "clear") cache.clear();
    else await cache.get("b", () => "B");
    expect(await cache.get("a", () => "new A")).toBe("new A");
    stale.resolve("old A");
    await pending;
    expect(await cache.get("a", () => "unused")).toBe("new A");
  },
);

test("late failure cannot discard a newer value or a refresh in flight", async () => {
  const cache = createTTLCache({ ttl: 1000, maxEntries: 1 });
  await cache.get("a", () => "old");
  expect(cache.invalidate("a", "old")).toBe(true);
  const refresh = deferred();
  const pending = cache.get("a", () => refresh.promise);
  expect(cache.invalidate("a", "old")).toBe(false);
  refresh.resolve("new");
  await pending;
  expect(cache.invalidate("a", "old")).toBe(false);
  expect(await cache.get("a", () => "unused")).toBe("new");
});

test("counts value hits, cache misses and shared in-flight requests separately", async () => {
  const cache = createTTLCache({ ttl: 1000, maxEntries: 2 });
  const first = deferred();
  const a = cache.get("a", () => first.promise);
  const b = cache.get("a", () => "unused");
  expect(cache.stats()).toEqual({
    hits: 0,
    misses: 1,
    coalesced: 1,
    expirations: 0,
    evictions: 0,
    size: 1,
    maxEntries: 2,
  });
  first.resolve("A");
  await Promise.all([a, b]);
  await cache.get("a", () => "unused");
  expect(cache.stats()).toMatchObject({ hits: 1, misses: 1, coalesced: 1 });
  const snapshot = cache.stats();
  snapshot.hits = 100;
  expect(cache.stats().hits).toBe(1);
});

test("distinguishes lazy expiry and capacity eviction from explicit invalidation", async () => {
  let now = 0;
  const cache = createTTLCache({ ttl: 100, maxEntries: 2, now: () => now });
  await cache.get("a", () => "A");
  now = 100;
  await cache.get("a", () => "refreshed A");
  await cache.get("b", () => "B");
  await cache.get("c", () => "C");
  expect(cache.stats()).toMatchObject({
    misses: 4,
    expirations: 1,
    evictions: 1,
    size: 2,
  });
  expect(cache.invalidate("b", "old B")).toBe(false);
  expect(cache.invalidate("b", "B")).toBe(true);
  expect(cache.stats()).toMatchObject({
    expirations: 1,
    evictions: 1,
    size: 1,
  });
  cache.clear();
  expect(cache.stats()).toMatchObject({
    expirations: 1,
    evictions: 1,
    size: 0,
  });
});

test("a failed load is a miss and leaves no cached entry", async () => {
  const cache = createTTLCache({ ttl: 100, maxEntries: 2 });
  await expect(
    cache.get("a", () => Promise.reject(new Error("offline"))),
  ).rejects.toThrow("offline");
  expect(cache.stats()).toMatchObject({ misses: 1, size: 0, evictions: 0 });
  await cache.get("a", () => "retry");
  expect(cache.stats()).toMatchObject({ hits: 0, misses: 2, size: 1 });
});

test("named caches log cumulative aggregate summaries at most once per minute on activity", async () => {
  let now = 0;
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try {
    const cache = createTTLCache({
      name: "sessions",
      ttl: 1000000,
      maxEntries: 2,
      now: () => now,
    });
    await cache.get(
      "SECRET username and credential hash",
      () => "SECRET session token",
    );
    now = 59999;
    await cache.get("SECRET username and credential hash", () => "unused");
    expect(log).not.toHaveBeenCalled();
    now = 60000;
    await cache.get("SECRET username and credential hash", () => "unused");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenLastCalledWith("Cache summary:", expect.any(String));
    expect(JSON.parse(log.mock.calls[0][1])).toEqual({
      name: "sessions",
      hits: 2,
      misses: 1,
      coalesced: 0,
      expirations: 0,
      evictions: 0,
      size: 1,
      maxEntries: 2,
    });
    await cache.get("SECRET username and credential hash", () => "unused");
    expect(log).toHaveBeenCalledTimes(1);
    now = 120000;
    await cache.get("SECRET other key", () => "SECRET other value");
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.parse(log.mock.calls[1][1])).toEqual({
      name: "sessions",
      hits: 3,
      misses: 2,
      coalesced: 0,
      expirations: 0,
      evictions: 0,
      size: 2,
      maxEntries: 2,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET");
    const { format } = require("node:util");
    for (const args of log.mock.calls) {
      expect(format(...args)).not.toMatch(/[\r\n]/);
    }
  } finally {
    log.mockRestore();
  }
});

test("unnamed caches collect statistics without logging", async () => {
  let now = 0;
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try {
    const cache = createTTLCache({ ttl: 100, maxEntries: 1, now: () => now });
    now = 120000;
    await cache.get("a", () => "A");
    expect(cache.stats()).toMatchObject({ misses: 1, size: 1 });
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
