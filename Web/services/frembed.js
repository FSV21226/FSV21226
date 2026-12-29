const axios = require("axios");

function createFrembedClient({ get = axios.get } = {}) {
  const cache = new Map();
  const pending = new Map();
  async function findSource({ tmdbId, season, episode }) {
    const isTv = season !== undefined || episode !== undefined;
    if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0 || (isTv &&
        (!Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode <= 0))) {
      throw new TypeError("Identifiants de contenu invalides");
    }
    const key = `${tmdbId}:${season}:${episode}`;
    if (cache.get(key)?.expires > Date.now()) return cache.get(key).source;
    if (pending.has(key)) return pending.get(key);
    const work = (async () => {
      const path = isTv ? `/tv/${tmdbId}?sa=${season}&epi=${episode}` : `/movies/${tmdbId}`;
      const { data } = await get(`https://frembed.blog/api/public/v1${path}`, {
        timeout: 10000, maxContentLength: 1024 * 1024, headers: { Accept: "application/json" },
      });
      if (data?.status !== 200 || !Array.isArray(data.result?.items)) throw new Error("Réponse Frembed invalide");
      const match = data.result.items.find(item => Number(item.tmdb) === tmdbId &&
        (!isTv || (Number(item.sa) === season && Number(item.epi) === episode)) &&
        /^(?:VF|VFF|TRUEFRENCH|FRENCH|VFQ)$/i.test(String(item.version || "").trim()));
      // HD alone does not establish a 1080p resolution.
      const source = match ? { provider: "Frembed", language: "fr", quality: String(match.quality || "unknown") } : null;
      if (cache.size >= 1000) cache.delete(cache.keys().next().value);
      cache.set(key, { source, expires: Date.now() + 300000 });
      return source;
    })();
    pending.set(key, work);
    try { return await work; } finally { pending.delete(key); }
  }
  return { findSource };
}

function installFrembedRoute(app, client = createFrembedClient()) {
  app.get("/api/frembed-source", async (req, res) => {
    const parse = value => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
    try {
      const source = await client.findSource({ tmdbId: parse(req.query.tmdbId),
        season: req.query.season === undefined ? undefined : parse(req.query.season),
        episode: req.query.episode === undefined ? undefined : parse(req.query.episode) });
      res.json({ success: true, source });
    } catch (error) {
      res.status(error instanceof TypeError ? 400 : 502).json({ success: false, source: null,
        error: error instanceof TypeError ? "Identifiants invalides" : "Frembed indisponible" });
    }
  });
}

module.exports = { createFrembedClient, installFrembedRoute };
