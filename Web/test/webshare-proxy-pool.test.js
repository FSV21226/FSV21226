const test = require("node:test");
const assert = require("node:assert/strict");
const { createWebshareProxyPool, WEBSHARE_PROXY_LIST_URL } = require("../services/webshare-proxy-pool");

test("Webshare : pool direct, rotation et quarantaine d'un proxy défaillant", async () => {
  let currentTime = 1_000;
  const calls = [];
  const pool = createWebshareProxyPool({
    env: { WEBSHARE_API_KEY: "test-key", WEBSHARE_PROXY_POOL_SIZE: "3" },
    now: () => currentTime,
    http: {
      get: async (url, options) => {
        calls.push({ url, options });
        return {
          data: {
            results: [
              { id: "first", proxy_address: "198.51.100.10", port: 8080, username: "user", password: "secret", valid: true },
              { id: "second", proxy_address: "198.51.100.11", port: 8081, username: "user", password: "secret", valid: true },
              { id: "invalid", proxy_address: "198.51.100.12", port: 8082, valid: false },
            ],
          },
        };
      },
    },
  });

  const first = await pool.nextProxy();
  const second = await pool.nextProxy();
  assert.equal(first.id, "first");
  assert.equal(second.id, "second");
  assert.deepEqual(first.proxy.auth, { username: "user", password: "secret" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, WEBSHARE_PROXY_LIST_URL);
  assert.equal(calls[0].options.headers.Authorization, "Token test-key");

  pool.reportFailure("first");
  assert.equal((await pool.nextProxy()).id, "second");

  currentTime += 10 * 60 * 1000;
  await pool.nextProxy();
  assert.equal(calls.length, 2);
});
