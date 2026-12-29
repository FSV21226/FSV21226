const axios = require("axios");

const WEBSHARE_PROXY_LIST_URL = "https://proxy.webshare.io/api/v2/proxy/list/";

function duration(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(String(value || ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function createWebshareProxyPool({ env = process.env, http = axios, now = () => Date.now() } = {}) {
  const apiKey = String(env.WEBSHARE_API_KEY || "").trim();
  const refreshMs = duration(env.WEBSHARE_PROXY_REFRESH_MS, 10 * 60 * 1000, 60 * 1000, 60 * 60 * 1000);
  const failureCooldownMs = duration(env.WEBSHARE_PROXY_FAILURE_COOLDOWN_MS, 2 * 60 * 1000, 10 * 1000, 30 * 60 * 1000);
  const pageSize = duration(env.WEBSHARE_PROXY_POOL_SIZE, 100, 1, 100);
  let proxies = [];
  let expiresAt = 0;
  let pendingRefresh = null;
  let nextIndex = 0;
  const unavailableUntil = new Map();

  function parseProxy(entry) {
    if (!entry || entry.valid === false || !entry.proxy_address || !Number.isInteger(Number(entry.port))) return null;
    const username = String(entry.username || "").trim();
    const password = String(entry.password || "").trim();
    return {
      id: String(entry.id || `${entry.proxy_address}:${entry.port}`),
      proxy: {
        protocol: "http",
        host: String(entry.proxy_address),
        port: Number(entry.port),
        ...(username && password ? { auth: { username, password } } : {}),
      },
    };
  }

  async function refresh() {
    if (!apiKey) return [];
    if (now() < expiresAt) return proxies;
    if (!pendingRefresh) {
      pendingRefresh = (async () => {
        try {
          const response = await http.get(WEBSHARE_PROXY_LIST_URL, {
            params: { mode: "direct", page: 1, page_size: pageSize },
            headers: { Authorization: `Token ${apiKey}`, Accept: "application/json" },
            timeout: 10_000,
          });
          const unique = new Map();
          for (const entry of Array.isArray(response.data?.results) ? response.data.results : []) {
            const parsed = parseProxy(entry);
            if (parsed) unique.set(parsed.id, parsed);
          }
          proxies = Array.from(unique.values());
          expiresAt = now() + refreshMs;
        } catch (error) {
          // Keep the last healthy pool when the Webshare control API is transiently unavailable.
          expiresAt = now() + Math.min(refreshMs, 60_000);
          if (!proxies.length) throw error;
        } finally {
          pendingRefresh = null;
        }
        return proxies;
      })();
    }
    return pendingRefresh;
  }

  async function nextProxy() {
    const pool = await refresh();
    if (!pool.length) return null;
    const currentTime = now();
    for (let offset = 0; offset < pool.length; offset += 1) {
      const index = (nextIndex + offset) % pool.length;
      const candidate = pool[index];
      if ((unavailableUntil.get(candidate.id) || 0) <= currentTime) {
        nextIndex = (index + 1) % pool.length;
        return candidate;
      }
    }
    return null;
  }

  function reportFailure(proxyId) {
    if (proxyId) unavailableUntil.set(proxyId, now() + failureCooldownMs);
  }

  return { nextProxy, reportFailure };
}

module.exports = { createWebshareProxyPool, WEBSHARE_PROXY_LIST_URL };
